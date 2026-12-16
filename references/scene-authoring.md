# Scene authoring reference

Deep material for `deterministic-canvas-engine`. Read when writing a new scene from scratch or auditing one that misbehaves.

## 1. Skeleton

```js
import * as R from "./runtime.js";
const stage = R.createStage({ duration: 18, fps: 30, background: "#0A1120" });
const { ctx, W, H, safe } = stage;

// Load-time, seeded data. Computed once; never per frame.
const rnd = R.mulberry32(20261215);
const stars = Array.from({ length: 120 }, () => ({ x: rnd(), y: rnd(), r: 0.5 + rnd() * 1.5 }));

const ACT = { hook: [0, 4.5], build: [4.0, 10.5], proof: [10.0, 15.0], end: [14.5, 18] };

function render(t) {
  backdrop(t);
  for (const [name, [a, b]] of Object.entries(ACT)) {
    const win = R.sceneWindow(t, a, b, a === 0 ? 0 : 0.5, b === stage.duration ? 0 : 0.5);
    if (win.active && win.alpha > 0.001) acts[name](t, win);
  }
  R.vignette(ctx, W, H, 0.4);
  R.grain(ctx, W, H, t, { amount: 0.04 });
}
stage.mount(render, { events: [{ t: 4.2, sfx: "whoosh", gain: -12 }] });
```

## 2. Act blocking from a shot list

| shots.json field | Scene code |
|---|---|
| `start`, `end` | `ACT` entry; overlap neighbours 0.4-0.6 s |
| `visual` | the act function's subject; one dominant object per act |
| `camera` | `stage.camera(...)` inside the act, driven by `prog(t, ...)` local to the act |
| `text_on_screen` | `stage.drawText` calls; check word budget |
| `sfx` | `events` entries at the contact frame |

Local time inside an act: `const lt = t - ACT.build[0];` Then every timing in that act is relative, so moving the act in the edit changes one number.

## 3. Composition per aspect

| Element | 16:9 | 9:16 |
|---|---|---|
| Title block | left third, top 25 % | full width, top 30 % |
| Two panels | side by side, 40/60 split | stacked, chart on top |
| Map | wide, camera pans horizontally | taller world, camera tilts vertically |
| Lower caption card | 900 px wide, bottom-left | full safe width, above y=1700 |
| Hero object | right third | centre, below the title |

A portrait world can be taller than the frame; tilt instead of zoom when both panels already fit.

## 4. Determinism audit

Search the scene for these and remove them from drawing code:

```
grep -nE "Math.random|Date.now|performance.now|setTimeout|setInterval|requestAnimationFrame|\+= *dt|velocity|\.animate\(" scene.html
```

`requestAnimationFrame` may appear only in the runtime's preview loop. Particles: position = base + f(t * speed, seed). Physics: use closed-form motion (spring, projectile `y = y0 + v t - g t^2 / 2`) or pre-simulate at load with a fixed step into an array and index it by `Math.floor(t * fps)`.

Verification: render the same `--still` twice and compare hashes:

```
python3 scripts/render_scene.py scene.html --still 7 --out a.png && \
python3 scripts/render_scene.py scene.html --still 7 --out b.png && cmp a.png b.png && echo deterministic
```

## 5. Palettes that work on dark explainer backgrounds

| Role | Night (default) | Paper | Neon data |
|---|---|---|---|
| Background | #0A1120 -> #060A14 | #F3EEE3 | #07070C |
| Panel | #121B2E | #FFFFFF | #111122 |
| Ink | #F2F5FA | #1D1B18 | #EDEBFF |
| Muted | #8E9DB8 | #6E675C | #7F7AA8 |
| Accent 1 | #FFB547 amber | #D9472B vermilion | #00E5FF cyan |
| Accent 2 | #3DD6C6 teal | #2B5DA8 blue | #FF2E88 magenta |
| Alert | #FF6B6B | #B3261E | #FFE14D |

Use one accent for "look here now"; the second for the comparison; alert only for the problem.

## 6. Three.js checklist

- Import map pinned to three@0.160.0; addons from `three/addons/`.
- Offscreen renderer, composited with `drawImage`; titles in 2D after.
- `castShadow`/`receiveShadow` on hero objects and floor; shadow camera bounds tight around the set (+-7 units) for sharp soft shadows.
- Background = fog colour; floor large.
- Camera path: orbit angle, radius and height each `lerp`ed by an eased `t / duration`. 40-80 degrees of orbit over 10-15 s reads as calm and expensive. Faster than 15 degrees per second reads as a showreel, not an explanation.
- Materials: `MeshPhysicalMaterial` with clearcoat for hero plastics, metalness 1 / roughness 0.15-0.25 for metals, roughness 0.4-0.6 for matte props.
- Avoid `transmission` and very high shadow map sizes under SwiftShader: they render, but slowly.

## 7. Performance budget (software rendering, 1080p)

| Item | Cost per frame (approx.) |
|---|---|
| 2,000 small arcs | 10-20 ms |
| Full-frame gradient + vignette + grain | 5-10 ms |
| PNG encode of the frame | 300-900 ms (dominant) |
| JPEG encode (q95) | 100-250 ms |
| Three.js scene, 6 meshes, soft shadows, SwiftShader | 80-300 ms |

So for drafts, JPEG frames and 2-3 workers; for finals, PNG frames overnight is acceptable.
