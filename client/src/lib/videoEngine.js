import { ASPECTS, frameLayers, textState, audioGain, videoDuration, timeline } from '../../../shared/video.js';
import { Mp4Muxer } from './media/mp4.js';
import { WebmMuxer } from './media/webm.js';
import { GifEncoder, buildPalette } from './media/gif.js';

/**
 * Video Studio engine: draws any moment of a video to a canvas, previews it in real time with
 * Web Audio, and exports MP4 (H.264), WebM (VP9) and GIF frame by frame with WebCodecs and the
 * project's own muxers. Preview and export share drawFrame and scheduleAudio, so the file
 * matches what was seen and heard.
 */
const fileUrl = (id) => `/api/assets/${id}/file`;
const SR = 48000;

// ---------- media ----------
const images = new Map();
const audioBytes = new Map();
export function loadImage(id) {
  if (!images.has(id)) {
    images.set(id, new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { images.delete(id); reject(new Error('An image in this video could not be loaded.')); };
      img.src = fileUrl(id);
    }));
  }
  return images.get(id);
}
function makeVideo(id) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    v.onloadeddata = () => resolve(v);
    v.onerror = () => reject(new Error('A video clip could not be loaded. Its format may not be supported by this browser.'));
    v.src = fileUrl(id);
  });
}
async function decodeAudio(ctx, id) {
  if (!audioBytes.has(id)) audioBytes.set(id, fetch(fileUrl(id), { credentials: 'same-origin' }).then((r) => { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); }));
  try { return await ctx.decodeAudioData((await audioBytes.get(id)).slice(0)); } catch { audioBytes.delete(id); return null; }
}

/** Loads every image and video the video uses. Video elements are per clip, so one file can appear twice. */
export async function loadMedia(doc, cache = { images: new Map(), videos: new Map() }) {
  const jobs = [];
  for (const c of doc.clips) {
    if (c.kind !== 'media' || !c.assetId) continue;
    if (c.mediaType === 'video') {
      const key = `${c.id}:${c.assetId}`;
      if (!cache.videos.has(key)) jobs.push(makeVideo(c.assetId).then((v) => cache.videos.set(key, v)).catch(() => cache.videos.set(key, null)));
    } else if (!cache.images.has(c.assetId)) jobs.push(loadImage(c.assetId).then((i) => cache.images.set(c.assetId, i)).catch(() => cache.images.set(c.assetId, null)));
  }
  await Promise.all(jobs);
  for (const key of [...cache.videos.keys()]) if (!doc.clips.some((c) => `${c.id}:${c.assetId}` === key)) { cache.videos.get(key)?.removeAttribute('src'); cache.videos.delete(key); }
  return cache;
}
export const videoFor = (cache, clip) => cache.videos.get(`${clip.id}:${clip.assetId}`) ?? null;

/** Lengths in seconds of the audio files used, for clips without a set duration. */
export async function audioLengths(doc) {
  const ctx = new OfflineAudioContext(1, 1, SR);
  const out = {};
  for (const a of doc.audio) { if (a.assetId) { const b = await decodeAudio(ctx, a.assetId); if (b) out[a.id] = Math.max(0, b.duration - a.in); } }
  return out;
}

// ---------- drawing ----------
export function frameSize(doc, height) {
  const a = ASPECTS[doc.aspect];
  const scale = (height ?? Math.min(a.w, a.h)) / Math.min(a.w, a.h);
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  return { w: even(a.w * scale), h: even(a.h * scale) };
}

function drawSource(ctx, src, sw, sh, W, H, fit) {
  const s = fit === 'contain' ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh);
  const w = sw * s, h = sh * s;
  ctx.drawImage(src, (W - w) / 2, (H - h) / 2, w, h);
}

function wrapLines(ctx, text, maxW) {
  const out = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const t = line ? `${line} ${word}` : word;
      if (ctx.measureText(t).width > maxW && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

function drawText(ctx, o, st, W, H) {
  const px = o.size * H;
  ctx.save();
  ctx.globalAlpha = st.opacity;
  if (st.blur) ctx.filter = `blur(${st.blur * (H / 1080)}px)`;
  ctx.font = `${o.weight} ${px}px "${o.font}", Inter, system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = o.align;
  const lines = wrapLines(ctx, o.text, W * 0.88);
  const shown = st.chars < o.text.length ? o.text.slice(0, st.chars) : null;
  const visible = shown == null ? lines : wrapLines(ctx, shown, W * 0.88);
  const lh = px * 1.18;
  const cx = o.x * W + st.dx * W;
  const cy = o.y * H + st.dy * H;
  ctx.translate(cx, cy);
  ctx.scale(st.scale, st.scale);
  const total = lines.length * lh;
  if (o.box) {
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const pad = px * 0.35;
    const x0 = o.align === 'left' ? -pad : o.align === 'right' ? -widest - pad : -widest / 2 - pad;
    ctx.save();
    ctx.globalAlpha = st.opacity * o.boxOpacity;
    ctx.fillStyle = o.box;
    ctx.beginPath();
    ctx.roundRect(x0, -total / 2 - pad * 0.6, widest + pad * 2, total + pad * 1.2, px * 0.18);
    ctx.fill();
    ctx.restore();
  }
  if (o.shadow && !o.box) { ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = px * 0.25; ctx.shadowOffsetY = px * 0.05; }
  ctx.fillStyle = o.color;
  visible.forEach((l, i) => ctx.fillText(l, 0, -total / 2 + lh * (i + 0.5)));
  ctx.restore();
}

/** Draws time t of the video. media: from loadMedia; videos must already show the right frame. */
export function drawFrame(ctx, doc, t, media, W, H) {
  ctx.save();
  ctx.fillStyle = doc.background;
  ctx.fillRect(0, 0, W, H);
  for (const L of frameLayers(doc, t)) {
    const c = L.clip;
    ctx.save();
    ctx.globalAlpha = L.opacity;
    if (L.mask?.type === 'rect') { ctx.beginPath(); ctx.rect(L.mask.x0 * W, L.mask.y0 * H, (L.mask.x1 - L.mask.x0) * W, (L.mask.y1 - L.mask.y0) * H); ctx.clip(); }
    if (L.mask?.type === 'circle') { ctx.beginPath(); ctx.arc(W / 2, H / 2, L.mask.r * Math.hypot(W, H) / 2, 0, Math.PI * 2); ctx.clip(); }
    ctx.translate(W / 2 + L.tx * W, H / 2 + L.ty * H);
    ctx.scale(L.scale, L.scale);
    ctx.translate(-W / 2, -H / 2);
    const a = c.adjust;
    if (a.brightness !== 1 || a.contrast !== 1 || a.saturation !== 1) ctx.filter = `brightness(${a.brightness}) contrast(${a.contrast}) saturate(${a.saturation})`;
    if (c.kind === 'media') {
      const src = c.mediaType === 'video' ? videoFor(media, c) : media.images.get(c.assetId);
      if (src && (c.mediaType !== 'video' || src.readyState >= 2)) drawSource(ctx, src, src.videoWidth || src.naturalWidth, src.videoHeight || src.naturalHeight, W, H, c.fit);
      else { ctx.fillStyle = '#1b1d22'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#8a8f98'; ctx.font = `${H * 0.04}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.fillText(src === null ? 'Media missing' : 'Loading…', W / 2, H / 2); }
    } else {
      ctx.fillStyle = c.color;
      ctx.fillRect(0, 0, W, H);
      if (c.kind === 'title' && c.title) {
        ctx.fillStyle = c.titleColor;
        ctx.font = `800 ${H * 0.09}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const lines = wrapLines(ctx, c.title, W * 0.85);
        lines.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * H * 0.11));
      }
    }
    ctx.restore();
  }
  for (const o of doc.texts) { const st = textState(o, t); if (st && st.opacity > 0.001) drawText(ctx, o, st, W, H); }
  ctx.restore();
}

/** Seeks every visible video element to its frame for time t (export and paused preview). */
export async function seekVideos(doc, t, media) {
  const jobs = [];
  for (const L of frameLayers(doc, t)) {
    if (L.clip.kind !== 'media' || L.clip.mediaType !== 'video') continue;
    const v = videoFor(media, L.clip);
    if (!v) continue;
    const target = Math.min(Math.max(0, v.duration - 0.04), L.sourceTime);
    if (Math.abs(v.currentTime - target) < 0.004) continue;
    jobs.push(new Promise((resolve) => { const done = () => { v.removeEventListener('seeked', done); resolve(); }; v.addEventListener('seeked', done); v.currentTime = target; setTimeout(done, 3000); }));
  }
  await Promise.all(jobs);
}

// ---------- audio ----------
/** Schedules every sound (audio clips and the sound of video clips) on ctx from timeline time `from`. */
export async function scheduleAudio(ctx, doc, { from = 0, to, dest = ctx.destination, offset = 0, lengths = {} } = {}) {
  const end = to ?? videoDuration(doc);
  const sources = [];
  const place = (buffer, { start, srcIn, length, gainAt, rate = 1 }) => {
    const s0 = Math.max(start, from);
    const s1 = Math.min(start + length, end);
    if (!buffer || s1 <= s0) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    // Gain automation sampled every 50 ms: fades, ducking and transitions.
    const t0 = offset + (s0 - from);
    g.gain.setValueAtTime(gainAt(s0), t0);
    for (let t = s0 + 0.05; t < s1; t += 0.05) g.gain.linearRampToValueAtTime(gainAt(t), offset + (t - from));
    src.connect(g).connect(dest);
    src.start(t0, srcIn + (s0 - start) * rate, (s1 - s0) * rate);
    sources.push(src);
  };
  const buffers = new Map();
  const get = async (id) => { if (!buffers.has(id)) buffers.set(id, await decodeAudio(ctx, id)); return buffers.get(id); };
  for (const a of doc.audio) {
    if (!a.assetId) continue;
    const b = await get(a.assetId);
    if (!b) continue;
    const length = Math.min(a.duration ?? Infinity, b.duration - a.in);
    const lens = { ...lengths, [a.id]: length };
    place(b, { start: a.start, srcIn: a.in, length, gainAt: (t) => audioGain(doc, a, t, lens) });
  }
  for (const x of timeline(doc)) {
    const c = x.clip;
    if (c.kind !== 'media' || c.mediaType !== 'video' || c.volume <= 0 || !c.assetId) continue;
    const b = await get(c.assetId);
    if (!b) continue;
    const ducked = (t) => (doc.audio.some((v) => v.kind === 'voice' && t >= v.start && t < v.start + (v.duration ?? lengths[v.id] ?? 0)) ? doc.master.duckLevel : 1);
    const fade = (t) => { const L = frameLayers(doc, t).find((l) => l.clip.id === c.id); return L ? Math.min(1, L.opacity) : 0; };
    place(b, { start: x.start, srcIn: c.in, length: Math.min(c.duration, (b.duration - c.in) / c.speed), rate: c.speed, gainAt: (t) => c.volume * fade(t) * ducked(t) * doc.master.volume });
  }
  return sources;
}

// ---------- preview ----------
/**
 * Real-time preview on a canvas. Audio runs on an AudioContext, which is the clock; video
 * elements play along and are re-synced when they drift.
 */
export class Player {
  constructor(canvas, onTime) { this.canvas = canvas; this.onTime = onTime; this.media = { images: new Map(), videos: new Map() }; this.t = 0; this.playing = false; this.doc = null; }

  async setDoc(doc) {
    this.doc = doc;
    await loadMedia(doc, this.media);
    if (!this.playing) await this.seek(this.t);
  }

  size() { const { w, h } = frameSize(this.doc, 540); if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; } return { w, h }; }

  draw() { const { w, h } = this.size(); drawFrame(this.canvas.getContext('2d'), this.doc, this.t, this.media, w, h); }

  async seek(t) {
    this.t = Math.max(0, Math.min(t, videoDuration(this.doc)));
    if (this.playing) { await this.play(this.t); return; }
    this.pauseVideos();
    this.draw();
    await seekVideos(this.doc, this.t, this.media);
    this.draw();
    this.onTime?.(this.t);
  }

  pauseVideos() { for (const v of this.media.videos.values()) if (v && !v.paused) v.pause(); }

  async play(from = this.t) {
    this.stop(false);
    const dur = videoDuration(this.doc);
    if (from >= dur - 0.01) from = 0;
    const ctx = new AudioContext({ sampleRate: SR });
    this.ctx = ctx;
    this.playing = true;
    await seekVideos(this.doc, from, this.media);
    const lengths = await audioLengths(this.doc);
    const startAt = ctx.currentTime + 0.12;
    this.sources = await scheduleAudio(ctx, this.doc, { from, offset: startAt, lengths });
    if (this.ctx !== ctx) { ctx.close(); return; }
    const tick = () => {
      if (!this.playing || this.ctx !== ctx) return;
      const t = from + Math.max(0, ctx.currentTime - startAt);
      this.t = Math.min(t, dur);
      const live = new Set();
      for (const L of frameLayers(this.doc, this.t)) {
        if (L.clip.kind !== 'media' || L.clip.mediaType !== 'video') continue;
        const v = videoFor(this.media, L.clip);
        if (!v) continue;
        live.add(v);
        v.playbackRate = L.clip.speed;
        if (Math.abs(v.currentTime - L.sourceTime) > 0.25) v.currentTime = L.sourceTime;
        if (v.paused) v.play().catch(() => {});
      }
      for (const v of this.media.videos.values()) if (v && !live.has(v) && !v.paused) v.pause();
      this.draw();
      this.onTime?.(this.t);
      if (t >= dur) { this.stop(); this.onEnd?.(); return; }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(redraw = true) {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    for (const s of this.sources ?? []) { try { s.stop(); } catch { /* not started */ } }
    this.sources = [];
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.pauseVideos();
    if (redraw && this.doc) this.draw();
  }

  destroy() { this.stop(false); for (const v of this.media.videos.values()) v?.removeAttribute('src'); this.media.videos.clear(); }
}

// ---------- export ----------
/** What this browser can encode. */
export async function capabilities() {
  const out = { webcodecs: typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined', mp4: false, webm: false, aac: false, opus: false };
  if (!out.webcodecs) return out;
  const v = async (codec) => { try { return (await VideoEncoder.isConfigSupported({ codec, width: 1280, height: 720, bitrate: 4e6, framerate: 30 })).supported; } catch { return false; } };
  const a = async (codec) => { try { return (await AudioEncoder.isConfigSupported({ codec, sampleRate: SR, numberOfChannels: 2, bitrate: 128000 })).supported; } catch { return false; } };
  [out.mp4, out.webm, out.aac, out.opus] = await Promise.all([v('avc1.42E028'), v('vp09.00.40.08'), a('mp4a.40.2'), a('opus')]);
  return out;
}

const avcCodec = (w, h) => { const mbs = Math.ceil(w / 16) * Math.ceil(h / 16); return mbs <= 1620 ? 'avc1.42E01E' : mbs <= 3600 ? 'avc1.42E01F' : mbs <= 8192 ? 'avc1.42E028' : 'avc1.42E033'; };

async function renderAudioBuffer(doc, lengths) {
  const dur = videoDuration(doc);
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(dur * SR)), SR);
  const sources = await scheduleAudio(ctx, doc, { from: 0, lengths });
  if (!sources.length) return null;
  return ctx.startRendering();
}

/**
 * Renders the video to MP4 or WebM. Returns { blob, audioCodec, width, height }.
 * onProgress(fraction, label); signal aborts.
 */
export async function renderVideo(doc, { format = 'mp4', height = 1080, onProgress = () => {}, signal } = {}) {
  const caps = await capabilities();
  if (!caps.webcodecs) throw new Error('This browser cannot encode video (WebCodecs is missing). Use a current Chrome, Edge or Safari.');
  if (format === 'mp4' && !caps.mp4) throw new Error('This browser cannot encode H.264, so MP4 is unavailable here. Export WebM instead.');
  if (format === 'webm' && !caps.webm) throw new Error('This browser cannot encode VP9, so WebM is unavailable here. Export MP4 instead.');
  const { w, h } = frameSize(doc, height);
  const fps = doc.fps;
  const dur = videoDuration(doc);
  if (dur <= 0) throw new Error('The timeline is empty.');
  const frames = Math.max(1, Math.round(dur * fps));
  onProgress(0, 'Loading media');
  const media = await loadMedia(doc);
  const lengths = await audioLengths(doc);
  const audioBuf = await renderAudioBuffer(doc, lengths);
  const audioCodec = audioBuf ? (format === 'mp4' && caps.aac ? 'aac' : caps.opus ? 'opus' : null) : null;
  if (audioBuf && !audioCodec) throw new Error('This browser cannot encode audio for this format.');

  const mux = format === 'mp4'
    ? new Mp4Muxer({ video: { width: w, height: h, fps }, audio: audioCodec ? { codec: audioCodec, sampleRate: SR, channels: 2 } : null })
    : new WebmMuxer({ video: { width: w, height: h, fps, codec: 'vp9' }, audio: audioCodec ? { sampleRate: SR, channels: 2 } : null });
  let failure = null;
  const venc = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error: (e) => { failure = e; } });
  const bitrate = Math.round(w * h * fps * 0.12);
  venc.configure(format === 'mp4'
    ? { codec: avcCodec(w, h), width: w, height: h, bitrate, framerate: fps, avc: { format: 'avc' } }
    : { codec: 'vp09.00.40.08', width: w, height: h, bitrate, framerate: fps });

  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) { venc.close(); throw new DOMException('Export cancelled', 'AbortError'); }
    if (failure) throw failure;
    const t = i / fps;
    await seekVideos(doc, t, media);
    drawFrame(ctx, doc, t, media, w, h);
    const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
    venc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
    frame.close();
    while (venc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 5));
    if (i % 5 === 0) onProgress((i / frames) * (audioBuf ? 0.9 : 1), `Frame ${i + 1} of ${frames}`);
  }
  await venc.flush();
  venc.close();
  if (failure) throw failure;

  if (audioBuf) {
    onProgress(0.92, 'Encoding audio');
    const aenc = new AudioEncoder({ output: (c, m) => mux.addAudioChunk(c, m), error: (e) => { failure = e; } });
    aenc.configure({ codec: audioCodec === 'aac' ? 'mp4a.40.2' : 'opus', sampleRate: SR, numberOfChannels: 2, bitrate: 160000 });
    const block = 960;
    const L = audioBuf.getChannelData(0), R = audioBuf.getChannelData(1);
    for (let s = 0; s < audioBuf.length; s += block) {
      const n = Math.min(block, audioBuf.length - s);
      const data = new Float32Array(n * 2);
      data.set(L.subarray(s, s + n), 0);
      data.set(R.subarray(s, s + n), n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((s * 1e6) / SR), data });
      aenc.encode(ad);
      ad.close();
    }
    await aenc.flush();
    aenc.close();
    if (failure) throw failure;
  }
  for (const v of media.videos.values()) v?.removeAttribute('src');
  onProgress(1, 'Done');
  return { blob: mux.finalize(), audioCodec, width: w, height: h };
}

/** Renders an animated GIF (no sound). */
export async function renderGif(doc, { width = 480, fps = 12, onProgress = () => {}, signal } = {}) {
  const a = ASPECTS[doc.aspect];
  const w = Math.round(width / 2) * 2;
  const h = Math.round((w * a.h) / a.w / 2) * 2;
  const dur = videoDuration(doc);
  if (dur <= 0) throw new Error('The timeline is empty.');
  if (dur > 60) throw new Error('GIFs are limited to 60 seconds. Shorten the video or export MP4.');
  const frames = Math.max(1, Math.round(dur * fps));
  onProgress(0, 'Loading media');
  const media = await loadMedia(doc);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  // Palette from evenly spaced sample frames.
  const samples = [];
  for (let k = 0; k < 8; k++) {
    const t = (dur * (k + 0.5)) / 8;
    await seekVideos(doc, t, media);
    drawFrame(ctx, doc, t, media, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const step = Math.max(1, Math.floor(d.length / 4 / 3000)) * 4;
    const pick = new Uint8ClampedArray(Math.ceil(d.length / step) * 4);
    for (let i = 0, j = 0; i < d.length; i += step, j += 4) pick.set(d.subarray(i, i + 4), j);
    samples.push(pick);
  }
  const gif = new GifEncoder({ width: w, height: h, palette: buildPalette(samples) });
  let carry = 0;
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const t = i / fps;
    await seekVideos(doc, t, media);
    drawFrame(ctx, doc, t, media, w, h);
    const exact = 100 / fps + carry;
    const delay = Math.round(exact);
    carry = exact - delay;
    gif.addFrame(ctx.getImageData(0, 0, w, h).data, delay);
    if (i % 3 === 0) { onProgress(i / frames, `Frame ${i + 1} of ${frames}`); await new Promise((r) => setTimeout(r, 0)); }
  }
  for (const v of media.videos.values()) v?.removeAttribute('src');
  onProgress(1, 'Done');
  return { blob: gif.finish(), width: w, height: h };
}

/** A small still of time t, as a data URL (storyboard and clip thumbnails). */
export async function snapshot(doc, t, media, height = 180) {
  const { w, h } = frameSize(doc, height);
  const c = new OffscreenCanvas(w, h);
  await seekVideos(doc, t, media);
  drawFrame(c.getContext('2d'), doc, t, media, w, h);
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
  return URL.createObjectURL(blob);
}
