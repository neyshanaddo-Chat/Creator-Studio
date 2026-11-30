/**
 * Animated GIF encoder (GIF89a): one global 256-colour palette built by median cut from
 * samples of the frames, Floyd–Steinberg dithering, LZW compression and an endless loop.
 * Written for this project to avoid a third-party dependency.
 */

/** Median-cut palette from RGBA sample data (Uint8ClampedArray chunks). */
export function buildPalette(samples, size = 256) {
  const px = [];
  for (const d of samples) for (let i = 0; i < d.length; i += 4) px.push((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
  if (!px.length) px.push(0);
  let boxes = [px];
  const range = (b) => {
    let r0 = 255, r1 = 0, g0 = 255, g1 = 0, b0 = 255, b1 = 0;
    for (const c of b) { const r = c >> 16, g = (c >> 8) & 255, bl = c & 255; if (r < r0) r0 = r; if (r > r1) r1 = r; if (g < g0) g0 = g; if (g > g1) g1 = g; if (bl < b0) b0 = bl; if (bl > b1) b1 = bl; }
    return [r1 - r0, g1 - g0, b1 - b0];
  };
  while (boxes.length < size) {
    let best = -1, bestSpan = 0, axis = 0;
    boxes.forEach((b, i) => { if (b.length < 2) return; const r = range(b); const span = Math.max(...r) * Math.sqrt(b.length); if (span > bestSpan) { bestSpan = span; best = i; axis = r.indexOf(Math.max(...r)); } });
    if (best < 0) break;
    const b = boxes[best];
    const shift = [16, 8, 0][axis];
    b.sort((x, y) => ((x >> shift) & 255) - ((y >> shift) & 255));
    const mid = b.length >> 1;
    boxes.splice(best, 1, b.slice(0, mid), b.slice(mid));
  }
  const pal = new Uint8Array(size * 3);
  boxes.forEach((b, i) => {
    let r = 0, g = 0, bl = 0;
    for (const c of b) { r += c >> 16; g += (c >> 8) & 255; bl += c & 255; }
    pal[i * 3] = Math.round(r / b.length); pal[i * 3 + 1] = Math.round(g / b.length); pal[i * 3 + 2] = Math.round(bl / b.length);
  });
  return pal;
}

function nearestFn(pal) {
  const n = pal.length / 3;
  const cache = new Int16Array(32768).fill(-1);
  return (r, g, b) => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const hit = cache[key];
    if (hit >= 0) return hit;
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const dr = pal[i * 3] - r, dg = pal[i * 3 + 1] - g, db = pal[i * 3 + 2] - b;
      const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
      if (d < bd) { bd = d; best = i; }
    }
    cache[key] = best;
    return best;
  };
}

/** Maps RGBA pixels to palette indices with Floyd–Steinberg error diffusion. */
export function quantize(rgba, w, h, pal, nearest = nearestFn(pal), dither = true) {
  const out = new Uint8Array(w * h);
  const err = dither ? new Float32Array(w * h * 3) : null;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      if (err) { r = Math.min(255, Math.max(0, r + err[i * 3])); g = Math.min(255, Math.max(0, g + err[i * 3 + 1])); b = Math.min(255, Math.max(0, b + err[i * 3 + 2])); }
      const k = nearest(r | 0, g | 0, b | 0);
      out[i] = k;
      if (!err) continue;
      const er = r - pal[k * 3], eg = g - pal[k * 3 + 1], eb = b - pal[k * 3 + 2];
      const spread = (j, f) => { err[j * 3] += er * f; err[j * 3 + 1] += eg * f; err[j * 3 + 2] += eb * f; };
      if (x + 1 < w) spread(i + 1, 7 / 16);
      if (y + 1 < h) { if (x > 0) spread(i + w - 1, 3 / 16); spread(i + w, 5 / 16); if (x + 1 < w) spread(i + w + 1, 1 / 16); }
    }
  }
  return out;
}

/** GIF LZW compression of palette indices, as data sub-blocks. */
function lzw(indices, minCode = 8) {
  const clear = 1 << minCode, eoi = clear + 1;
  const bytes = [];
  let cur = 0, bits = 0, size = minCode + 1;
  const emit = (code) => { cur |= code << bits; bits += size; while (bits >= 8) { bytes.push(cur & 255); cur >>= 8; bits -= 8; } };
  let dict = new Map();
  let next = eoi + 1;
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = prefix * 256 + k;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    else { emit(clear); dict = new Map(); next = eoi + 1; size = minCode + 1; }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) bytes.push(cur & 255);
  const out = [minCode];
  for (let i = 0; i < bytes.length; i += 255) { const n = Math.min(255, bytes.length - i); out.push(n, ...bytes.slice(i, i + n)); }
  out.push(0);
  return Uint8Array.from(out);
}

export class GifEncoder {
  constructor({ width, height, palette }) {
    this.w = width; this.h = height; this.pal = palette; this.nearest = nearestFn(palette);
    this.parts = [];
    const head = [...new TextEncoder().encode('GIF89a'), width & 255, width >> 8, height & 255, height >> 8, 0xf7, 0, 0];
    this.parts.push(Uint8Array.from(head), palette.length === 768 ? palette : Uint8Array.from([...palette, ...new Array(768 - palette.length).fill(0)]));
    this.parts.push(Uint8Array.from([0x21, 0xff, 11, ...new TextEncoder().encode('NETSCAPE2.0'), 3, 1, 0, 0, 0]));
  }

  /** rgba: ImageData.data; delay in hundredths of a second. */
  addFrame(rgba, delay) {
    const idx = quantize(rgba, this.w, this.h, this.pal, this.nearest);
    const d = Math.max(2, Math.round(delay));
    this.parts.push(Uint8Array.from([0x21, 0xf9, 4, 0x04, d & 255, d >> 8, 0, 0]));
    this.parts.push(Uint8Array.from([0x2c, 0, 0, 0, 0, this.w & 255, this.w >> 8, this.h & 255, this.h >> 8, 0]));
    this.parts.push(lzw(idx));
  }

  finish() { this.parts.push(Uint8Array.from([0x3b])); return new Blob(this.parts, { type: 'image/gif' }); }
}
