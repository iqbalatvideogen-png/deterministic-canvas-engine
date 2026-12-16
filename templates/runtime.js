// runtime.js - small deterministic animation runtime for code-rendered video scenes.
// Every drawing call depends only on the time value t passed to renderAt(t).
// No Math.random(), no Date.now(), no wall-clock state inside scene code.
// ES module. Import relatively:  import * as R from "./runtime.js";

export const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------
export const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, k) => a + (b - a) * k;
export const invLerp = (a, b, v) => (a === b ? 0 : clamp((v - a) / (b - a)));
export const remap = (v, a0, a1, b0, b1, fn = null) => {
  const k = invLerp(a0, a1, v);
  return lerp(b0, b1, fn ? fn(k) : k);
};
export const smoothstep = (e0, e1, x) => {
  const k = invLerp(e0, e1, x);
  return k * k * (3 - 2 * k);
};

// Easing set. Every function maps [0,1] -> [0,1] (back/elastic overshoot by design).
export const ease = {
  linear: (x) => x,
  inQuad: (x) => x * x,
  outQuad: (x) => 1 - (1 - x) * (1 - x),
  inOutQuad: (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2),
  outCubic: (x) => 1 - Math.pow(1 - x, 3),
  inOutCubic: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  outQuart: (x) => 1 - Math.pow(1 - x, 4),
  inOutQuart: (x) => (x < 0.5 ? 8 * x ** 4 : 1 - Math.pow(-2 * x + 2, 4) / 2),
  outExpo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  inOutExpo: (x) =>
    x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? Math.pow(2, 20 * x - 10) / 2 : (2 - Math.pow(2, -20 * x + 10)) / 2,
  inOutSine: (x) => -(Math.cos(Math.PI * x) - 1) / 2,
  outBack: (x, s = 1.70158) => 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2),
  outElastic: (x) =>
    x <= 0 ? 0 : x >= 1 ? 1 : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * (TAU / 3)) + 1,
};

// Eased progress of t through [a, b], clamped to [0,1].
export function prog(t, a, b, fn = ease.outCubic) {
  return fn(invLerp(a, b, t));
}

// Window helper for acts/shots. Returns visibility info for t inside [a, b].
export function sceneWindow(t, a, b, fadeIn = 0.4, fadeOut = 0.4) {
  const active = t >= a - 1e-6 && t <= b + 1e-6;
  const local = t - a;
  const p = invLerp(a, b, t);
  let alpha = 0;
  if (active) {
    const fi = fadeIn > 0 ? clamp(local / fadeIn) : 1;
    const fo = fadeOut > 0 ? clamp((b - t) / fadeOut) : 1;
    alpha = Math.min(ease.inOutSine(fi), ease.inOutSine(fo));
  }
  return { active, local, p, alpha };
}

// Closed-form damped spring from 0 to 1, evaluated at time since trigger.
// Pure function of elapsed time, so it is safe for frame-accurate seeking.
export function spring(elapsed, { stiffness = 170, damping = 18, mass = 1 } = {}) {
  if (elapsed <= 0) return 0;
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const env = Math.exp(-zeta * w0 * elapsed);
    return 1 - env * (Math.cos(wd * elapsed) + ((zeta * w0) / wd) * Math.sin(wd * elapsed));
  }
  const env = Math.exp(-w0 * elapsed);
  return 1 - env * (1 + w0 * elapsed);
}

// Staggered entrance: item i starts at start + i*step and lasts dur.
export function stagger(t, i, start, step = 0.08, dur = 0.6, fn = ease.outCubic) {
  return prog(t, start + i * step, start + i * step + dur, fn);
}

// ---------------------------------------------------------------------------
// Seeded randomness and noise
// ---------------------------------------------------------------------------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let z = a;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Integer lattice hash -> [0,1)
function latticeValue(ix, iy, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Smooth value noise in [-1, 1].
export function noise2D(x, y, seed = 7) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = latticeValue(x0, y0, seed);
  const b = latticeValue(x0 + 1, y0, seed);
  const c = latticeValue(x0, y0 + 1, seed);
  const d = latticeValue(x0 + 1, y0 + 1, seed);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy) * 2 - 1;
}

// Fractal sum of noise2D (octaves), roughly in [-1, 1].
export function fbm(x, y, seed = 7, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise2D(x * freq, y * freq, seed + o * 101);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------
// Colour helpers
// ---------------------------------------------------------------------------
export function rgba(hex, a = 1) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function mixHex(h1, h2, k) {
  const p = (h) => parseInt(h.replace("#", ""), 16);
  const a = p(h1);
  const b = p(h2);
  const ch = (s) => Math.round(lerp((a >> s) & 255, (b >> s) & 255, clamp(k)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

// ---------------------------------------------------------------------------
// Stage: canvas, aspect, safe areas, text registry, scene contract
// ---------------------------------------------------------------------------
export const ASPECTS = {
  "16:9": { width: 1920, height: 1080, safe: { x0: 96, y0: 72, x1: 1824, y1: 988 } },
  "9:16": { width: 1080, height: 1920, safe: { x0: 72, y0: 140, x1: 1008, y1: 1700 } },
};

export const FONT_STACK = '"Inter", "Noto Sans", "DejaVu Sans", "Helvetica Neue", Arial, sans-serif';
export const MONO_STACK = '"JetBrains Mono", "DejaVu Sans Mono", "Noto Sans Mono", Menlo, monospace';

function readAspect(param) {
  const v = String(param || "16:9").toLowerCase().replace("x", ":");
  return v === "9:16" || v === "vertical" || v === "portrait" ? "9:16" : "16:9";
}

/**
 * createStage({ duration, fps, background, canvas })
 * Reads ?aspect=16:9|9:16, ?capture=1, ?scale=<preview supersample>, ?safe=1 (draw guides).
 */
export function createStage(opts = {}) {
  const params = new URLSearchParams(location.search);
  const aspect = readAspect(params.get("aspect") || opts.aspect);
  const preset = ASPECTS[aspect];
  const capture = params.get("capture") === "1";
  const scale = capture ? 1 : clamp(Number(params.get("scale") || opts.scale || 1), 0.25, 3);
  const canvas = opts.canvas || document.getElementById("stage");
  if (!canvas) throw new Error('runtime.js: no <canvas id="stage"> found');

  const W = preset.width;
  const H = preset.height;
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d");

  const s = preset.safe;
  const stage = {
    canvas,
    ctx,
    W,
    H,
    aspect,
    portrait: aspect === "9:16",
    capture,
    scale,
    duration: opts.duration ?? 10,
    fps: opts.fps ?? 30,
    background: opts.background || "#0B1220",
    showSafe: params.get("safe") === "1",
    safe: { x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1, w: s.x1 - s.x0, h: s.y1 - s.y0, cx: (s.x0 + s.x1) / 2, cy: (s.y0 + s.y1) / 2 },
    // u = layout unit: 1% of the short side. Use it for sizes that must read on both aspects.
    u: Math.min(W, H) / 100,
    _texts: [],
    t: 0,
  };

  // Pick a value by aspect: stage.pick(landscapeValue, portraitValue)
  stage.pick = (land, port) => (stage.portrait ? port : land);

  // Begin a frame: reset transform, clear, reset text registry.
  stage.begin = (t) => {
    stage.t = t;
    stage._texts = [];
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.filter = "none";
    ctx.fillStyle = stage.background;
    ctx.fillRect(0, 0, W, H);
  };

  // End a frame: optional safe-area overlay for authoring.
  stage.end = () => {
    if (!stage.showSafe) return;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.strokeStyle = "rgba(255,0,180,0.85)";
    ctx.setLineDash([12, 8]);
    ctx.lineWidth = 2;
    ctx.strokeRect(s.x0, s.y0, s.x1 - s.x0, s.y1 - s.y0);
    ctx.restore();
  };

  // Map a local point through the current canvas transform to logical frame pixels.
  stage.toFrame = (x, y) => {
    const m = ctx.getTransform();
    return { x: (m.a * x + m.c * y + m.e) / scale, y: (m.b * x + m.d * y + m.f) / scale };
  };

  // Register an axis-aligned box (in local coordinates) for the readability check.
  stage.registerBox = (text, x, y, w, h, alpha = 1, role = "text") => {
    if (alpha < 0.5) return;
    const pts = [stage.toFrame(x, y), stage.toFrame(x + w, y), stage.toFrame(x, y + h), stage.toFrame(x + w, y + h)];
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    stage._texts.push({ text, x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0, alpha, role });
  };

  /**
   * drawText(text, x, y, opts) - draws (optionally wrapped) text and registers its box.
   * opts: size, weight, font, color, align (left|center|right), baseline ("top"|"middle"|"alphabetic"),
   *       maxWidth (wrap width), lineHeight (multiplier), alpha, tracking (px), role, shadow
   * Returns { w, h, lines }.
   */
  stage.drawText = (text, x, y, o = {}) => {
    const size = o.size ?? 48;
    const weight = o.weight ?? 600;
    const family = o.font ?? FONT_STACK;
    const alpha = o.alpha ?? 1;
    const lh = (o.lineHeight ?? 1.18) * size;
    const align = o.align ?? "left";
    ctx.save();
    ctx.font = `${weight} ${size}px ${family}`;
    if (o.tracking) ctx.letterSpacing = `${o.tracking}px`;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    const lines = o.maxWidth ? wrapLines(ctx, String(text), o.maxWidth) : String(text).split("\n");
    const widths = lines.map((l) => ctx.measureText(l).width);
    const w = Math.max(0, ...widths);
    const h = lines.length * lh;
    // Convert the requested baseline into a top edge for the block.
    const base = o.baseline ?? "top";
    let top = y;
    if (base === "middle") top = y - h / 2;
    else if (base === "bottom") top = y - h;
    else if (base === "alphabetic") top = y - size * 0.92;
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = o.color ?? "#F2F5FA";
    if (o.shadow) {
      ctx.shadowColor = o.shadow.color ?? "rgba(0,0,0,0.45)";
      ctx.shadowBlur = o.shadow.blur ?? 18;
      ctx.shadowOffsetY = o.shadow.y ?? 4;
    }
    lines.forEach((line, i) => {
      ctx.fillText(line, x, top + size * 0.92 + i * lh);
    });
    ctx.restore();
    const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    if (o.register !== false && String(text).trim()) {
      stage.registerBox(String(text), left, top, w, h, alpha * ctx.globalAlpha, o.role ?? "text");
    }
    return { w, h, lines, left, top };
  };

  // 0..1 visibility factor for a local-space box: 1 when it sits `margin` px inside the safe area,
  // falling to 0 as any edge reaches the safe-area border. Multiply label alpha by it so labels
  // fade out cleanly when the camera pans them toward the frame edge instead of being clipped.
  stage.edgeFade = (x0, y0, x1, y1, margin = 90) => {
    const a = stage.toFrame(x0, y0);
    const b = stage.toFrame(x1, y1);
    const inside = Math.min(
      Math.min(a.x, b.x) - s.x0, s.x1 - Math.max(a.x, b.x),
      Math.min(a.y, b.y) - s.y0, s.y1 - Math.max(a.y, b.y)
    );
    return smoothstep(0, margin, inside);
  };

  stage.measure = (text, size = 48, weight = 600, family = FONT_STACK) => {
    ctx.save();
    ctx.font = `${weight} ${size}px ${family}`;
    const m = ctx.measureText(text).width;
    ctx.restore();
    return m;
  };

  // Largest font size <= maxSize that fits text on one line inside width.
  stage.fitSize = (text, width, maxSize = 96, weight = 700, family = FONT_STACK) => {
    const w = stage.measure(text, maxSize, weight, family);
    return w <= width ? maxSize : Math.floor((maxSize * width) / w);
  };

  /**
   * camera(t, cam, draw) - wraps draw() in a virtual camera.
   * cam: { x, y } world point placed at frame centre, zoom, rot (radians),
   *      shake (px amplitude), shakeFreq (Hz), seed
   */
  stage.camera = (cam, draw) => {
    const zoom = cam.zoom ?? 1;
    let sx = 0;
    let sy = 0;
    if (cam.shake) {
      const f = cam.shakeFreq ?? 9;
      sx = noise2D(stage.t * f, 0.5, cam.seed ?? 11) * cam.shake;
      sy = noise2D(0.5, stage.t * f, (cam.seed ?? 11) + 3) * cam.shake;
    }
    ctx.save();
    ctx.translate(W / 2 + sx, H / 2 + sy);
    ctx.rotate(cam.rot ?? 0);
    ctx.scale(zoom, zoom);
    ctx.translate(-(cam.x ?? W / 2), -(cam.y ?? H / 2));
    draw();
    ctx.restore();
  };

  /**
   * mount(renderFn, extra) - publishes window.__scene and starts preview playback when not capturing.
   * renderFn(t, stage) draws one frame. extra: { events, ready }
   */
  stage.mount = (renderFn, extra = {}) => {
    const renderAt = (t) => {
      const tt = clamp(t, 0, stage.duration);
      stage.begin(tt);
      const out = renderFn(tt, stage);
      const finish = () => stage.end();
      if (out && typeof out.then === "function") return out.then(finish);
      finish();
      return undefined;
    };
    const fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    const ready = Promise.all([fontsReady, extra.ready || Promise.resolve()]).then(() => true);
    window.__scene = {
      duration: stage.duration,
      fps: stage.fps,
      width: W,
      height: H,
      aspect,
      renderAt,
      ready,
      events: extra.events || [],
      texts(t) {
        renderAt(t);
        return stage._texts.map((b) => ({ ...b }));
      },
    };
    if (!capture) startPreview(stage, renderAt, ready);
    else ready.then(() => renderAt(0));
    return window.__scene;
  };

  if (!capture) fitPreview(canvas, W, H);
  return stage;
}

function fitPreview(canvas, W, H) {
  const apply = () => {
    const k = Math.min(window.innerWidth / W, window.innerHeight / H);
    canvas.style.width = `${Math.floor(W * k)}px`;
    canvas.style.height = `${Math.floor(H * k)}px`;
  };
  document.body.style.margin = "0";
  document.body.style.background = "#05070B";
  document.body.style.display = "grid";
  document.body.style.placeItems = "center";
  document.body.style.height = "100vh";
  document.body.style.overflow = "hidden";
  window.addEventListener("resize", apply);
  apply();
}

// Preview loop: the only place wall-clock time is read. Never used during capture.
function startPreview(stage, renderAt, ready) {
  let t0 = null;
  let paused = false;
  let pausedAt = 0;
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      paused = !paused;
      if (!paused) t0 = null;
    }
  });
  ready.then(() => {
    const loop = (now) => {
      if (!paused) {
        if (t0 === null) t0 = now - pausedAt * 1000;
        pausedAt = ((now - t0) / 1000) % stage.duration;
        renderAt(pausedAt);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

export function wrapLines(ctx, text, maxWidth) {
  const out = [];
  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        out.push(line);
        line = word;
      } else line = test;
    }
    out.push(line);
  }
  return out;
}

// Camera that zooms while keeping frame point (px, py) fixed on screen.
// Use it for push-ins on left-aligned text so the text never slides out of the safe area.
export function zoomAbout(W, H, px, py, zoom) {
  return { x: px - (px - W / 2) / zoom, y: py - (py - H / 2) / zoom, zoom };
}

// Keyframed camera track: keys = [{ t, x, y, zoom, rot }], eased between keys.
export function cameraTrack(t, keys, fn = ease.inOutCubic) {
  if (t <= keys[0].t) return { ...keys[0] };
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t <= b.t) {
      const k = fn(invLerp(a.t, b.t, t));
      return {
        x: lerp(a.x, b.x, k),
        y: lerp(a.y, b.y, k),
        zoom: lerp(a.zoom ?? 1, b.zoom ?? 1, k),
        rot: lerp(a.rot ?? 0, b.rot ?? 0, k),
      };
    }
  }
  return { ...keys[keys.length - 1] };
}

// ---------------------------------------------------------------------------
// Backgrounds and texture
// ---------------------------------------------------------------------------
export function gradientBackground(ctx, W, H, top, bottom) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

export function glow(ctx, x, y, r, color, alpha = 0.35) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(color, alpha));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

export function vignette(ctx, W, H, strength = 0.5) {
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

// Film grain: a seeded tile regenerated per frame index (deterministic, cached).
const grainCache = new Map();
export function grain(ctx, W, H, t, { fps = 30, amount = 0.06, tile = 256, seed = 3 } = {}) {
  const frame = Math.floor(t * fps) % 8; // 8 cycling tiles is enough to read as live grain
  const key = `${tile}:${seed}:${frame}`;
  let c = grainCache.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = c.height = tile;
    const g = c.getContext("2d");
    const img = g.createImageData(tile, tile);
    const rnd = mulberry32(seed * 977 + frame * 131);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.floor(rnd() * 255);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    grainCache.set(key, c);
  }
  ctx.save();
  ctx.globalAlpha = amount;
  ctx.globalCompositeOperation = "overlay";
  ctx.fillStyle = ctx.createPattern(c, "repeat");
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

export function dotGrid(ctx, x0, y0, x1, y1, { gap = 40, r = 1.6, color = "rgba(255,255,255,0.10)" } = {}) {
  ctx.save();
  ctx.fillStyle = color;
  for (let y = y0; y <= y1; y += gap) {
    for (let x = x0; x <= x1; x += gap) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------
export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** card(ctx, x, y, w, h, { fill, stroke, radius, shadow, accent }) - panel with soft drop shadow and optional accent bar. */
export function card(ctx, x, y, w, h, o = {}) {
  const r = o.radius ?? 22;
  ctx.save();
  if (o.shadow !== false) {
    ctx.shadowColor = o.shadowColor ?? "rgba(0,0,0,0.38)";
    ctx.shadowBlur = o.shadowBlur ?? 40;
    ctx.shadowOffsetY = o.shadowY ?? 14;
  }
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = o.fill ?? "#141D2F";
  ctx.fill();
  ctx.shadowColor = "transparent";
  if (o.stroke) {
    ctx.lineWidth = o.strokeWidth ?? 2;
    ctx.strokeStyle = o.stroke;
    ctx.stroke();
  }
  if (o.accent) {
    ctx.save();
    roundRect(ctx, x, y, w, h, r);
    ctx.clip();
    ctx.fillStyle = o.accent;
    ctx.fillRect(x, y, o.accentWidth ?? 8, h);
    ctx.restore();
  }
  ctx.restore();
}

/** arrow(ctx, x1, y1, x2, y2, progress, { color, width, head, bend }) - draws on from start to end. bend curves it (px). */
export function arrow(ctx, x1, y1, x2, y2, progress = 1, o = {}) {
  if (progress <= 0) return;
  const bend = o.bend ?? 0;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const cx = mx + (-(y2 - y1) / len) * bend;
  const cy = my + ((x2 - x1) / len) * bend;
  const pt = (k) => ({
    x: (1 - k) * (1 - k) * x1 + 2 * (1 - k) * k * cx + k * k * x2,
    y: (1 - k) * (1 - k) * y1 + 2 * (1 - k) * k * cy + k * k * y2,
  });
  const steps = 48;
  const end = clamp(progress);
  ctx.save();
  ctx.strokeStyle = o.color ?? "#F2F5FA";
  ctx.fillStyle = o.color ?? "#F2F5FA";
  ctx.lineWidth = o.width ?? 6;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (o.dash) ctx.setLineDash(o.dash);
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const p = pt((i / steps) * end);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  const tip = pt(end);
  const prev = pt(Math.max(0, end - 0.02));
  const ang = Math.atan2(tip.y - prev.y, tip.x - prev.x);
  const hs = (o.head ?? 22) * smoothstep(0, 0.15, end);
  ctx.beginPath();
  ctx.moveTo(tip.x + Math.cos(ang) * hs * 0.4, tip.y + Math.sin(ang) * hs * 0.4);
  ctx.lineTo(tip.x + Math.cos(ang + 2.5) * hs, tip.y + Math.sin(ang + 2.5) * hs);
  ctx.lineTo(tip.x + Math.cos(ang - 2.5) * hs, tip.y + Math.sin(ang - 2.5) * hs);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * lineChart(stage, box, values, progress, opts)
 * box = {x,y,w,h}. values = numbers. Draws axes, gridlines, the line drawn on by progress,
 * a filled area, and a moving head dot with value label.
 * opts: color, min, max, grid (count), label(v) formatter, fill (bool), lineWidth, labelSize
 */
export function lineChart(stage, box, values, progress = 1, o = {}) {
  const { ctx } = stage;
  const min = o.min ?? Math.min(...values);
  const max = o.max ?? Math.max(...values);
  const color = o.color ?? "#3DD6C6";
  const n = values.length;
  const X = (i) => box.x + (i / (n - 1)) * box.w;
  const Y = (v) => box.y + box.h - ((v - min) / (max - min || 1)) * box.h;
  ctx.save();
  // grid
  const grid = o.grid ?? 4;
  ctx.strokeStyle = o.gridColor ?? "rgba(255,255,255,0.08)";
  ctx.lineWidth = 2;
  for (let g = 0; g <= grid; g++) {
    const y = box.y + (g / grid) * box.h;
    ctx.beginPath();
    ctx.moveTo(box.x, y);
    ctx.lineTo(box.x + box.w, y);
    ctx.stroke();
  }
  const p = clamp(progress) * (n - 1);
  const whole = Math.floor(p);
  const frac = p - whole;
  const pts = [];
  for (let i = 0; i <= whole; i++) pts.push({ x: X(i), y: Y(values[i]) });
  if (whole < n - 1) pts.push({ x: lerp(X(whole), X(whole + 1), frac), y: lerp(Y(values[whole]), Y(values[whole + 1]), frac) });
  if (pts.length > 1) {
    if (o.fill !== false) {
      const g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
      g.addColorStop(0, rgba(color, 0.32));
      g.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, box.y + box.h);
      pts.forEach((q) => ctx.lineTo(q.x, q.y));
      ctx.lineTo(pts[pts.length - 1].x, box.y + box.h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = o.lineWidth ?? 7;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.stroke();
    const head = pts[pts.length - 1];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(head.x, head.y, (o.lineWidth ?? 7) * 1.6, 0, TAU);
    ctx.fill();
    glow(ctx, head.x, head.y, 60, color, 0.35);
    if (o.label) {
      const v = whole < n - 1 ? lerp(values[whole], values[whole + 1], frac) : values[n - 1];
      const size = o.labelSize ?? 34;
      stage.drawText(o.label(v), head.x, head.y - size * 2.1, {
        size, weight: 700, color: "#F2F5FA", align: "center", role: "chart-label",
      });
    }
  }
  ctx.restore();
}

/**
 * barChart(stage, box, items, progress, opts) - items = [{label, value, color}]
 * Vertical bars that grow in with a stagger. opts: max, labelSize, valueFormat(v), gap (0..1)
 */
export function barChart(stage, box, items, progress = 1, o = {}) {
  const { ctx } = stage;
  const max = o.max ?? Math.max(...items.map((d) => d.value));
  const gap = o.gap ?? 0.32;
  const n = items.length;
  const slot = box.w / n;
  const bw = slot * (1 - gap);
  const ls = o.labelSize ?? 30;
  ctx.save();
  items.forEach((d, i) => {
    const k = ease.outBack(clamp(progress * (n + 1) - i * 0.9), 1.2);
    const h = Math.max(0, (d.value / max) * box.h * clamp(k, 0, 1.08));
    const x = box.x + i * slot + (slot - bw) / 2;
    const y = box.y + box.h - h;
    ctx.fillStyle = d.color ?? "#8B7CFF";
    roundRect(ctx, x, y, bw, h, Math.min(14, bw / 4));
    ctx.fill();
    const a = clamp(k * 1.5);
    if (a > 0.05) {
      stage.drawText(d.label, x + bw / 2, box.y + box.h + ls * 0.5, {
        size: ls, weight: 600, color: "#9AA9C2", align: "center", alpha: a, role: "axis",
      });
      if (o.valueFormat) {
        stage.drawText(o.valueFormat(d.value * clamp(k)), x + bw / 2, y - ls * 1.6, {
          size: ls, weight: 800, color: "#F2F5FA", align: "center", alpha: a, role: "chart-label",
        });
      }
    }
  });
  ctx.restore();
}

/** mapPin(stage, x, y, label, progress, { color, size, labelSide }) - drops in with a bounce and pulses. */
export function mapPin(stage, x, y, label, progress = 1, o = {}) {
  const { ctx } = stage;
  if (progress <= 0) return;
  const size = o.size ?? 26;
  const color = o.color ?? "#FF6B6B";
  const drop = ease.outBack(clamp(progress * 1.6), 2.2);
  const yy = y - (1 - clamp(drop)) * 80;
  ctx.save();
  const pulse = (stage.t * 0.9) % 1;
  ctx.strokeStyle = rgba(color, 0.6 * (1 - pulse) * clamp(progress * 2));
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(x, y, size * (0.6 + pulse * 1.8), size * (0.25 + pulse * 0.7), 0, 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = clamp(progress * 3);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, yy);
  ctx.bezierCurveTo(x - size * 0.9, yy - size * 1.1, x - size * 0.9, yy - size * 2.2, x, yy - size * 2.2);
  ctx.bezierCurveTo(x + size * 0.9, yy - size * 2.2, x + size * 0.9, yy - size * 1.1, x, yy);
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.arc(x, yy - size * 1.5, size * 0.32, 0, TAU);
  ctx.fill();
  ctx.restore();
  if (label) {
    const ls = o.labelSize ?? 30;
    const side = o.labelSide ?? "right";
    const lx = side === "right" ? x + size * 1.2 : side === "left" ? x - size * 1.2 : x;
    const lw = stage.measure(label, ls, 700);
    const bx0 = side === "right" ? lx : side === "left" ? lx - lw : lx - lw / 2;
    const fade = o.fadeAtEdges === false ? 1 : stage.edgeFade(bx0, yy - size * 1.5 - ls * 0.6, bx0 + lw, yy - size * 1.5 + ls * 0.6);
    stage.drawText(label, lx, yy - size * 1.5, {
      size: ls, weight: 700, color: o.labelColor ?? "#F2F5FA", baseline: "middle",
      align: side === "right" ? "left" : side === "left" ? "right" : "center",
      alpha: clamp(progress * 2 - 0.6) * fade, role: "label",
    });
  }
}

/** routeArc(ctx, p1, p2, progress, { color, width, lift, dash, comet }) - great-circle-like arc between two points. */
export function routeArc(ctx, p1, p2, progress = 1, o = {}) {
  if (progress <= 0) return;
  const lift = o.lift ?? 0.28;
  const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const cx = (p1.x + p2.x) / 2;
  const cy = (p1.y + p2.y) / 2 - d * lift;
  const at = (k) => ({
    x: (1 - k) * (1 - k) * p1.x + 2 * (1 - k) * k * cx + k * k * p2.x,
    y: (1 - k) * (1 - k) * p1.y + 2 * (1 - k) * k * cy + k * k * p2.y,
  });
  const end = clamp(progress);
  const color = o.color ?? "#FFB547";
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = rgba(color, 0.9);
  ctx.lineWidth = o.width ?? 5;
  if (o.dash) ctx.setLineDash(o.dash);
  ctx.beginPath();
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    const q = at((i / steps) * end);
    if (i === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  }
  ctx.stroke();
  if (o.comet !== false && end < 1) {
    const h = at(end);
    glow(ctx, h.x, h.y, 34, color, 0.8);
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(h.x, h.y, (o.width ?? 5) * 1.1, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * isoPrism(ctx, x, y, w, d, h, { top, left, right, stroke }) - isometric box.
 * (x, y) is the screen position of the ground-level BACK corner (the top-most point of the footprint).
 * w runs down-right, d runs down-left, h is up. The two visible sides and the top are filled.
 */
export function isoPrism(ctx, x, y, w, d, h, o = {}) {
  const cos = Math.cos(Math.PI / 6);
  const sin = 0.5;
  const P = (ix, iy, iz) => ({ x: x + (ix - iy) * cos, y: y + (ix + iy) * sin - iz });
  const A = P(0, 0, h);
  const B = P(w, 0, h);
  const C = P(w, d, h);
  const D = P(0, d, h);
  const E = P(w, 0, 0);
  const F = P(0, d, 0);
  const G = P(w, d, 0);
  const poly = (pts, fill) => {
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (o.stroke) {
      ctx.strokeStyle = o.stroke;
      ctx.lineWidth = o.strokeWidth ?? 1.5;
      ctx.stroke();
    }
  };
  ctx.save();
  // Visible faces for this projection: top, +x side (right), +y side (left).
  poly([B, C, G, E], o.right ?? "#2A3A5C");
  poly([D, C, G, F], o.left ?? "#1E2B46");
  poly([A, B, C, D], o.top ?? "#3C5180");
  ctx.restore();
  return { top: { x: (A.x + C.x) / 2, y: (A.y + C.y) / 2 } };
}

// Typewriter helper: returns the visible substring of text at progress k.
export function typeOn(text, k) {
  return text.slice(0, Math.round(clamp(k) * text.length));
}
