/**
 * Image Studio photo-edit document, shared by the server (validation) and the browser (render).
 * Editing is non-destructive: source images are never changed. A document holds:
 *   canvas   the working size in pixels (from the first photo)
 *   layers   bottom first: image, text, fill or gradient layers, each with position, rotation,
 *            opacity, blend mode, per-layer colour and an optional mask (painted strokes,
 *            rectangles, ellipses, a linear gradient; invert and feather)
 *   adjust   global colour and tone, applied after compositing; `look` is the preset it came from
 *   crop     the output rectangle, quarter-turn rotation, straighten angle and flips
 */

export const BLENDS = {
  'source-over': 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', 'soft-light': 'Soft light', 'hard-light': 'Hard light',
  darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'Colour dodge', 'color-burn': 'Colour burn', difference: 'Difference', exclusion: 'Exclusion',
  hue: 'Hue', saturation: 'Saturation', color: 'Colour', luminosity: 'Luminosity',
};
/** Global adjustments: [min, max, default, label]. */
export const ADJUST = {
  exposure: [-2, 2, 0, 'Exposure'], contrast: [-100, 100, 0, 'Contrast'], highlights: [-100, 100, 0, 'Highlights'], shadows: [-100, 100, 0, 'Shadows'],
  whites: [-100, 100, 0, 'Whites'], blacks: [-100, 100, 0, 'Blacks'], temperature: [-100, 100, 0, 'Temperature'], tint: [-100, 100, 0, 'Tint'],
  vibrance: [-100, 100, 0, 'Vibrance'], saturation: [-100, 100, 0, 'Saturation'], hue: [-180, 180, 0, 'Hue'], fade: [0, 100, 0, 'Fade'],
  vignette: [0, 100, 0, 'Vignette'], grain: [0, 100, 0, 'Grain'], sharpen: [0, 100, 0, 'Sharpen'],
};
/** Per-layer adjustments use canvas filters: [min, max, default, label]. */
export const LAYER_ADJUST = {
  brightness: [0, 200, 100, 'Brightness'], contrast: [0, 200, 100, 'Contrast'], saturation: [0, 300, 100, 'Saturation'],
  hue: [-180, 180, 0, 'Hue'], blur: [0, 40, 0, 'Blur'], grayscale: [0, 100, 0, 'Greyscale'], sepia: [0, 100, 0, 'Sepia'], invert: [0, 100, 0, 'Invert'],
};
export const LOOKS = {
  none: { label: 'Original', adjust: {} },
  vivid: { label: 'Vivid', adjust: { contrast: 18, vibrance: 35, saturation: 8, shadows: 10 } },
  warm: { label: 'Golden hour', adjust: { temperature: 35, tint: 6, exposure: 0.1, highlights: -10, vibrance: 15 } },
  cool: { label: 'Cool', adjust: { temperature: -30, tint: -4, contrast: 6 } },
  film: { label: 'Faded film', adjust: { fade: 30, contrast: -12, saturation: -15, temperature: 12, grain: 25, blacks: 15 } },
  matte: { label: 'Matte', adjust: { fade: 20, contrast: -20, highlights: -15, shadows: 20 } },
  mono: { label: 'Black and white', adjust: { saturation: -100, contrast: 20 } },
  noir: { label: 'Noir', adjust: { saturation: -100, contrast: 55, blacks: -25, vignette: 45, grain: 15 } },
  sepia: { label: 'Sepia', adjust: { saturation: -100, temperature: 60, tint: 10, fade: 12 } },
  cinematic: { label: 'Teal and orange', adjust: { contrast: 15, temperature: 8, tint: -8, vibrance: 20, shadows: -5, vignette: 25 } },
  punch: { label: 'Punchy', adjust: { contrast: 35, vibrance: 25, sharpen: 30, blacks: -10 } },
};
export const CROP_RATIOS = { free: 'Free', original: 'Original', '1:1': 'Square 1:1', '4:5': 'Portrait 4:5', '3:2': 'Photo 3:2', '16:9': 'Wide 16:9', '9:16': 'Story 9:16', '2:3': 'Portrait 2:3' };
export const FONTS = ['Inter', 'Georgia', 'Arial', 'Impact', 'Courier New', 'Trebuchet MS'];

const clamp = (v, lo, hi, d = lo) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v, max = 200, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const pick = (v, obj, d) => (Object.hasOwn(obj, v) ? v : d);
const hex = (v, d = '#ffffff') => (/^#[0-9a-f]{6}$/i.test(v ?? '') ? v.toLowerCase() : d);
let counter = 0;
export const uid = (p = 'p') => `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const id = (v, p) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : uid(p));
const assetRef = (v) => (typeof v === 'string' && /^[\w-]{1,60}$/.test(v) ? v : null);
const r2 = (n) => Math.round(n * 100) / 100;
const MAX = 12000;

export const defaultAdjust = () => Object.fromEntries(Object.entries(ADJUST).map(([k, [, , d]]) => [k, d]));
export const defaultLayerAdjust = () => Object.fromEntries(Object.entries(LAYER_ADJUST).map(([k, [, , d]]) => [k, d]));
const sanAdjust = (a = {}, spec) => Object.fromEntries(Object.entries(spec).map(([k, [lo, hi, d]]) => [k, r2(clamp(a?.[k], lo, hi, d))]));

function sanitizeMask(m = {}) {
  const shapes = (Array.isArray(m.shapes) ? m.shapes : []).slice(0, 50).map((s) => ({
    type: pick(s?.type, { rect: 1, ellipse: 1 }, 'rect'), mode: pick(s?.mode, { add: 1, erase: 1 }, 'add'),
    x: r2(clamp(s?.x, -MAX, MAX, 0)), y: r2(clamp(s?.y, -MAX, MAX, 0)), w: r2(clamp(s?.w, 1, MAX * 2, 100)), h: r2(clamp(s?.h, 1, MAX * 2, 100)),
  }));
  const strokes = (Array.isArray(m.strokes) ? m.strokes : []).slice(0, 400).map((s) => ({
    mode: pick(s?.mode, { add: 1, erase: 1 }, 'add'), size: r2(clamp(s?.size, 1, 2000, 40)), hardness: r2(clamp(s?.hardness, 0, 1, 0.7)),
    points: (Array.isArray(s?.points) ? s.points : []).slice(0, 4000).map((n) => Math.round(clamp(n, -MAX, MAX, 0))),
  })).filter((s) => s.points.length >= 2);
  const g = m.gradient;
  return {
    enabled: m.enabled === true, invert: m.invert === true, feather: r2(clamp(m.feather, 0, 300, 0)), base: pick(m.base, { hide: 1, show: 1 }, 'hide'),
    shapes, strokes,
    gradient: g && typeof g === 'object' ? { x0: r2(clamp(g.x0, -MAX, MAX, 0)), y0: r2(clamp(g.y0, -MAX, MAX, 0)), x1: r2(clamp(g.x1, -MAX, MAX, 100)), y1: r2(clamp(g.y1, -MAX, MAX, 100)) } : null,
  };
}

export function sanitizeLayer(l = {}, canvas = { w: 1000, h: 1000 }) {
  const type = pick(l.type, { image: 1, text: 1, fill: 1, gradient: 1 }, 'fill');
  return {
    id: id(l.id, 'lyr'), type, name: str(l.name, 80, { image: 'Image', text: 'Text', fill: 'Colour fill', gradient: 'Gradient' }[type]),
    assetId: type === 'image' ? assetRef(l.assetId) : null,
    x: r2(clamp(l.x, -MAX, MAX, 0)), y: r2(clamp(l.y, -MAX, MAX, 0)), w: r2(clamp(l.w, 1, MAX * 2, canvas.w)), h: r2(clamp(l.h, 1, MAX * 2, canvas.h)),
    rotation: r2(clamp(l.rotation, -360, 360, 0)), flipH: l.flipH === true, flipV: l.flipV === true,
    opacity: r2(clamp(l.opacity, 0, 1, 1)), blend: pick(l.blend, BLENDS, 'source-over'), visible: l.visible !== false, locked: l.locked === true,
    adjust: sanAdjust(l.adjust, LAYER_ADJUST), mask: sanitizeMask(l.mask),
    text: type === 'text' ? str(l.text, 2000, 'Text') : '', font: type === 'text' ? (FONTS.includes(l.font) ? l.font : 'Inter') : 'Inter',
    weight: [300, 400, 500, 600, 700, 800, 900].includes(l.weight) ? l.weight : 700, size: r2(clamp(l.size, 4, 2000, 96)),
    align: pick(l.align, { left: 1, center: 1, right: 1 }, 'center'), color: hex(l.color, type === 'text' ? '#ffffff' : '#000000'),
    shadow: l.shadow === true, color2: hex(l.color2, '#ffffff'), angle: r2(clamp(l.angle, 0, 360, 90)),
  };
}

export function sanitizePhoto(d = {}) {
  const canvas = { w: Math.round(clamp(d.canvas?.w, 16, MAX, 1600)), h: Math.round(clamp(d.canvas?.h, 16, MAX, 1200)) };
  const seen = new Set();
  const layers = (Array.isArray(d.layers) ? d.layers : []).slice(0, 60).map((l) => sanitizeLayer(l, canvas)).filter((l) => (seen.has(l.id) ? false : seen.add(l.id)));
  const c = d.crop ?? {};
  const cw = clamp(c.w, 8, canvas.w, canvas.w);
  const ch = clamp(c.h, 8, canvas.h, canvas.h);
  return {
    canvas, background: d.background ? hex(d.background, '#ffffff') : '', layers,
    adjust: sanAdjust(d.adjust, ADJUST), look: pick(d.look, LOOKS, 'none'),
    crop: {
      x: r2(clamp(c.x, 0, canvas.w - cw, 0)), y: r2(clamp(c.y, 0, canvas.h - ch, 0)), w: r2(cw), h: r2(ch),
      ratio: pick(c.ratio, CROP_RATIOS, 'free'), rotate: [0, 90, 180, 270].includes(c.rotate) ? c.rotate : 0,
      straighten: r2(clamp(c.straighten, -45, 45, 0)), flipH: c.flipH === true, flipV: c.flipV === true,
    },
    brief: str(d.brief, 1000),
  };
}

/** Output size after crop and quarter turns. */
export function outputSize(d) {
  const swap = d.crop.rotate === 90 || d.crop.rotate === 270;
  return { w: Math.round(swap ? d.crop.h : d.crop.w), h: Math.round(swap ? d.crop.w : d.crop.h) };
}

/** Largest crop of a ratio centred in the canvas (ratio "original" uses the canvas ratio). */
export function cropForRatio(d, ratio) {
  const { w: W, h: H } = d.canvas;
  if (ratio === 'free') return { ...d.crop, ratio };
  const [a, b] = ratio === 'original' ? [W, H] : ratio.split(':').map(Number);
  let w = W, h = (W * b) / a;
  if (h > H) { h = H; w = (H * a) / b; }
  return { ...d.crop, x: r2((W - w) / 2), y: r2((H - h) / 2), w: r2(w), h: r2(h), ratio };
}

/** Applies a look: its adjustments over the defaults. */
export const applyLook = (d, look) => ({ ...d, look, adjust: { ...defaultAdjust(), ...LOOKS[look].adjust } });

export const isNeutral = (adjust) => Object.entries(ADJUST).every(([k, [, , def]]) => adjust[k] === def);

/** New document from a photo of the given size (or a blank canvas). */
export function newPhoto({ assetId = null, w = 1600, h = 1200, name = 'Photo', background = '' } = {}) {
  return sanitizePhoto({
    canvas: { w, h }, background: assetId ? '' : background || '#ffffff',
    layers: assetId ? [{ type: 'image', assetId, name, x: 0, y: 0, w, h, locked: false }] : [],
    crop: { x: 0, y: 0, w, h },
  });
}

/** CSS filter string for a layer's adjustments. */
export function layerFilter(a) {
  const f = [];
  if (a.brightness !== 100) f.push(`brightness(${a.brightness}%)`);
  if (a.contrast !== 100) f.push(`contrast(${a.contrast}%)`);
  if (a.saturation !== 100) f.push(`saturate(${a.saturation}%)`);
  if (a.hue) f.push(`hue-rotate(${a.hue}deg)`);
  if (a.grayscale) f.push(`grayscale(${a.grayscale}%)`);
  if (a.sepia) f.push(`sepia(${a.sepia}%)`);
  if (a.invert) f.push(`invert(${a.invert}%)`);
  if (a.blur) f.push(`blur(${a.blur}px)`);
  return f.join(' ') || 'none';
}

/**
 * Global colour and tone on RGBA pixels, in place. Works on any size; `scale` keeps grain and
 * sharpening consistent between a reduced preview and the full-size export.
 */
export function applyAdjust(px, w, h, a, { scale = 1, seed = 7 } = {}) {
  if (isNeutral(a)) return px;
  // Tone curve as a 256-entry lookup table: exposure, contrast, blacks, whites, fade.
  const lut = new Float32Array(256);
  const ev = 2 ** a.exposure;
  const k = a.contrast / 100;
  for (let i = 0; i < 256; i++) {
    let v = (i / 255) * ev;
    v = k >= 0 ? 0.5 + (v - 0.5) * (1 + k * 1.2) : 0.5 + (v - 0.5) * (1 + k * 0.8);
    v += (a.blacks / 100) * 0.15 * (1 - v) ** 3;
    v += (a.whites / 100) * 0.15 * v ** 3;
    v = Math.min(1, Math.max(0, v));
    v = v * (1 - (a.fade / 100) * 0.25) + (a.fade / 100) * 0.12;
    lut[i] = v * 255;
  }
  const temp = a.temperature / 100, tint = a.tint / 100;
  const sat = 1 + a.saturation / 100, vib = a.vibrance / 100;
  const hl = a.highlights / 100, sh = a.shadows / 100;
  const hue = (a.hue * Math.PI) / 180;
  const cosH = Math.cos(hue), sinH = Math.sin(hue);
  // Hue rotation matrix (luminance-preserving).
  const hm = hue ? [
    0.213 + cosH * 0.787 - sinH * 0.213, 0.715 - cosH * 0.715 - sinH * 0.715, 0.072 - cosH * 0.072 + sinH * 0.928,
    0.213 - cosH * 0.213 + sinH * 0.143, 0.715 + cosH * 0.285 + sinH * 0.14, 0.072 - cosH * 0.072 - sinH * 0.283,
    0.213 - cosH * 0.213 - sinH * 0.787, 0.715 - cosH * 0.715 + sinH * 0.715, 0.072 + cosH * 0.928 + sinH * 0.072,
  ] : null;
  const vig = a.vignette / 100, grain = (a.grain / 100) * 40;
  const cx = w / 2, cy = h / 2, maxD = Math.hypot(cx, cy);
  let rnd = seed >>> 0;
  const rand = () => { rnd = (rnd * 1664525 + 1013904223) >>> 0; return rnd / 4294967296 - 0.5; };
  const src = a.sharpen > 0 ? new Uint8ClampedArray(px) : null;
  const amt = a.sharpen / 100 * 1.2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = px[i], g = px[i + 1], b = px[i + 2];
      if (src && x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        // Unsharp mask with a 4-neighbour kernel.
        const n = (o) => src[i + o];
        const up = -w * 4, dn = w * 4;
        r += amt * (4 * r - n(-4) - n(4) - n(up) - n(dn)) / 4;
        g += amt * (4 * g - n(-3) - n(5) - n(up + 1) - n(dn + 1)) / 4;
        b += amt * (4 * b - n(-2) - n(6) - n(up + 2) - n(dn + 2)) / 4;
      }
      r = lut[Math.min(255, Math.max(0, r | 0))]; g = lut[Math.min(255, Math.max(0, g | 0))]; b = lut[Math.min(255, Math.max(0, b | 0))];
      const L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      if (hl || sh) {
        const lift = (sh * 0.35 * (1 - L) ** 2 - hl * 0.35 * L ** 2) * 255;
        r += lift; g += lift; b += lift;
      }
      if (temp || tint) { r += temp * 30; b -= temp * 30; g += tint * -25; r += tint * 8; b += tint * 8; }
      if (hm) { const R = r, G = g, B = b; r = hm[0] * R + hm[1] * G + hm[2] * B; g = hm[3] * R + hm[4] * G + hm[5] * B; b = hm[6] * R + hm[7] * G + hm[8] * B; }
      if (sat !== 1 || vib) {
        const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const s0 = mx > 0 ? (mx - mn) / mx : 0;
        const f = sat * (1 + vib * (1 - s0));
        r = gray + (r - gray) * f; g = gray + (g - gray) * f; b = gray + (b - gray) * f;
      }
      if (vig) { const d = Math.hypot(x - cx, y - cy) / maxD; const m = 1 - vig * Math.max(0, d - 0.35) ** 2 * 2.2; r *= m; g *= m; b *= m; }
      if (grain && (x * scale) % 1 < 1) { const n = rand() * grain; r += n; g += n; b += n; }
      px[i] = r; px[i + 1] = g; px[i + 2] = b;
    }
  }
  return px;
}

/** Prompt for a generated layer or an AI edit of a layer's photo. */
export function photoPrompt({ kind, prompt, brief }) {
  const p = prompt.trim();
  if (kind === 'edit') return `Edit this photo: ${p}. Keep everything else in the photo the same: framing, subject, lighting and colours.`;
  return [p, brief ? `Context: ${brief.slice(0, 300)}` : ''].filter(Boolean).join(' ');
}
