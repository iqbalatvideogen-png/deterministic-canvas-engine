#!/usr/bin/env python3
"""readcheck.py - automated readability and liveness QA for a Scene HTML contract page.

For each aspect it samples N times across the scene and checks:
  safe_area  every registered text box (window.__scene.texts(t)) lies inside the safe area
             16:9 x 96-1824, y 72-988   |   9:16 x 72-1008, y 140-1700
  overlap    no two text boxes overlap by more than --overlap (default 30%) of the smaller box
  blank      no sampled frame is near-uniform (grey-level std below --min-std)
  frozen     consecutive samples differ (mean abs diff above --min-motion), i.e. not a slideshow
  errors     no page errors or console errors

Prints a JSON report to stdout. Exit code 0 = pass, 1 = fail, 2 = could not run.

  python3 readcheck.py scene.html                    # both aspects, 10 samples
  python3 readcheck.py scene.html --aspect 9:16 --samples 16 --shots review/readcheck
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from render_scene import ASPECTS, GL_FLAGS, launch, open_scene, scene_url, start_server  # noqa: E402

SAFE = {"16:9": (96, 72, 1824, 988), "9:16": (72, 140, 1008, 1700)}
IGNORE_ROLES = {"decor", "stamp", "watermark"}


def overlap_ratio(a, b) -> float:
    ix = max(0.0, min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"]))
    iy = max(0.0, min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"]))
    inter = ix * iy
    if inter <= 0:
        return 0.0
    smaller = max(1.0, min(a["w"] * a["h"], b["w"] * b["h"]))
    return inter / smaller


def frame_stats(png_bytes_list):
    import numpy as np
    from PIL import Image

    arrs = []
    for b in png_bytes_list:
        im = Image.open(io.BytesIO(b)).convert("L")
        im = im.resize((im.width // 4, im.height // 4))
        arrs.append(np.asarray(im, dtype=np.float32))
    stds = [float(a.std()) for a in arrs]
    diffs = [float(np.abs(arrs[i + 1] - arrs[i]).mean()) for i in range(len(arrs) - 1)]
    return stds, diffs


def check_aspect(browser, base, root, scene, aspect, a):
    w, h = ASPECTS[aspect]
    url = scene_url(base, root, scene, aspect, a.query)
    page, meta, errors = open_scene(browser, url, w, h, a.timeout, lambda m: None)
    dur = float(meta.get("duration") or 10)
    has_texts = page.evaluate("() => typeof window.__scene.texts === 'function'")
    sx0, sy0, sx1, sy1 = SAFE[aspect]
    tol = a.tolerance
    issues, shots, times = [], [], []
    n_boxes = 0
    for i in range(a.samples):
        t = round((i + 0.5) / a.samples * dur, 3)
        times.append(t)
        boxes = page.evaluate("(t) => window.__scene.texts(t)", t) if has_texts else []
        if not has_texts:
            page.evaluate("async (t) => { const r = window.__scene.renderAt(t); if (r && r.then) await r; }", t)
        boxes = [b for b in boxes if b.get("alpha", 1) >= 0.5 and b.get("role") not in IGNORE_ROLES and b.get("w", 0) > 0]
        # boxes entirely outside the frame are invisible (e.g. a label the camera has panned away from)
        boxes = [b for b in boxes if b["x"] < w and b["y"] < h and b["x"] + b["w"] > 0 and b["y"] + b["h"] > 0]
        n_boxes += len(boxes)
        for b in boxes:
            if b["x"] < sx0 - tol or b["y"] < sy0 - tol or b["x"] + b["w"] > sx1 + tol or b["y"] + b["h"] > sy1 + tol:
                issues.append({"t": t, "type": "safe_area", "text": b["text"][:40],
                               "box": [round(b["x"]), round(b["y"]), round(b["x"] + b["w"]), round(b["y"] + b["h"])]})
        for j in range(len(boxes)):
            for k in range(j + 1, len(boxes)):
                r = overlap_ratio(boxes[j], boxes[k])
                if r > a.overlap:
                    issues.append({"t": t, "type": "overlap", "ratio": round(r, 2),
                                   "a": boxes[j]["text"][:30], "b": boxes[k]["text"][:30]})
        url_png = page.evaluate("() => document.getElementById('stage').toDataURL('image/png')")
        png = base64.b64decode(url_png.split(",", 1)[1])
        shots.append(png)
        if a.shots:
            d = Path(a.shots)
            d.mkdir(parents=True, exist_ok=True)
            (d / f"{aspect.replace(':', 'x')}_t{t:06.2f}.png").write_bytes(png)
    stds, diffs = frame_stats(shots)
    for t, s in zip(times, stds):
        if s < a.min_std:
            issues.append({"t": t, "type": "blank", "std": round(s, 2)})
    if diffs and max(diffs) < a.min_motion:
        issues.append({"type": "frozen", "max_motion": round(max(diffs), 3)})
    for i, d in enumerate(diffs):
        if d < a.min_motion * 0.25 and a.strict_motion:
            issues.append({"t": times[i + 1], "type": "static_pair", "motion": round(d, 3)})
    for e in errors:
        issues.append({"type": "page_error", "message": e[:300]})
    if not has_texts:
        issues.append({"type": "warning", "message": "window.__scene.texts(t) missing: text checks skipped"})
    page.close()
    hard = [x for x in issues if x["type"] != "warning"]
    return {
        "passed": not hard,
        "duration": dur,
        "samples": times,
        "text_boxes_checked": n_boxes,
        "min_pixel_std": round(min(stds), 2) if stds else None,
        "max_motion": round(max(diffs), 3) if diffs else None,
        "issues": issues,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="Readability / safe-area / liveness QA for a scene.html.")
    ap.add_argument("scene")
    ap.add_argument("--aspect", default="both", help="16:9, 9:16 or both (default)")
    ap.add_argument("--samples", type=int, default=10)
    ap.add_argument("--overlap", type=float, default=0.30, help="max allowed overlap as share of the smaller box")
    ap.add_argument("--tolerance", type=float, default=2.0, help="px of slack on safe-area edges")
    ap.add_argument("--min-std", type=float, default=4.0, help="grey std below this = blank frame")
    ap.add_argument("--min-motion", type=float, default=1.0, help="max consecutive mean abs diff below this = frozen")
    ap.add_argument("--strict-motion", action="store_true", help="also flag any near-identical consecutive pair")
    ap.add_argument("--shots", default=None, help="folder to save the sampled frames")
    ap.add_argument("--root", default=None)
    ap.add_argument("--query", default="")
    ap.add_argument("--gl", choices=list(GL_FLAGS), default="swiftshader")
    ap.add_argument("--timeout", type=float, default=60.0)
    a = ap.parse_args()

    scene = Path(a.scene).resolve()
    if not scene.is_file():
        print(json.dumps({"passed": False, "error": f"not found: {scene}"}))
        return 2
    root = Path(a.root).resolve() if a.root else scene.parent
    aspects = ["16:9", "9:16"] if a.aspect == "both" else [a.aspect.replace("x", ":")]
    from playwright.sync_api import sync_playwright

    httpd, base = start_server(root)
    report = {"scene": str(scene), "passed": True, "aspects": {}}
    try:
        with sync_playwright() as pw:
            browser = launch(pw, a.gl, False)
            for asp in aspects:
                r = check_aspect(browser, base, root, scene, asp, a)
                report["aspects"][asp] = r
                report["passed"] = report["passed"] and r["passed"]
            browser.close()
    except SystemExit as e:
        report = {"scene": str(scene), "passed": False, "error": str(e)}
        print(json.dumps(report, indent=2))
        return 2
    finally:
        httpd.shutdown()
    print(json.dumps(report, indent=2))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
