/**
 * Graphic Design document model and renderer, shared by the server (validation, SVG export)
 * and the browser editor (live canvas). One renderer means the editor shows exactly what
 * gets exported.
 *
 * A design document:
 *   { width, height, background, backgroundRole, brandId, layers: [layer, ...] }  (layers bottom to top)
 * A layer:
 *   common  id, type (rect | ellipse | line | text | image), name, x, y, w, h, rotation, opacity, hidden, locked
 *   shapes  fill, fillRole, stroke, strokeRole, strokeWidth, radius
 *   text    text, fontFamily, fontRole (heading | body), fontSize, fontWeight, italic, align,
 *           lineHeight, letterSpacing, uppercase, color, colorRole, lines (wrapped lines measured by the editor)
 *   image   assetId, fit (cover | contain), mask (none | rounded | circle), radius
 * A *Role field binds a colour to a brand role (primary, secondary, accent, neutral), so applying
 * another brand recolours the design.
 */

export const LAYER_TYPES = ['rect', 'ellipse', 'line', 'text', 'image'];
export const COLOR_ROLES = ['primary', 'secondary', 'accent', 'neutral'];
export const FONT_ROLES = ['heading', 'body'];
export const MAX_LAYERS = 400;
export const MAX_SIDE = 8000;
export const DEFAULT_COLORS = { primary: '#111111', secondary: '#555555', accent: '#ff6a13', neutral: '#f4f1ea' };

export const CANVAS_PRESETS = [
  { id: 'square', name: 'Social post', width: 1080, height: 1080 },
  { id: 'portrait', name: 'Social portrait', width: 1080, height: 1350 },
  { id: 'story', name: 'Story', width: 1080, height: 1920 },
  { id: 'landscape', name: 'Presentation 16:9', width: 1920, height: 1080 },
  { id: 'banner', name: 'Web banner', width: 1500, height: 500 },
  { id: 'poster', name: 'Poster A4 (150 dpi)', width: 1240, height: 1754 },
  { id: 'card', name: 'Business card', width: 1050, height: 600 },
  { id: 'thumbnail', name: 'Video thumbnail', width: 1280, height: 720 },
];

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v, d, min = -1e6, max = 1e6) => (Number.isFinite(+v) ? Math.min(max, Math.max(min, +v)) : d);
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const hex = (v, d) => (HEX.test(v ?? '') ? v.toLowerCase() : d);
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const FONT_NAME = /^[\w \-]{1,60}$/;

let seq = 0;
export const layerId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Defaults for a new layer of the given type, placed in the middle of the canvas. */
export function newLayer(type, doc, extra = {}) {
  const W = doc.width, H = doc.height;
  const base = { id: layerId(), type, name: { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', text: 'Text', image: 'Image' }[type], rotation: 0, opacity: 1, hidden: false, locked: false };
  const w = Math.round(W * 0.4), h = Math.round(H * 0.25);
  const centre = (lw, lh) => ({ x: Math.round((W - lw) / 2), y: Math.round((H - lh) / 2), w: lw, h: lh });
  if (type === 'text') return { ...base, ...centre(Math.round(W * 0.7), Math.round(H * 0.12)), text: 'Your headline', fontFamily: 'Inter', fontRole: 'heading', fontSize: Math.round(Math.min(W, H) / 12), fontWeight: 700, italic: false, align: 'center', lineHeight: 1.15, letterSpacing: 0, uppercase: false, color: '#111111', colorRole: 'primary', ...extra };
  if (type === 'line') return { ...base, ...centre(w, 0), stroke: '#111111', strokeRole: 'primary', strokeWidth: Math.max(2, Math.round(Math.min(W, H) / 200)), ...extra };
  if (type === 'image') return { ...base, ...centre(w, w), fit: 'cover', mask: 'none', radius: 0, ...extra };
  return { ...base, ...centre(w, h), fill: '#ff6a13', fillRole: 'accent', stroke: '#111111', strokeRole: null, strokeWidth: 0, radius: 0, ...extra };
}

export function blankDesign({ width = 1080, height = 1080, background = '#ffffff' } = {}) {
  return { width, height, background, backgroundRole: 'neutral', brandId: null, layers: [] };
}

/** Normalises untrusted input into a valid document. Unknown fields are dropped. */
export function sanitizeDesign(input) {
  const d = input && typeof input === 'object' ? input : {};
  const out = {
    width: Math.round(num(d.width, 1080, 16, MAX_SIDE)),
    height: Math.round(num(d.height, 1080, 16, MAX_SIDE)),
    background: hex(d.background, '#ffffff'),
    backgroundRole: oneOf(d.backgroundRole, COLOR_ROLES, null),
    brandId: typeof d.brandId === 'string' && /^[\w-]{1,64}$/.test(d.brandId) ? d.brandId : null,
    layers: [],
  };
  const seen = new Set();
  for (const l of Array.isArray(d.layers) ? d.layers.slice(0, MAX_LAYERS) : []) {
    if (!l || !LAYER_TYPES.includes(l.type)) continue;
    let id = typeof l.id === 'string' && /^[\w-]{1,40}$/.test(l.id) ? l.id : layerId();
    if (seen.has(id)) id = layerId();
    seen.add(id);
    const L = {
      id, type: l.type, name: str(l.name, 80) || l.type,
      x: num(l.x, 0), y: num(l.y, 0), w: num(l.w, 100, 0, 1e5), h: num(l.h, 100, 0, 1e5),
      rotation: num(l.rotation, 0, -360, 360), opacity: num(l.opacity, 1, 0, 1), hidden: !!l.hidden, locked: !!l.locked,
    };
    if (l.type === 'rect' || l.type === 'ellipse' || l.type === 'line') {
      Object.assign(L, {
        fill: l.type === 'line' ? null : (l.fill === null ? null : hex(l.fill, '#cccccc')), fillRole: l.type === 'line' ? null : oneOf(l.fillRole, COLOR_ROLES, null),
        stroke: hex(l.stroke, '#111111'), strokeRole: oneOf(l.strokeRole, COLOR_ROLES, null),
        strokeWidth: num(l.strokeWidth, l.type === 'line' ? 4 : 0, 0, 500), radius: l.type === 'rect' ? num(l.radius, 0, 0, 5000) : 0,
      });
    } else if (l.type === 'text') {
      Object.assign(L, {
        text: str(l.text, 5000), fontFamily: FONT_NAME.test(l.fontFamily ?? '') ? l.fontFamily : 'Inter', fontRole: oneOf(l.fontRole, FONT_ROLES, null),
        fontSize: num(l.fontSize, 48, 4, 2000), fontWeight: oneOf(+l.fontWeight, [300, 400, 500, 600, 700, 800, 900], 400), italic: !!l.italic,
        align: oneOf(l.align, ['left', 'center', 'right'], 'left'), lineHeight: num(l.lineHeight, 1.2, 0.6, 4), letterSpacing: num(l.letterSpacing, 0, -50, 200),
        uppercase: !!l.uppercase, color: hex(l.color, '#111111'), colorRole: oneOf(l.colorRole, COLOR_ROLES, null),
        lines: Array.isArray(l.lines) ? l.lines.slice(0, 400).map((s) => str(s, 2000)) : null,
      });
    } else if (l.type === 'image') {
      Object.assign(L, {
        assetId: typeof l.assetId === 'string' && /^[\w-]{1,64}$/.test(l.assetId) ? l.assetId : null,
        fit: oneOf(l.fit, ['cover', 'contain'], 'cover'), mask: oneOf(l.mask, ['none', 'rounded', 'circle'], 'none'), radius: num(l.radius, 0, 0, 5000),
      });
    }
    out.layers.push(L);
  }
  return out;
}

/** Image asset ids a document references. */
export const imageAssetIds = (doc) => [...new Set(doc.layers.filter((l) => l.type === 'image' && l.assetId).map((l) => l.assetId))];

/** Font families a document uses (for loading or embedding). */
export const fontsUsed = (doc) => [...new Set(doc.layers.filter((l) => l.type === 'text').map((l) => l.fontFamily))];

/**
 * Re-resolves every role-bound colour and font against a brand. Layers without a role keep
 * their own values. brand: { id, colors: {primary,...}, typography: { headingGoogle, bodyGoogle } }
 */
export function applyBrand(doc, brand) {
  const c = brand?.colors ?? {};
  const t = brand?.typography ?? {};
  const col = (role, cur) => (role && HEX.test(c[role] ?? '') ? c[role].toLowerCase() : cur);
  const font = (role, cur) => (role === 'heading' && t.headingGoogle ? t.headingGoogle : role === 'body' && t.bodyGoogle ? t.bodyGoogle : cur);
  return {
    ...doc,
    brandId: brand?.id ?? doc.brandId,
    background: col(doc.backgroundRole, doc.background),
    layers: doc.layers.map((l) => {
      const n = { ...l };
      if ('fill' in n && n.fill !== null) n.fill = col(n.fillRole, n.fill);
      if ('stroke' in n) n.stroke = col(n.strokeRole, n.stroke);
      if (n.type === 'text') { n.color = col(n.colorRole, n.color); n.fontFamily = font(n.fontRole, n.fontFamily); n.lines = null; }
      return n;
    }),
  };
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
// Text nodes also escape '=' and ':' so user copy can never resemble an attribute or URL scheme
// to the upload validator (for example "on...=" or "javascript:").
const escText = (s) => esc(s).replace(/=/g, '&#61;').replace(/:/g, '&#58;');
const fontStack = (f) => `'${String(f).replace(/'/g, '')}', Inter, Helvetica, Arial, sans-serif`;
const r2 = (n) => Math.round(n * 100) / 100;

/** Splits text into lines that fit `width`, using `measure(text) => px` (or an estimate). */
export function wrapText(layer, measure) {
  const m = measure ?? ((s) => s.length * layer.fontSize * 0.55 + Math.max(0, s.length - 1) * (layer.letterSpacing ?? 0));
  const text = layer.uppercase ? layer.text.toUpperCase() : layer.text;
  const out = [];
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/).filter((w) => w.length);
    let cur = '';
    for (const w of words) {
      const next = cur + w;
      if (cur.trim() && m(next.trimEnd()) > layer.w) { out.push(cur.trimEnd()); cur = /^\s+$/.test(w) ? '' : w; } else cur = next;
    }
    out.push(cur.trimEnd());
  }
  return out;
}

function paint(colour) { return colour ? colour : 'none'; }

/** SVG markup for one layer. ctx: { imageHref(assetId) => url|null, measureLayer?(layer) => (text) => px } */
export function layerSvg(l, ctx = {}) {
  if (l.hidden) return '';
  const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
  const tf = l.rotation ? ` transform="rotate(${r2(l.rotation)} ${r2(cx)} ${r2(cy)})"` : '';
  const op = l.opacity < 1 ? ` opacity="${r2(l.opacity)}"` : '';
  const strokeAttrs = (l.strokeWidth > 0) ? ` stroke="${paint(l.stroke)}" stroke-width="${r2(l.strokeWidth)}"` : '';
  const g = (inner) => `<g data-layer="${esc(l.id)}"${tf}${op}>${inner}</g>`;
  switch (l.type) {
    case 'rect':
      return g(`<rect x="${r2(l.x)}" y="${r2(l.y)}" width="${r2(l.w)}" height="${r2(l.h)}"${l.radius ? ` rx="${r2(Math.min(l.radius, l.w / 2, l.h / 2))}"` : ''} fill="${paint(l.fill)}"${strokeAttrs}/>`);
    case 'ellipse':
      return g(`<ellipse cx="${r2(cx)}" cy="${r2(cy)}" rx="${r2(l.w / 2)}" ry="${r2(l.h / 2)}" fill="${paint(l.fill)}"${strokeAttrs}/>`);
    case 'line':
      return g(`<line x1="${r2(l.x)}" y1="${r2(l.y)}" x2="${r2(l.x + l.w)}" y2="${r2(l.y + l.h)}" stroke="${paint(l.stroke)}" stroke-width="${r2(Math.max(l.strokeWidth, 1))}" stroke-linecap="round"/>`);
    case 'text': {
      const lines = ctx.measureLayer ? wrapText(l, ctx.measureLayer(l)) : (l.lines ?? wrapText(l));
      const lh = l.fontSize * l.lineHeight;
      const ax = l.align === 'center' ? l.x + l.w / 2 : l.align === 'right' ? l.x + l.w : l.x;
      const anchor = { left: 'start', center: 'middle', right: 'end' }[l.align];
      // First baseline sits roughly at the cap height inside the line box.
      const y0 = l.y + (lh - l.fontSize) / 2 + l.fontSize * 0.8;
      const tspans = lines.map((s, i) => `<tspan x="${r2(ax)}" y="${r2(y0 + i * lh)}">${escText(s) || ' '}</tspan>`).join('');
      return g(`<text font-family="${esc(fontStack(l.fontFamily))}" font-size="${r2(l.fontSize)}" font-weight="${l.fontWeight}"${l.italic ? ' font-style="italic"' : ''}${l.letterSpacing ? ` letter-spacing="${r2(l.letterSpacing)}"` : ''} text-anchor="${anchor}" fill="${paint(l.color)}" xml:space="preserve">${tspans}</text>`);
    }
    case 'image': {
      const href = l.assetId ? ctx.imageHref?.(l.assetId) : null;
      const clipId = `clip-${esc(l.id)}`;
      const shape = l.mask === 'circle'
        ? `<ellipse cx="${r2(cx)}" cy="${r2(cy)}" rx="${r2(l.w / 2)}" ry="${r2(l.h / 2)}"/>`
        : `<rect x="${r2(l.x)}" y="${r2(l.y)}" width="${r2(l.w)}" height="${r2(l.h)}"${l.mask === 'rounded' ? ` rx="${r2(Math.min(l.radius || Math.min(l.w, l.h) * 0.08, l.w / 2, l.h / 2))}"` : ''}/>`;
      const body = href
        ? `<image href="${esc(href)}" x="${r2(l.x)}" y="${r2(l.y)}" width="${r2(l.w)}" height="${r2(l.h)}" preserveAspectRatio="${l.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'}" clip-path="url(#${clipId})"/>`
        : `<rect x="${r2(l.x)}" y="${r2(l.y)}" width="${r2(l.w)}" height="${r2(l.h)}" fill="#d9dbe0" clip-path="url(#${clipId})"/>`;
      return g(`<defs><clipPath id="${clipId}">${shape}</clipPath></defs>${body}`);
    }
    default: return '';
  }
}

/** The complete standalone SVG for a document. opts: { imageHref, measureLayer, fontCss } */
export function renderDesignSvg(doc, opts = {}) {
  const style = opts.fontCss ? `<style>${opts.fontCss.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${doc.width}" height="${doc.height}" viewBox="0 0 ${doc.width} ${doc.height}">`
    + style + `<rect width="${doc.width}" height="${doc.height}" fill="${paint(doc.background)}"/>`
    + doc.layers.map((l) => layerSvg(l, opts)).join('') + '</svg>';
}

/** Google Fonts CSS URL for the given families (weights the editor offers). */
export const googleFontsUrl = (families) => families.length
  ? `https://fonts.googleapis.com/css2?${families.filter((f) => FONT_NAME.test(f)).map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:ital,wght@0,400;0,700;1,400`).join('&')}&display=swap`
  : null;

/** Starter layouts. Colours are role-bound so they adopt the applied brand. */
export function starterLayouts(doc) {
  const W = doc.width, H = doc.height, s = Math.min(W, H);
  const T = (o) => newLayer('text', doc, o);
  return [
    { id: 'blank', name: 'Blank', layers: [] },
    { id: 'announcement', name: 'Announcement', background: 'primary', layers: [
      newLayer('rect', doc, { name: 'Accent bar', x: Math.round(W * 0.08), y: Math.round(H * 0.1), w: Math.round(s * 0.12), h: Math.round(s * 0.02), fill: '#ff6a13', fillRole: 'accent' }),
      T({ name: 'Headline', x: Math.round(W * 0.08), y: Math.round(H * 0.16), w: Math.round(W * 0.84), h: Math.round(H * 0.4), text: 'Big news is coming', fontSize: Math.round(s * 0.12), fontWeight: 800, align: 'left', lineHeight: 1.02, color: '#f4f1ea', colorRole: 'neutral', fontRole: 'heading' }),
      T({ name: 'Body', x: Math.round(W * 0.08), y: Math.round(H * 0.62), w: Math.round(W * 0.7), h: Math.round(H * 0.14), text: 'Add the details here. Keep it short and specific.', fontSize: Math.round(s * 0.035), fontWeight: 400, align: 'left', lineHeight: 1.35, color: '#f4f1ea', colorRole: 'neutral', fontRole: 'body' }),
      T({ name: 'Call to action', x: Math.round(W * 0.08), y: Math.round(H * 0.84), w: Math.round(W * 0.6), h: Math.round(s * 0.06), text: 'yourbrand.com', fontSize: Math.round(s * 0.032), fontWeight: 700, align: 'left', uppercase: true, letterSpacing: 2, color: '#ff6a13', colorRole: 'accent', fontRole: 'body' }),
    ] },
    { id: 'quote', name: 'Quote card', background: 'neutral', layers: [
      newLayer('ellipse', doc, { name: 'Circle', x: Math.round(W * 0.62), y: Math.round(-s * 0.18), w: Math.round(s * 0.6), h: Math.round(s * 0.6), fill: '#ff6a13', fillRole: 'accent', opacity: 0.9 }),
      T({ name: 'Quote', x: Math.round(W * 0.1), y: Math.round(H * 0.3), w: Math.round(W * 0.8), h: Math.round(H * 0.36), text: '"Design is how it works."', fontSize: Math.round(s * 0.075), fontWeight: 700, align: 'left', lineHeight: 1.15, color: '#111111', colorRole: 'primary', fontRole: 'heading' }),
      newLayer('line', doc, { name: 'Rule', x: Math.round(W * 0.1), y: Math.round(H * 0.72), w: Math.round(s * 0.15), h: 0, stroke: '#111111', strokeRole: 'primary', strokeWidth: Math.max(3, Math.round(s * 0.005)) }),
      T({ name: 'Attribution', x: Math.round(W * 0.1), y: Math.round(H * 0.76), w: Math.round(W * 0.8), h: Math.round(s * 0.06), text: 'Name Surname', fontSize: Math.round(s * 0.032), fontWeight: 400, align: 'left', color: '#555555', colorRole: 'secondary', fontRole: 'body' }),
    ] },
  ];
}
