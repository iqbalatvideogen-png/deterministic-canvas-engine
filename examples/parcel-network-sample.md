# Worked example: a 16-second sample scene in both aspects

## Request

> "I'm making an explainer about why deliveries are slow. Can you build a 15-20 second animated sample in code, landscape and vertical, so I can approve the look before we do the whole thing? Use made-up numbers for now."

## What the skill produces

### 1. Shot rows used (from `storyboard/shots.json`, excerpt)

```json
[
  {"id": "S01", "beat": "B01", "start": 0.0, "end": 4.2, "visual": "title + parcel object", "camera": "slow push-in", "text_on_screen": "One parcel. Three hand-offs. Where does the time go?", "sfx": "soft whoosh"},
  {"id": "S02", "beat": "B02", "start": 3.7, "end": 8.7, "visual": "dot-matrix map, 3 pins, 2 route arcs", "camera": "follow the parcel, then pull wide", "text_on_screen": "Each hand-off is a queue.", "sfx": "pin drops"},
  {"id": "S03", "beat": "B03", "start": 8.2, "end": 12.9, "visual": "cumulative hours line + where-the-time-went bars", "camera": "tight on line, pull back to reveal bars", "text_on_screen": "Hours elapsed / Where the 38 h went", "sfx": "data ticks"},
  {"id": "S04", "beat": "B04", "start": 12.4, "end": 16.0, "visual": "isometric stacks rise", "camera": "settle from 1.08 to 1.0", "text_on_screen": "Shorter queues beat faster trucks.", "sfx": "rise swell"}
]
```

### 2. Act plan

| Act | Seconds | Dominant object | Camera | Entrance timing |
|---|---|---|---|---|
| Hook | 0-4.2 | headline, iso parcel | `zoomAbout` left text edge, 1.00 -> 1.07 | lines stagger 0.55 s, outExpo 0.8 s; parcel spring at 0.9 s |
| Map | 3.7-8.7 | route between pins | follows arc head at 60 % (45 % in 9:16), wide pull at 3.9-4.9 s local | pins at 0.2 / 2.2 / 3.7 s local, arcs 1.3 s each |
| Data | 8.2-12.9 | line chart | 16:9: zoom 1.45 -> 1.0; 9:16: tilt only | line 1.9 s inOutSine; bars outBack, staggered |
| Close | 12.4-16 | iso stacks | slight rotation settle | springs staggered by (i+j) x 0.12 s |

Layout forks: hook text left (16:9) vs. top-third with parcel below (9:16); charts side by side vs. stacked; closing stack left + text right vs. stack centre + text bottom.

### 3. Commands run

```
python3 scripts/readcheck.py scenes/sample/scene.html --samples 24 --shots review/readcheck
python3 scripts/render_scene.py scenes/sample/scene.html --aspect 16:9 --out out/sample-16x9.mp4 --events-out audio/events-sample.json
python3 scripts/render_scene.py scenes/sample/scene.html --aspect 9:16 --out out/sample-9x16.mp4
```

First readcheck found real problems, fixed before the gate:
- push-in zoom carried the headline left of x=96 (fixed with `zoomAbout`),
- "Sort centre" label cut by the 9:16 frame edge (label moved to the left side in portrait),
- pin labels clipped while the camera panned (added `edgeFade`),
- bar labels below y=1700 during the portrait tilt (bars start after the tilt).

### 4. Gate message

> Sample ready: `out/sample-16x9.mp4` and `out/sample-9x16.mp4` (16 s each), stills in `review/readcheck/`. Numbers on screen are labelled illustrative. Is this the look and motion for the whole video?
