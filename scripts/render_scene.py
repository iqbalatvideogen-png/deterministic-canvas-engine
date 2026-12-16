#!/usr/bin/env python3
"""render_scene.py - frame-accurate headless render of a scene.html to H.264 MP4.

The page must follow the Scene HTML contract: one <canvas id="stage">, and
window.__scene = { duration, fps, width, height, renderAt(t), ready?, events? }.

How it works
  1. Serves the scene's folder (or --root) over a local HTTP server in a thread,
     so ES modules, import maps and relative fetches work.
  2. Opens <scene>?capture=1&aspect=... in headless Chromium (Playwright).
  3. Awaits window.__scene.ready, then for every frame i calls renderAt(start + i/fps)
     and grabs the canvas pixels (canvas.toDataURL, or an element screenshot).
  4. Pipes PNG/JPEG frames into ffmpeg (image2pipe) -> libx264 yuv420p MP4.

Examples
  python3 render_scene.py scene.html --aspect 16:9 --fps 30 --out out/sample-16x9.mp4
  python3 render_scene.py scene.html --aspect 9:16 --start 0 --end 5 --out out/test-9x16.mp4
  python3 render_scene.py scene.html --still 4.2 --out review/frame.png
  python3 render_scene.py scene.html --out out/a.mp4 --audio voice/voice.wav --events-out audio/events.json
"""
from __future__ import annotations

import argparse
import base64
import functools
import http.server
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from urllib.parse import quote

ASPECTS = {"16:9": (1920, 1080), "9:16": (1080, 1920)}

GL_FLAGS = {
    # SwiftShader software WebGL works everywhere (CI, containers, no GPU). Slower but reliable.
    "swiftshader": ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    # ANGLE with the platform default backend; uses a GPU when the machine has one.
    "angle": ["--use-gl=angle", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
    "egl": ["--use-gl=egl", "--ignore-gpu-blocklist"],
    "none": [],
}


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".json": "application/json",
        ".wasm": "application/wasm",
        ".glb": "model/gltf-binary",
        ".gltf": "model/gltf+json",
        ".woff2": "font/woff2",
        ".svg": "image/svg+xml",
    }

    def log_message(self, *args):  # keep stdout clean for progress output
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()


def start_server(root: Path):
    handler = functools.partial(QuietHandler, directory=str(root))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def norm_aspect(a: str) -> str:
    a = a.lower().replace("x", ":")
    if a not in ASPECTS:
        raise SystemExit(f"--aspect must be 16:9 or 9:16 (got {a})")
    return a


def scene_url(base: str, root: Path, scene: Path, aspect: str, extra_query: str) -> str:
    rel = scene.resolve().relative_to(root.resolve()).as_posix()
    q = f"capture=1&aspect={quote(aspect)}"
    if extra_query:
        q += "&" + extra_query.lstrip("&?")
    return f"{base}/{quote(rel)}?{q}"


def launch(pw, gl: str, headed: bool):
    args = ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars", "--mute-audio",
            "--font-render-hinting=none", "--force-color-profile=srgb"] + GL_FLAGS[gl]
    return pw.chromium.launch(headless=not headed, args=args)


def open_scene(browser, url: str, w: int, h: int, timeout_s: float, log):
    page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
    page.goto(url, wait_until="load", timeout=timeout_s * 1000)
    try:
        page.wait_for_function(
            "() => window.__scene && typeof window.__scene.renderAt === 'function'", timeout=timeout_s * 1000
        )
    except Exception:
        for e in errors:
            log(e)
        raise SystemExit("window.__scene.renderAt never appeared. Check the console errors above.")
    meta = page.evaluate(
        """async () => {
            const s = window.__scene;
            if (s.ready) await s.ready;
            if (document.fonts && document.fonts.ready) await document.fonts.ready;
            const c = document.getElementById('stage');
            return { duration: s.duration, fps: s.fps, width: s.width, height: s.height,
                     cw: c ? c.width : 0, ch: c ? c.height : 0, events: s.events || [] };
        }"""
    )
    if not meta["cw"]:
        raise SystemExit('No <canvas id="stage"> on the page.')
    return page, meta, errors


GRAB_JS = """async ([t, fmt, q]) => {
  const r = window.__scene.renderAt(t);
  if (r && typeof r.then === 'function') await r;
  const c = document.getElementById('stage');
  return fmt === 'jpeg' ? c.toDataURL('image/jpeg', q) : c.toDataURL('image/png');
}"""

SEEK_JS = """async (t) => {
  const r = window.__scene.renderAt(t);
  if (r && typeof r.then === 'function') await r;
}"""


def grab(page, t: float, method: str, fmt: str, quality: int) -> bytes:
    if method == "screenshot":
        page.evaluate(SEEK_JS, t)
        el = page.query_selector("#stage")
        if fmt == "jpeg":
            return el.screenshot(type="jpeg", quality=quality)
        return el.screenshot(type="png")
    data_url = page.evaluate(GRAB_JS, [t, fmt, quality / 100.0])
    return base64.b64decode(data_url.split(",", 1)[1])


def encoder_cmd(w: int, h: int, fps: float, out: Path, fmt: str, crf: int, preset: str) -> list[str]:
    """ffmpeg reading PNG/JPEG frames on stdin, writing a video-only H.264 MP4."""
    return ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "image2pipe", "-framerate", str(fps), "-c:v", "png" if fmt == "png" else "mjpeg", "-i", "-",
            "-vf", f"scale={w}:{h}:flags=lanczos,format=yuv420p",
            "-c:v", "libx264", "-preset", preset, "-crf", str(crf), "-pix_fmt", "yuv420p", "-r", str(fps),
            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
            "-movflags", "+faststart", str(out)]


def render_range(job: dict, counter=None) -> dict:
    """Render frames [i0, i1) of one aspect into job['out'] (video only). Runs in-process or in a worker."""
    from playwright.sync_api import sync_playwright

    w, h, fps = job["w"], job["h"], job["fps"]
    errors: list[str] = []
    proc = subprocess.Popen(encoder_cmd(w, h, fps, Path(job["out"]), job["fmt"], job["crf"], job["preset"]),
                            stdin=subprocess.PIPE)
    frames_dir = Path(job["frames_dir"]) if job.get("frames_dir") else None
    ext = "png" if job["fmt"] == "png" else "jpg"
    try:
        with sync_playwright() as pw:
            browser = launch(pw, job["gl"], False)
            page, _meta, errors = open_scene(browser, job["url"], w, h, job["timeout"], lambda m: None)
            for i in range(job["i0"], job["i1"]):
                t = job["start"] + i / fps
                data = grab(page, t, job["capture"], job["fmt"], job["quality"])
                proc.stdin.write(data)
                if frames_dir:
                    (frames_dir / f"frame_{i:05d}.{ext}").write_bytes(data)
                if counter is not None:
                    with counter.get_lock():
                        counter.value += 1
                elif job.get("progress"):
                    job["progress"](i - job["i0"] + 1, job["i1"] - job["i0"], t)
            browser.close()
    finally:
        proc.stdin.close()
        code = proc.wait()
    if code != 0:
        raise RuntimeError(f"ffmpeg exited with code {code}")
    return {"out": job["out"], "errors": errors}


def _init_worker(c):
    global _COUNTER
    _COUNTER = c


def _worker_global(job):
    return render_range(job, _COUNTER)


def main() -> int:
    ap = argparse.ArgumentParser(description="Render a Scene HTML contract page to MP4 (or a still) with Playwright + FFmpeg.")
    ap.add_argument("scene", help="path to scene.html")
    ap.add_argument("--aspect", default="16:9", help="16:9 (1920x1080) or 9:16 (1080x1920)")
    ap.add_argument("--fps", type=float, default=None, help="frames per second (default: scene fps or 30)")
    ap.add_argument("--start", type=float, default=0.0, help="start time in seconds")
    ap.add_argument("--end", type=float, default=None, help="end time in seconds (default: scene duration)")
    ap.add_argument("--out", required=True, help="output .mp4 (or .png with --still)")
    ap.add_argument("--frames-dir", default=None, help="also write every frame as an image into this folder")
    ap.add_argument("--crf", type=int, default=18, help="x264 quality, lower is better (default 18)")
    ap.add_argument("--preset", default="medium", help="x264 preset (default medium)")
    ap.add_argument("--root", default=None, help="folder to serve (default: the scene's folder)")
    ap.add_argument("--query", default="", help="extra query string passed to the page, e.g. theme=night")
    ap.add_argument("--capture", choices=["canvas", "screenshot"], default="canvas",
                    help="canvas: toDataURL (default); screenshot: element screenshot (use if the canvas is tainted)")
    ap.add_argument("--frame-format", choices=["png", "jpeg"], default="png",
                    help="frame transport: png = lossless (default), jpeg = 3-6x faster, visually identical after x264")
    ap.add_argument("--jpeg-quality", type=int, default=95)
    ap.add_argument("--workers", type=int, default=1,
                    help="parallel browser processes, each rendering a contiguous chunk (safe because frames are f(t))")
    ap.add_argument("--fast", action="store_true", help="shortcut for --frame-format jpeg --workers <cpu/2>")
    ap.add_argument("--gl", choices=list(GL_FLAGS), default="swiftshader", help="WebGL backend flags for Chromium")
    ap.add_argument("--audio", default=None, help="optional audio file to mux (cut to the video length)")
    ap.add_argument("--events-out", default=None, help="write window.__scene.events (sfx cues) to this JSON file")
    ap.add_argument("--still", type=float, default=None, help="render a single frame at this time to --out (.png)")
    ap.add_argument("--timeout", type=float, default=60.0, help="seconds to wait for the page to become ready")
    ap.add_argument("--headed", action="store_true", help="show the browser window (debugging, --still only)")
    args = ap.parse_args()
    if args.fast:
        args.frame_format = "jpeg"
        args.workers = max(args.workers, min(3, (os.cpu_count() or 2) // 2))  # each worker is a Chromium (~0.5-1 GB RAM)

    scene = Path(args.scene).resolve()
    if not scene.is_file():
        raise SystemExit(f"scene not found: {scene}")
    root = Path(args.root).resolve() if args.root else scene.parent
    try:
        scene.relative_to(root)
    except ValueError:
        raise SystemExit("--root must contain the scene file")
    aspect = norm_aspect(args.aspect)
    w, h = ASPECTS[aspect]
    out = Path(args.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    if args.still is None and not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg not found on PATH")
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        raise SystemExit("Playwright missing: pip install playwright && python3 -m playwright install chromium")

    log = lambda m: print(m, file=sys.stderr, flush=True)
    httpd, base = start_server(root)
    url = scene_url(base, root, scene, aspect, args.query)
    log(f"[render] {url}")
    try:
        # 1. Probe the scene once: metadata, events, optional still.
        with sync_playwright() as pw:
            browser = launch(pw, args.gl, args.headed)
            page, meta, errors = open_scene(browser, url, w, h, args.timeout, log)
            if (meta["cw"], meta["ch"]) != (w, h):
                log(f"[render] note: canvas is {meta['cw']}x{meta['ch']}, output is scaled to {w}x{h}")
            if args.events_out:
                Path(args.events_out).parent.mkdir(parents=True, exist_ok=True)
                Path(args.events_out).write_text(json.dumps(meta.get("events", []), indent=2))
                log(f"[render] events -> {args.events_out}")
            if args.still is not None:
                out.write_bytes(grab(page, args.still, args.capture, "png", 100))
                log(f"[render] still t={args.still}s -> {out}")
                for e in errors:
                    log("   " + e)
                browser.close()
                return 0
            browser.close()

        fps = args.fps or meta.get("fps") or 30
        duration = float(meta.get("duration") or 10)
        start = max(0.0, args.start)
        end = duration if args.end is None else min(args.end, duration)
        if end <= start:
            raise SystemExit(f"nothing to render: start={start} end={end} duration={duration}")
        n = max(1, round((end - start) * fps))
        frames_dir = Path(args.frames_dir).resolve() if args.frames_dir else None
        if frames_dir:
            frames_dir.mkdir(parents=True, exist_ok=True)
        video_out = out.with_suffix(".video.mp4") if args.audio else out
        base_job = dict(url=url, w=w, h=h, fps=fps, start=start, fmt=args.frame_format, quality=args.jpeg_quality,
                        capture=args.capture, gl=args.gl, crf=args.crf, preset=args.preset, timeout=args.timeout,
                        frames_dir=str(frames_dir) if frames_dir else None)
        t0 = time.time()

        def show(done, total, t=None):
            el = time.time() - t0
            rate = done / el if el > 0 else 0
            eta = (total - done) / rate if rate else 0
            tt = f"t={t:6.2f}s  " if t is not None else ""
            print(f"\r[render] frame {done}/{total}  {tt}{rate:5.1f} fps  eta {eta:5.0f}s", end="",
                  file=sys.stderr, flush=True)

        all_errors: list[str] = []
        workers = max(1, min(args.workers, n // 15 or 1))
        if workers == 1:
            job = dict(base_job, i0=0, i1=n, out=str(video_out),
                       progress=lambda d, tot, t: (d % max(1, int(fps)) == 0 or d == tot) and show(d, tot, t))
            all_errors += render_range(job)["errors"]
        else:
            import multiprocessing as mp
            import tempfile

            ctx = mp.get_context("spawn")
            counter = ctx.Value("i", 0)
            tmp = Path(tempfile.mkdtemp(prefix="render_scene_"))
            bounds = [round(k * n / workers) for k in range(workers + 1)]
            jobs = [dict(base_job, i0=bounds[k], i1=bounds[k + 1], out=str(tmp / f"seg_{k:03d}.mp4"))
                    for k in range(workers)]
            log(f"[render] {workers} workers x ~{n // workers} frames")
            with ctx.Pool(workers, initializer=_init_worker, initargs=(counter,)) as pool:
                res = pool.map_async(_worker_global, jobs)
                while not res.ready():
                    show(counter.value, n)
                    res.wait(1.0)
                results = res.get()
            show(n, n)
            for r in results:
                all_errors += r["errors"]
            lst = tmp / "list.txt"
            lst.write_text("".join(f"file '{j['out']}'\n" for j in jobs))
            subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0",
                            "-i", str(lst), "-c", "copy", "-movflags", "+faststart", str(video_out)], check=True)
            shutil.rmtree(tmp, ignore_errors=True)
        print(file=sys.stderr)

        if args.audio:
            subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(video_out),
                            "-i", str(Path(args.audio).resolve()), "-map", "0:v:0", "-map", "1:a:0",
                            "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest",
                            "-movflags", "+faststart", str(out)], check=True)
            video_out.unlink(missing_ok=True)
        if all_errors:
            log(f"[render] {len(all_errors)} page error(s) during render:")
            for e in sorted(set(all_errors))[:10]:
                log("   " + e)
        log(f"[render] {n} frames, {n / fps:.2f}s at {fps} fps -> {out} ({time.time() - t0:.1f}s)")
    finally:
        httpd.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
