---
name: deterministic-canvas-engine
description: >-
  Builds and renders code-driven animation scenes where every frame is a pure function of time t:
  Canvas2D or Three.js pages that follow the Scene HTML contract, rendered frame-accurately in headless
  Chromium (Playwright) and piped to FFmpeg as H.264 MP4 in 16:9 and 9:16. Ships a small runtime
  (seeded PRNG, noise, easing, springs, camera push/pan/shake, text with readability boxes, cards,
  arrows, line and bar charts, map pins, route arcs, isometric prisms), demo scenes, render_scene.py
  and readcheck.py (safe area, text overlap, blank and frozen frames). Use when the user says "render
  this scene", "HTML animation to MP4", "canvas animation", "Three.js explainer", "code-rendered video",
  "frame-accurate render", "headless render", "deterministic animation", "motion graphics in code",
  or when any style skill needs its templates/scene.html turned into a clip.
---

# Deterministic Canvas Engine

The engine behind every code-rendered style in this library. A scene is an HTML page that can draw any moment `t` on demand; the renderer asks for frames one by one, so output is identical on every run, at any speed of machine, in both aspects. This skill covers how to author such scenes well and how to render and check them.

## When to use

- Turning a style skill's `templates/scene.html` (or a scene you wrote) into an MP4 clip.
- Writing a new Canvas2D or Three.js scene for an explainer, data story, map, diagram or kinetic type.
- Debugging a scene that renders blank, jitters, differs between runs, or clips text on 9:16.
- Running an automated readability pass before showing a sample at an approval gate.

## When not to use

- Equation-heavy maths with LaTeX morphs: use `manim-animation-engine` (with `3blue1brown-style`).
- Footage from video models (Veo, Kling, Runway...): use `ai-video-model-prompting`.
- Joining finished clips with narration, music and captions: use `video-assembly-render`.
- Deciding what each shot should show: use `storyboard-shot-planning` first, then come back here.

## Inputs

- The scene source: a style skill's `templates/scene.html` or `<project>/scenes/<id>/scene.html`.
- `storyboard/shots.json` rows for the scene (start, end, visual, camera, text_on_screen).
- `voice/words.json` if motion must land on words (optional for samples).
- Target aspect(s): 16:9, 9:16 or both (from `brief.md`). Ask once if missing; default both.

Tools: Python 3.10+, `pip install playwright numpy pillow`, `python3 -m playwright install chromium`, FFmpeg 6+ on PATH. Three.js scenes need network access to cdn.jsdelivr.net (or a local copy, see Troubleshooting).

## Workflow

1. **Read the shot rows.** List per shot: what must be on screen, what moves, what text appears, what the camera does. Count words of on-screen text against the type budget (Method §4).
2. **Copy the starter.** `cp templates/runtime.js templates/scene.html <project>/scenes/<id>/` (or `three-scene.html` for lit 3D). Keep `runtime.js` beside the scene; the scene imports it relatively.
3. **Block the acts.** Write an `ACT` table of `[start, end]` seconds from the shot list. Each act is one function `actX(t, win)`; overlap neighbours by 0.4-0.6 s for dissolves. Fill acts with placeholders first, render stills at each act's midpoint, check composition in both aspects.
4. **Build motion progressively.** Add entrances (Method §3), then the camera, then secondary motion and texture. Render stills after each pass: `python3 scripts/render_scene.py scene.html --still 6.5 --out review/t6.5.png` and look at them.
5. **Readcheck.** `python3 scripts/readcheck.py scene.html --samples 24 --shots review/readcheck`. Fix every issue; a pass is required before any gate.
6. **Render the sample.** `python3 scripts/render_scene.py scene.html --aspect 16:9 --start 0 --end 12 --out out/sample-16x9.mp4` and the 9:16 twin. **Approval gate:** show both clips plus 4 stills; ask "Is this the look and motion for the whole video?" Record the answer in `brief.md` under `## Decisions`.
7. **Produce all scenes.** Same runtime, same palette constants. Render finals with `--frame-format png` (lossless) or `--fast` for drafts. Export SFX cues with `--events-out audio/events-<id>.json` for `sound-design-mix`.
8. **Hand off.** Clips go to `scenes/<id>/out/<id>-16x9.mp4` and `-9x16.mp4`; `video-assembly-render` joins them.

## Method

### 1. The contract (CONVENTIONS §10)

- One `<canvas id="stage">`, sized from `?aspect=16:9` (1920x1080) or `?aspect=9:16` (1080x1920).
- `window.__scene = { duration, fps, width, height, renderAt(t), ready?, events?, texts?(t) }`. `runtime.js` `stage.mount(render, {events})` publishes all of it.
- `renderAt(t)` must depend on `t` only. Allowed state: data precomputed once at load (seeded), caches keyed by inputs (grain tiles, text measurements). Forbidden: `Math.random()`, `Date.now()`, `performance.now()` in drawing code, physics stepped frame-to-frame, CSS transitions/animations, `<video>` playback.
- Without `?capture=1` the page previews itself with `requestAnimationFrame` (space bar pauses). Add `&safe=1` to see the safe-area guide.

### 2. Runtime cheat sheet (`templates/runtime.js`)

| Need | Call |
|---|---|
| Stage, aspect, safe area | `const stage = createStage({duration, fps, background})`; `stage.W/H/safe/portrait`; `stage.pick(land, port)` |
| Timing | `prog(t, a, b, ease.outCubic)`, `sceneWindow(t, a, b, fadeIn, fadeOut)`, `stagger(t, i, start, step, dur)` |
| Physical motion | `spring(t - t0, {stiffness, damping})` closed form, safe to seek |
| Randomness | `mulberry32(seed)` at load time; `noise2D(x, y, seed)`, `fbm` for organic drift |
| Text | `stage.drawText(text, x, y, {size, weight, color, align, maxWidth, alpha})` registers a box for readcheck |
| Camera | `stage.camera({x, y, zoom, rot, shake}, drawFn)`, `zoomAbout(W, H, px, py, zoom)`, `cameraTrack(t, keys)` |
| Labels near edges | `stage.edgeFade(x0, y0, x1, y1)` fades labels as the camera pans them out |
| Primitives | `card`, `arrow`, `lineChart`, `barChart`, `mapPin`, `routeArc`, `isoPrism`, `dotGrid`, `glow`, `vignette`, `grain`, `typeOn` |

### 3. Motion rules (numbers)

- Entrances: 0.5-0.8 s, `ease.outCubic` or `outExpo`; exits 0.3-0.4 s `inQuad`, or dissolve with the act.
- Stagger lists at 0.08-0.15 s per item; never more than 6 items entering at once.
- Springs for things that land (pins, blocks, cards): stiffness 120-180, damping 11-16. Overshoot 5-12 % reads as physical; more reads as cartoon.
- Every frame has motion. Hold a finished layout at most 1.5 s without a slow push (zoom 1.00 -> 1.05 over the act), drift or ambient particles. readcheck flags frozen output.
- Camera that reveals: start tight on the detail the narration names, pull back to show context (or the reverse for a "zoom into the problem" beat). One camera move per 3-6 s shot. Pan speed under 0.4 frame widths per second. Use `zoomAbout` so left-aligned text stays inside the safe area during push-ins. Shake only for impacts: 6-14 px, 0.2-0.4 s.
- Multi-act structure: hook (0-4 s, one bold statement + an object), build (diagram/map grows), evidence (chart, numbers labelled), payoff (one-line conclusion over a resolved image). Acts change composition, not only content.
- Progressive build: a diagram appears in the order the narration explains it, never all at once.

### 4. Type budget and layout

- 16:9: headline 72-110 px, body 34-46 px, labels 26-34 px, min 24 px. 9:16: headline 64-96 px, body 36-48 px, min 28 px. Weights 600-800 for anything read in under 2 s.
- Max 12 words on screen in a shot that also has narration; max 3 text blocks at once.
- Keep text in the safe area: 16:9 x 96-1824, y 72-988; 9:16 x 72-1008, y 140-1700 (bottom 220 px reserved for platform UI and captions).
- Design both aspects from the start: compute positions from `stage.safe`, use `stage.pick()` for layout forks (side-by-side in 16:9, stacked in 9:16), and let `maxWidth` wrap. Never scale a 16:9 layout down into 9:16.
- Label illustrative data as such on screen ("Illustrative numbers").

### 5. Three.js scenes (`templates/three-scene.html`)

- Pinned import map (three@0.160.0). Renderer: `preserveDrawingBuffer: true`, `setPixelRatio(1)`, `outputColorSpace = SRGBColorSpace`, `toneMapping = ACESFilmicToneMapping`, exposure 0.9-1.2.
- Render to an offscreen WebGL canvas, `ctx.drawImage` it onto `#stage`, draw 2D titles after (so they register for readcheck).
- Lighting recipe: warm key directional (2-3) with `PCFSoftShadowMap`, 2048 map, radius 4-8; cool rim from behind (1-1.5); hemisphere fill 0.3-0.4; `RoomEnvironment` through PMREM for reflections.
- Kill the horizon seam: `scene.background` and `scene.fog` use the same colour; floor radius at least 3x the fog far distance.
- Every pose, rotation and camera position is computed from `t` inside `renderAt`; never use `Clock`, `AnimationMixer.update(delta)` or OrbitControls during capture. For glTF animations call `mixer.setTime(t)`.

### 6. Rendering

```
python3 scripts/render_scene.py scene.html --aspect 9:16 --out out/s03-9x16.mp4            # lossless PNG frames
python3 scripts/render_scene.py scene.html --aspect 16:9 --fast --out out/draft.mp4         # JPEG frames, 2-3 workers
python3 scripts/render_scene.py scene.html --still 7.25 --out review/s03-7.25.png
python3 scripts/render_scene.py scene.html --out out/s03.mp4 --audio voice/s03.wav --events-out audio/events-s03.json
```

Workers render contiguous chunks in parallel and the segments are concatenated without re-encoding (valid only because frames are pure functions of t). Each worker is a Chromium process using 0.5-1 GB of RAM. Output: H.264, yuv420p, BT.709 tags, CRF 18, +faststart.

### 7. Sound hooks

Put `events: [{t, sfx, gain}]` in `stage.mount` at every visible impact: pin lands, chart completes, act changes. `sound-design-mix` reads the exported JSON. Place cues on the contact frame, not the start of the motion.

## Quality checklist

- [ ] `readcheck.py` passes for both aspects with `--samples 24`.
- [ ] Two renders of the same range are byte-identical in frame content (determinism): `--still` the same `t` twice and compare.
- [ ] No console errors in render output; fonts loaded (no fallback serif).
- [ ] Every act has its own composition; no layout held still more than 1.5 s.
- [ ] Text sizes meet Method §4 minimums; at most 12 words per narrated shot.
- [ ] Illustrative data labelled; real data cites `research/ledger.md`.
- [ ] Clip duration equals the shot list's scene length to the frame (`ffprobe nb_frames`).
- [ ] Still frames at 4 times per aspect viewed by a person (or the model) before the gate.

## Common mistakes

- Drawing from state updated in the previous frame (particles that "move by velocity"). Compute position = f(t, seed) instead.
- Push-in zoom about the frame centre with left-aligned text: the text slides out of the safe area. Use `zoomAbout`.
- Labels attached to world objects that the camera pans past get cut at the frame edge. Use `edgeFade` or hide them.
- Designing 16:9 first and squeezing 9:16. Plan both layouts in act blocking.
- Text drawn with raw `ctx.fillText` is invisible to readcheck. Use `stage.drawText`.
- Using `--fast` (JPEG frames) for final masters of flat-colour graphics with fine lines; use PNG for finals.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `window.__scene.renderAt never appeared` | Module error. The script prints console errors; open the page without `?capture=1` in a browser to see the stack. Check relative import paths and that files are under `--root`. |
| `ERR_INTERNET_DISCONNECTED` / CORS on three.js | The sandbox or machine has no network. Allow cdn.jsdelivr.net, or download `three.module.js` and `examples/jsm` into the scene folder and point the import map at `./vendor/...`. Never load from `file://`; the script serves over http for this reason. |
| Black WebGL frames | Missing `preserveDrawingBuffer: true`, or GPU blocked. Use `--gl swiftshader` (default, software, works headless) or `--gl angle` on machines with a GPU. |
| Wrong or fallback fonts | Fonts not installed for Chromium or not loaded before frame 0. Use installed families, or `@font-face` with local files and `await document.fonts.load('800 64px Inter')` inside `extra.ready`. |
| Frames differ between runs | Hidden state: `Math.random`, time reads, frame-to-frame accumulators, or async image loads finishing at different times. Preload images in `ready`. |
| Very slow (under 1 fps) | PNG encoding of 1080p frames dominates. Use `--fast` for drafts, `--workers 2-3` for finals, reduce per-frame `fbm` calls by precomputing. |
| Tainted canvas error | Images from another origin without CORS. Serve them locally or use `--capture screenshot`. |
| Process killed (exit 137) | Out of memory from too many workers. Lower `--workers`. |
| Timing drifts from the voice | Use word times from `voice/words.json`; place cues at `word.s - 0.1` so motion anticipates the word. |

## Works with

- Receives from: `storyboard-shot-planning` (shots.json), `camera-direction-cinematics` (moves), every code-rendered style skill (`vox-style`, `visual-capitalist-data-style`, `kinetic-typography-style`, `bytebytego-system-design-style`, `fern-style`, `apple-keynote-product-style` and others), `walk-cycle-character-motion` (procedural figures).
- Hands off to: `video-assembly-render` (clips), `sound-design-mix` (events JSON), `video-quality-review` (readcheck reports in `review/`).
- Alternatives: `manim-animation-engine` for LaTeX-heavy maths, `ai-video-model-prompting` for generated footage.

See `references/scene-authoring.md` for act-blocking patterns, a determinism audit and the 3D checklist, and `examples/parcel-network-sample.md` for a worked request.
