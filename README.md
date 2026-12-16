# Deterministic Canvas & Three.js Engine

> Pure-code animation runtime: frame = f(t), Canvas2D/Three.js scenes, headless frame capture to MP4, layout/readability check.

Part of the **[AI Video Production Skills](https://github.com/iqbalatvideogen-png/AI-Video-Production-Skills)** library (Engines (technical)). Version 1.2.0.

Builds and renders code-driven animation scenes where every frame is a pure function of time t: Canvas2D or Three.js pages that follow the Scene HTML contract, rendered frame-accurately in headless Chromium (Playwright) and piped to FFmpeg as H.264 MP4 in 16:9 and 9:16. Ships a small runtime (seeded PRNG, noise, easing, springs, camera push/pan/shake, text with readability boxes, cards, arrows, line and bar charts, map pins, route arcs, isometric prisms), demo scenes, render_scene.py and readcheck.py (safe area, text overlap, blank and frozen frames). Use when the user says "render this scene", "HTML animation to MP4", "canvas animation", "Three.js explainer", "code-rendered video", "frame-accurate render", "headless render", "deterministic animation", "motion graphics in code", or when any style skill needs its templates/scene.html turned into a clip.

## Install

Claude Code (personal skills folder):

```bash
git clone https://github.com/iqbalatvideogen-png/deterministic-canvas-engine.git ~/.claude/skills/deterministic-canvas-engine
```

Project-only install: clone into `<your-project>/.claude/skills/deterministic-canvas-engine` instead.

Claude.ai / Claude Desktop: download this repo as a ZIP and upload it under Settings → Capabilities → Skills.

Check: start Claude Code and ask *"What skills do you have for video?"*. `deterministic-canvas-engine` should be listed.

## Use

Just describe what you want; Claude loads the skill when the request matches. You can also name it:

```text
Use the deterministic-canvas-engine skill to ...
```

For the full idea-to-video pipeline, also install `video-explainer`, which routes between all skills in the library.

## What's inside

```text
SKILL.md
VERSION
examples/
  parcel-network-sample.md
references/
  scene-authoring.md
scripts/
  readcheck.py
  render_scene.py
templates/
  runtime.js
  scene.html
  three-scene.html
```

## Requirements

See the *Inputs* and *Workflow* sections of [SKILL.md](SKILL.md). Typical tools: Python 3.10+, Node 18+, FFmpeg, Playwright (Chromium) for code-rendered styles. Narration uses your own recorded voice or ElevenLabs (API key in the `ELEVENLABS_API_KEY` environment variable, never in chat).

## Credits

Inspired by the publicly visible techniques of DoorlessAI explainer-video runtime. This is an independent, original skill: it is not affiliated with or endorsed by them, and it contains none of their assets. Technique research drew on the MIT-licensed [DoorlessAI explainer-video](https://github.com/doorlessai/explainer-video) and [stickman-video-director](https://github.com/doorlessai/stickman-video-director) projects; no code or text was copied from them.

## License

MIT. See [LICENSE](LICENSE).
