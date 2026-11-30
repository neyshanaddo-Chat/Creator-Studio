import { renderDesignSvg, wrapText, fontsUsed, googleFontsUrl } from '../../../shared/design.js';

/** Browser rendering helpers for designs: text measurement, font embedding, rasterising. */

const fontString = (l) => `${l.italic ? 'italic ' : ''}${l.fontWeight} ${l.fontSize}px '${l.fontFamily}'`;
let measureCtx;
export function measureFor(l) {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  const font = fontString(l);
  const ls = l.letterSpacing ?? 0;
  return (s) => { measureCtx.font = font; return measureCtx.measureText(s).width + Math.max(0, s.length - 1) * ls; };
}

/** Adds wrapped lines to every text layer so the server renders text exactly as the editor shows it. */
export const withLines = (doc) => ({ ...doc, layers: doc.layers.map((l) => (l.type === 'text' ? { ...l, lines: wrapText(l, measureFor(l)) } : l)) });

const linkCache = new Set();
/** Loads Google Fonts for the editor. */
export function ensureFonts(families) {
  const url = googleFontsUrl(families.filter((f) => f !== 'Inter'));
  if (!url || linkCache.has(url)) return;
  linkCache.add(url);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = url;
  document.head.appendChild(link);
}

/** Waits for the fonts a document uses so measuring and rasterising use real glyph widths. */
export async function fontsReady(doc) {
  ensureFonts(fontsUsed(doc));
  const loads = doc.layers.filter((l) => l.type === 'text').map((l) => document.fonts.load(fontString(l), l.text || 'A').catch(() => []));
  await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, 4000))]);
}

const toDataUrl = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });

const fontCssCache = new Map();
/** Google Fonts CSS with every font file inlined, so fonts survive SVG-to-canvas rendering. */
async function embeddedFontCss(families) {
  const url = googleFontsUrl(families);
  if (!url) return '';
  if (fontCssCache.has(url)) return fontCssCache.get(url);
  try {
    let css = await (await fetch(url)).text();
    const urls = [...new Set([...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map((m) => m[1]))];
    for (const u of urls) {
      const data = await toDataUrl(await (await fetch(u)).blob());
      css = css.split(u).join(data);
    }
    fontCssCache.set(url, css);
    return css;
  } catch {
    return ''; // Offline: fall back to system fonts rather than failing the export.
  }
}

async function imageHrefs(doc) {
  const out = {};
  for (const l of doc.layers) {
    if (l.type !== 'image' || !l.assetId || out[l.assetId]) continue;
    try { out[l.assetId] = await toDataUrl(await (await fetch(`/api/assets/${l.assetId}/file`)).blob()); } catch { /* missing image renders as placeholder */ }
  }
  return out;
}

/** Renders a document to a raster blob. scale 1 = design pixels. */
export async function rasterise(doc, { mime = 'image/png', scale = 1, quality = 0.92 } = {}) {
  await fontsReady(doc);
  const [fontCss, hrefs] = await Promise.all([embeddedFontCss(fontsUsed(doc)), imageHrefs(doc)]);
  const svg = renderDesignSvg(doc, { imageHref: (id) => hrefs[id] ?? null, measureLayer: measureFor, fontCss });
  const img = new Image();
  img.decoding = 'async';
  const src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('The design could not be rendered.')); img.src = src; });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(doc.width * scale));
    canvas.height = Math.max(1, Math.round(doc.height * scale));
    const ctx = canvas.getContext('2d');
    if (mime === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Rendering failed'))), mime, quality));
  } finally { URL.revokeObjectURL(src); }
}

export async function previewDataUrl(doc, maxSide = 480) {
  const scale = Math.min(1, maxSide / Math.max(doc.width, doc.height));
  return toDataUrl(await rasterise(doc, { mime: 'image/jpeg', scale, quality: 0.85 }));
}
