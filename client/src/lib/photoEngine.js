/**
 * Image Studio renderer. Composites a photo-edit document in the browser: each layer is drawn
 * with its transform and canvas filter, confined by its mask, then blended onto the canvas; the
 * result is cropped, turned, straightened, flipped and colour-graded. The same code renders the
 * reduced preview and the full-size export, so what you see is what you export.
 */
import { applyAdjust, layerFilter, outputSize, isNeutral } from '../../../shared/photo.js';

const images = new Map();
/** Loads (and caches) a library image. Resolves to the decoded image element. */
export function loadImage(assetId) {
  if (!images.has(assetId)) {
    images.set(assetId, new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => { images.delete(assetId); reject(new Error('An image in this edit could not be loaded.')); };
      img.src = `/api/assets/${assetId}/file`;
    }));
  }
  return images.get(assetId);
}

/** Loads every image and font the document uses. Returns a Map assetId → image. */
export async function loadAll(doc) {
  const ids = [...new Set(doc.layers.filter((l) => l.type === 'image' && l.assetId).map((l) => l.assetId))];
  const out = new Map();
  await Promise.all(ids.map(async (id) => { try { out.set(id, await loadImage(id)); } catch { /* drawn as missing */ } }));
  const fonts = [...new Set(doc.layers.filter((l) => l.type === 'text').map((l) => `${l.weight} 32px "${l.font}"`))];
  if (document.fonts?.load) await Promise.all(fonts.map((f) => document.fonts.load(f).catch(() => {})));
  return out;
}

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

/** Puts ctx in the layer's local frame: origin at the box's top-left, before rotation. */
function layerTransform(ctx, l) {
  ctx.translate(l.x + l.w / 2, l.y + l.h / 2);
  ctx.rotate((l.rotation * Math.PI) / 180);
  ctx.scale(l.flipH ? -1 : 1, l.flipV ? -1 : 1);
  ctx.translate(-l.w / 2, -l.h / 2);
}

/** Canvas point → layer-local point (inverse of layerTransform). */
export function toLocal(l, px, py) {
  const a = (-l.rotation * Math.PI) / 180;
  const dx = px - (l.x + l.w / 2), dy = py - (l.y + l.h / 2);
  let x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
  if (l.flipH) x = -x;
  if (l.flipV) y = -y;
  return { x: x + l.w / 2, y: y + l.h / 2 };
}
export const hitLayer = (l, px, py) => { const p = toLocal(l, px, py); return p.x >= 0 && p.y >= 0 && p.x <= l.w && p.y <= l.h; };

/** Lines of a text layer, wrapped to its box width. */
function textLines(ctx, l) {
  const out = [];
  for (const para of l.text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (line.trim() && ctx.measureText(next).width > l.w) { out.push(line.trimEnd()); line = word.trimStart(); } else line = next;
    }
    out.push(line);
  }
  return out;
}

function drawContent(ctx, l, imgs) {
  if (l.type === 'image') {
    const img = imgs.get(l.assetId);
    if (img) ctx.drawImage(img, 0, 0, l.w, l.h);
    else { ctx.fillStyle = 'rgba(128,128,128,.35)'; ctx.fillRect(0, 0, l.w, l.h); }
  } else if (l.type === 'fill') {
    ctx.fillStyle = l.color; ctx.fillRect(0, 0, l.w, l.h);
  } else if (l.type === 'gradient') {
    const a = ((l.angle - 90) * Math.PI) / 180;
    const r = (Math.abs(l.w * Math.cos(a)) + Math.abs(l.h * Math.sin(a))) / 2;
    const cx = l.w / 2, cy = l.h / 2;
    const g = ctx.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    g.addColorStop(0, l.color); g.addColorStop(1, l.color2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, l.w, l.h);
  } else if (l.type === 'text') {
    ctx.font = `${l.weight} ${l.size}px "${l.font}", system-ui, sans-serif`;
    ctx.fillStyle = l.color;
    ctx.textBaseline = 'top';
    ctx.textAlign = l.align;
    if (l.shadow) { ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = l.size * 0.15; ctx.shadowOffsetY = l.size * 0.05; }
    const x = l.align === 'left' ? 0 : l.align === 'right' ? l.w : l.w / 2;
    textLines(ctx, l).forEach((line, i) => ctx.fillText(line, x, i * l.size * 1.2));
  }
}

/** The layer's mask as alpha on a canvas-sized surface (in canvas coordinates). */
function drawMask(l, W, H, k) {
  const m = l.mask;
  const c = canvasOf(W * k, H * k);
  const ctx = c.getContext('2d');
  ctx.scale(k, k);
  layerTransform(ctx, l);
  ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
  if (m.base === 'show') ctx.fillRect(0, 0, l.w, l.h);
  const paint = (mode, fn, blur = 0) => {
    ctx.save();
    ctx.globalCompositeOperation = mode === 'erase' ? 'destination-out' : 'source-over';
    if (blur > 0) ctx.filter = `blur(${blur * k}px)`;
    fn(); ctx.restore();
  };
  for (const s of m.shapes) {
    paint(s.mode, () => {
      ctx.beginPath();
      if (s.type === 'ellipse') ctx.ellipse(s.x + s.w / 2, s.y + s.h / 2, Math.abs(s.w / 2), Math.abs(s.h / 2), 0, 0, Math.PI * 2);
      else ctx.rect(s.x, s.y, s.w, s.h);
      ctx.fill();
    });
  }
  for (const s of m.strokes) {
    paint(s.mode, () => {
      ctx.lineWidth = s.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(s.points[0], s.points[1]);
      if (s.points.length === 2) ctx.lineTo(s.points[0] + 0.01, s.points[1]);
      for (let i = 2; i < s.points.length; i += 2) ctx.lineTo(s.points[i], s.points[i + 1]);
      ctx.stroke();
    }, (s.size * (1 - s.hardness)) / 3);
  }
  if (m.gradient) {
    // Fades the mask from fully kept at the start point to gone at the end point.
    const g = ctx.createLinearGradient(m.gradient.x0, m.gradient.y0, m.gradient.x1, m.gradient.y1);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    const hasPaint = m.base === 'show' || m.shapes.some((s) => s.mode === 'add') || m.strokes.some((s) => s.mode === 'add');
    ctx.save();
    ctx.globalCompositeOperation = hasPaint ? 'destination-in' : 'source-over';
    ctx.fillStyle = g; ctx.fillRect(-l.w, -l.h, l.w * 3, l.h * 3);
    ctx.restore();
  }
  if (!m.invert && !m.feather) return c;
  const out = canvasOf(W * k, H * k);
  const o = out.getContext('2d');
  if (m.feather) o.filter = `blur(${m.feather * k}px)`;
  if (m.invert) {
    o.fillRect(0, 0, out.width, out.height);
    o.globalCompositeOperation = 'destination-out';
  }
  o.drawImage(c, 0, 0);
  return out;
}

/** Composites all visible layers onto a canvas of the document's canvas size × k. */
export function composite(doc, imgs, k = 1, { skip } = {}) {
  const { w: W, h: H } = doc.canvas;
  const out = canvasOf(W * k, H * k);
  const ctx = out.getContext('2d');
  if (doc.background) { ctx.fillStyle = doc.background; ctx.fillRect(0, 0, out.width, out.height); }
  for (const l of doc.layers) {
    if (!l.visible || l.opacity <= 0 || l.id === skip) continue;
    const layer = canvasOf(W * k, H * k);
    const lc = layer.getContext('2d');
    lc.scale(k, k);
    lc.save();
    layerTransform(lc, l);
    const f = layerFilter(l.adjust);
    if (f !== 'none') lc.filter = l.adjust.blur ? f.replace(/blur\(([\d.]+)px\)/, (_, n) => `blur(${n * k}px)`) : f;
    drawContent(lc, l, imgs);
    lc.restore();
    if (l.mask.enabled) {
      lc.setTransform(1, 0, 0, 1, 0, 0);
      lc.globalCompositeOperation = 'destination-in';
      lc.drawImage(drawMask(l, W, H, k), 0, 0);
    }
    ctx.globalAlpha = l.opacity;
    ctx.globalCompositeOperation = l.blend;
    ctx.drawImage(layer, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  return out;
}

/** Scale needed so a w×h frame rotated by deg still covers the frame with no empty corners. */
export function straightenScale(w, h, deg) {
  const a = Math.abs((deg * Math.PI) / 180);
  return Math.max((w * Math.cos(a) + h * Math.sin(a)) / w, (w * Math.sin(a) + h * Math.cos(a)) / h);
}

/**
 * The finished image: composite → crop, quarter turn, straighten, flips → colour and tone.
 * `k` scales everything (preview below 1, export at 1 or a chosen size).
 */
export function renderOutput(doc, imgs, k = 1) {
  const comp = composite(doc, imgs, k);
  const { crop } = doc;
  const size = outputSize(doc);
  const out = canvasOf(size.w * k, size.h * k);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((crop.rotate * Math.PI) / 180);
  ctx.scale(crop.flipH ? -1 : 1, crop.flipV ? -1 : 1);
  if (crop.straighten) {
    ctx.rotate((crop.straighten * Math.PI) / 180);
    const s = straightenScale(crop.w, crop.h, crop.straighten);
    ctx.scale(s, s);
  }
  ctx.drawImage(comp, -(crop.x + crop.w / 2) * k, -(crop.y + crop.h / 2) * k);
  if (!isNeutral(doc.adjust)) {
    const id = ctx.getImageData(0, 0, out.width, out.height);
    applyAdjust(id.data, out.width, out.height, doc.adjust, { scale: k });
    ctx.putImageData(id, 0, 0);
  }
  return out;
}

/** The whole canvas with colour applied but not cropped, for editing on the stage. */
export function renderStage(doc, imgs, k = 1) {
  const comp = composite(doc, imgs, k);
  if (isNeutral(doc.adjust)) return comp;
  const ctx = comp.getContext('2d');
  const id = ctx.getImageData(0, 0, comp.width, comp.height);
  applyAdjust(id.data, comp.width, comp.height, doc.adjust, { scale: k });
  ctx.putImageData(id, 0, 0);
  return comp;
}

/** Largest scale for an export whose long edge is at most maxEdge (and the browser's limit). */
export function exportScale(doc, maxEdge) {
  const s = outputSize(doc);
  return Math.min(1, Math.min(maxEdge, 8192) / Math.max(s.w, s.h));
}

/** Full-size render encoded as PNG, JPEG or WebP. */
export async function exportImage(doc, { format = 'png', quality = 0.92, maxEdge = 8192 } = {}) {
  const imgs = await loadAll(doc);
  const missing = doc.layers.filter((l) => l.type === 'image' && l.visible && !imgs.has(l.assetId));
  if (missing.length) throw new Error(`"${missing[0].name}" could not be loaded, so the export would be incomplete.`);
  const k = exportScale(doc, maxEdge);
  const c = renderOutput(doc, imgs, k);
  const mime = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }[format];
  let src = c;
  if (format === 'jpeg') {
    // JPEG has no transparency: flatten onto white.
    src = canvasOf(c.width, c.height);
    const x = src.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(c, 0, 0);
  }
  const blob = await new Promise((res) => src.toBlob(res, mime, quality));
  if (!blob || blob.type !== mime) throw new Error(`This browser cannot encode ${format.toUpperCase()}. Try PNG.`);
  return { blob, width: c.width, height: c.height };
}
