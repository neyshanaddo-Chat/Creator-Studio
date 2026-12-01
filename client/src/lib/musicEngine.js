/**
 * Web Audio engine for Music Studio. The same scheduling code drives live playback (AudioContext)
 * and offline rendering (OfflineAudioContext) for WAV mixdowns and stems, so what you hear is what
 * you export. Instruments are synthesised; audio tracks play files from the asset library.
 */
import { songEvents, songSeconds, stepsPerBar, secondsPerStep, totalBars } from '../../../shared/music.js';

const freq = (p) => 440 * 2 ** ((p - 69) / 12);
const noiseCache = new WeakMap();
function noise(ctx) {
  if (noiseCache.has(ctx)) return noiseCache.get(ctx);
  const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noiseCache.set(ctx, b);
  return b;
}
function impulse(ctx, seconds = 2.4, decay = 3) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay; }
  return b;
}
const env = (param, t, { a = 0.005, d = 0.1, s = 0.7, r = 0.1, peak = 1 }, dur) => {
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(peak, t + a);
  param.exponentialRampToValueAtTime(Math.max(0.0001, peak * s), t + a + d);
  const end = Math.max(t + a + d, t + dur);
  param.setValueAtTime(Math.max(0.0001, peak * s), end);
  param.exponentialRampToValueAtTime(0.0001, end + r);
  return end + r;
};

const KITS = { '808': { kick: [130, 42, 0.7], snareTone: 190, hat: 8000 }, acoustic: { kick: [110, 50, 0.3], snareTone: 200, hat: 7000 }, electronic: { kick: [150, 48, 0.38], snareTone: 230, hat: 9000 } };
function drum(ctx, out, lane, kit, t, vel) {
  const k = KITS[kit] ?? KITS['808'];
  const g = ctx.createGain();
  g.connect(out);
  const noiseHit = (type, f, q, decay, peak) => {
    const s = ctx.createBufferSource(); s.buffer = noise(ctx);
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
    const ng = ctx.createGain(); env(ng.gain, t, { a: 0.001, d: decay, s: 0.0001, r: 0.01, peak }, 0);
    s.connect(flt).connect(ng).connect(g); s.start(t); s.stop(t + decay + 0.05);
  };
  const tone = (type, f0, f1, decay, peak) => {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + Math.min(decay, 0.12));
    const og = ctx.createGain(); env(og.gain, t, { a: 0.001, d: decay, s: 0.0001, r: 0.01, peak }, 0);
    o.connect(og).connect(g); o.start(t); o.stop(t + decay + 0.05);
  };
  g.gain.value = vel;
  switch (lane) {
    case 0: tone('sine', k.kick[0], k.kick[1], k.kick[2], 1.1); break;
    case 1: tone('triangle', k.snareTone, k.snareTone * 0.8, 0.1, 0.5); noiseHit('highpass', 1200, 0.7, 0.18, 0.7); break;
    case 2: for (let i = 0; i < 3; i++) noiseHit('bandpass', 1400, 1.2, i === 2 ? 0.22 : 0.02, 0.8); break;
    case 3: noiseHit('highpass', k.hat, 1, 0.045, 0.4); break;
    case 4: noiseHit('highpass', k.hat - 1000, 1, 0.32, 0.35); break;
    case 5: tone('sine', 140, 85, 0.35, 0.8); break;
    case 6: tone('square', 820, 780, 0.03, 0.25); noiseHit('bandpass', 2500, 2, 0.03, 0.3); break;
    default: noiseHit('bandpass', 6500, 1.5, 0.06, 0.3);
  }
}

/** Synth presets: oscillators [type, octave, detune cents, gain], envelope and filter. */
const SYNTH = {
  bass: { osc: [['sawtooth', 0, 0, 0.6], ['square', -1, 0, 0.3]], env: { a: 0.005, d: 0.2, s: 0.6, r: 0.08 }, cutoff: 900, fenv: 2 },
  sub: { osc: [['sine', 0, 0, 1]], env: { a: 0.01, d: 0.1, s: 1, r: 0.12 } },
  '808': { osc: [['sine', 0, 0, 1]], env: { a: 0.005, d: 0.4, s: 0.8, r: 0.3 }, glide: 1.4, drive: true },
  reese: { osc: [['sawtooth', 0, -15, 0.45], ['sawtooth', 0, 15, 0.45]], env: { a: 0.01, d: 0.2, s: 0.8, r: 0.1 }, cutoff: 650 },
  keys: { osc: [['triangle', 0, 0, 0.6], ['sine', 1, 0, 0.2]], env: { a: 0.004, d: 0.7, s: 0.25, r: 0.35 } },
  epiano: { osc: [['sine', 0, 0, 0.6], ['triangle', 1, 3, 0.15]], env: { a: 0.004, d: 1.0, s: 0.35, r: 0.4 }, cutoff: 3500 },
  organ: { osc: [['sine', 0, 0, 0.4], ['sine', 1, 0, 0.25], ['sine', 1.585, 0, 0.12]], env: { a: 0.01, d: 0.05, s: 1, r: 0.06 } },
  pad: { osc: [['sawtooth', 0, -10, 0.25], ['sawtooth', 0, 0, 0.25], ['sawtooth', 0, 10, 0.25]], env: { a: 0.6, d: 0.4, s: 0.8, r: 0.9 }, cutoff: 1800 },
  strings: { osc: [['sawtooth', 0, -7, 0.3], ['sawtooth', 0, 7, 0.3]], env: { a: 0.25, d: 0.2, s: 0.9, r: 0.4 }, cutoff: 3000 },
  brass: { osc: [['sawtooth', 0, 0, 0.5], ['sawtooth', 0, 6, 0.2]], env: { a: 0.05, d: 0.2, s: 0.8, r: 0.15 }, cutoff: 1400, fenv: 2.2 },
  lead: { osc: [['square', 0, 0, 0.35], ['sawtooth', 0, 5, 0.25]], env: { a: 0.01, d: 0.1, s: 0.7, r: 0.1 }, cutoff: 4000 },
  pluck: { osc: [['sawtooth', 0, 0, 0.6]], env: { a: 0.002, d: 0.25, s: 0.0001, r: 0.1 }, cutoff: 3500, fenv: 0.1 },
  bell: { osc: [['sine', 0, 0, 0.55], ['sine', 1.807, 0, 0.25]], env: { a: 0.002, d: 1.5, s: 0.0001, r: 0.8 } },
};
let driveCurve = null;
function synth(ctx, out, inst, pitch, t, dur, vel) {
  const p = SYNTH[inst] ?? SYNTH.keys;
  const g = ctx.createGain();
  let node = g;
  if (p.cutoff) {
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1;
    if (p.fenv) { f.frequency.setValueAtTime(p.cutoff * (p.fenv > 1 ? p.fenv : 1), t); f.frequency.exponentialRampToValueAtTime(Math.max(120, p.cutoff * (p.fenv > 1 ? 0.6 : p.fenv)), t + 0.3); } else f.frequency.value = p.cutoff;
    g.connect(f); node = f;
  }
  if (p.drive) {
    const ws = ctx.createWaveShaper();
    driveCurve ??= Float32Array.from({ length: 1024 }, (_, i) => Math.tanh(((i / 1023) * 2 - 1) * 2.5));
    ws.curve = driveCurve; node.connect(ws); node = ws;
  }
  node.connect(out);
  const end = env(g.gain, t, { ...p.env, peak: vel * 0.5 }, dur);
  for (const [type, oct, det, gain] of p.osc) {
    const o = ctx.createOscillator(); o.type = type; o.detune.value = det;
    const f = freq(pitch) * 2 ** oct;
    if (p.glide) { o.frequency.setValueAtTime(f * p.glide, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.05); } else o.frequency.value = f;
    const og = ctx.createGain(); og.gain.value = gain;
    o.connect(og).connect(g); o.start(t); o.stop(end + 0.05);
  }
}

/** Builds the mixer: per-track level, filter, volume and pan, reverb and delay sends, master compressor and limiter. */
function buildMixer(ctx, song, { only } = {}) {
  const master = ctx.createGain(); master.gain.value = song.master.volume;
  let tail = master;
  if (song.master.compress) { const c = ctx.createDynamicsCompressor(); c.threshold.value = -18; c.ratio.value = 3; c.attack.value = 0.01; c.release.value = 0.2; tail.connect(c); tail = c; }
  if (song.master.limit) { const l = ctx.createDynamicsCompressor(); l.threshold.value = -1.5; l.ratio.value = 20; l.attack.value = 0.002; l.release.value = 0.08; tail.connect(l); tail = l; }
  tail.connect(ctx.destination);
  const verb = ctx.createConvolver(); verb.buffer = impulse(ctx); verb.connect(master);
  const delay = ctx.createDelay(2); delay.delayTime.value = secondsPerStep(song) * 3;
  const fb = ctx.createGain(); fb.gain.value = 0.35; delay.connect(fb).connect(delay);
  const dOut = ctx.createGain(); dOut.gain.value = 0.6; delay.connect(dOut).connect(master);
  const anySolo = song.tracks.some((t) => t.solo);
  const tracks = {};
  for (const t of song.tracks) {
    const audible = only ? t.id === only : !t.mute && (!anySolo || t.solo);
    if (!audible) continue;
    const level = ctx.createGain();
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = t.cutoff;
    const vol = ctx.createGain(); vol.gain.value = t.volume;
    const pan = ctx.createStereoPanner(); pan.pan.value = t.pan;
    level.connect(flt).connect(vol).connect(pan).connect(master);
    const rs = ctx.createGain(); rs.gain.value = t.reverb; pan.connect(rs).connect(verb);
    const ds = ctx.createGain(); ds.gain.value = t.delay; pan.connect(ds).connect(delay);
    tracks[t.id] = { input: level, track: t };
  }
  return { tracks };
}

/** Section volume automation: each section sets the track level at its first beat. */
function automate(song, mixer, t0, fromBar) {
  const spBar = secondsPerStep(song) * stepsPerBar(song);
  let bar = 0;
  for (const s of song.sections) {
    const at = t0 + Math.max(0, (bar - fromBar) * spBar);
    for (const [id, node] of Object.entries(mixer.tracks)) {
      if (bar + s.bars <= fromBar) continue;
      node.input.gain.setValueAtTime(s.levels[id] ?? 1, at);
    }
    bar += s.bars;
  }
}

const clipCache = new Map();
/** Decodes the audio files used by audio tracks (cached by asset id and version). */
export async function loadClips(ctx, song) {
  const out = {};
  for (const t of song.tracks) {
    const id = t.clip?.assetId;
    if (!id) continue;
    try {
      if (!clipCache.has(id)) clipCache.set(id, fetch(`/api/assets/${id}/file`, { credentials: 'same-origin' }).then((r) => { if (!r.ok) throw new Error('missing'); return r.arrayBuffer(); }));
      const bytes = await clipCache.get(id);
      out[id] = await ctx.decodeAudioData(bytes.slice(0));
    } catch { clipCache.delete(id); /* missing or undecodable audio is skipped */ }
  }
  return out;
}

function scheduleClips(ctx, song, mixer, clips, t0, fromSec) {
  const spBar = secondsPerStep(song) * stepsPerBar(song);
  for (const t of song.tracks) {
    const node = mixer.tracks[t.id];
    const buf = t.clip?.assetId && clips[t.clip.assetId];
    if (!node || !buf) continue;
    const start = t.clip.offsetBars * spBar - fromSec;
    if (start + buf.duration <= 0) continue;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = t.clip.gain;
    src.connect(g).connect(node.input);
    src.start(t0 + Math.max(0, start), Math.max(0, -start));
  }
}

function playEvent(ctx, mixer, e, t0) {
  const node = mixer.tracks[e.track];
  if (!node) return;
  const t = node.track;
  if (t.kind === 'drums') drum(ctx, node.input, e.pitch, t.instrument, t0 + e.time, e.vel);
  else synth(ctx, node.input, t.instrument, e.pitch, t0 + e.time, e.dur, e.vel);
}

/**
 * Live playback from a bar. Notes are scheduled a second ahead so long songs start instantly.
 * Returns { stop(), position() } where position is in bars.
 */
export async function play(song, { fromBar = 0, toBar, onEnd } = {}) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  const mixer = buildMixer(ctx, song);
  const clips = await loadClips(ctx, song);
  const end = Math.min(toBar ?? Infinity, totalBars(song));
  const events = songEvents(song, { fromBar, toBar: end });
  const spBar = secondsPerStep(song) * stepsPerBar(song);
  const t0 = ctx.currentTime + 0.08;
  automate(song, mixer, t0, fromBar);
  scheduleClips(ctx, song, mixer, clips, t0, fromBar * spBar);
  let i = 0;
  let stopped = false;
  const pump = () => {
    const horizon = ctx.currentTime - t0 + 1.0;
    while (i < events.length && events[i].time < horizon) playEvent(ctx, mixer, events[i++], t0);
  };
  pump();
  const timer = setInterval(() => {
    pump();
    if (ctx.currentTime - t0 > (end - fromBar) * spBar + 0.3) { ctrl.stop(); onEnd?.(); }
  }, 200);
  const ctrl = {
    position: () => fromBar + Math.max(0, ctx.currentTime - t0) / spBar,
    stop: () => { if (stopped) return; stopped = true; clearInterval(timer); ctx.close().catch(() => {}); },
  };
  return ctrl;
}

/** Plays one note immediately (pattern editor audition). */
let auditionCtx = null;
export function audition(song, track, pitch) {
  auditionCtx ??= new (window.AudioContext || window.webkitAudioContext)();
  const mixer = buildMixer(auditionCtx, { ...song, tracks: [{ ...track, mute: false, solo: false }] });
  playEvent(auditionCtx, mixer, { track: track.id, pitch, time: 0, dur: secondsPerStep(song) * 2, vel: 0.8 }, auditionCtx.currentTime + 0.01);
}

/** Renders the song (or one track for a stem) offline at 44.1 kHz stereo. */
export async function renderOffline(song, { only, sampleRate = 44100 } = {}) {
  const seconds = songSeconds(song) + 2.5;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const mixer = buildMixer(ctx, song, { only });
  const clips = await loadClips(ctx, song);
  automate(song, mixer, 0, 0);
  scheduleClips(ctx, song, mixer, clips, 0, 0);
  for (const e of songEvents(song)) playEvent(ctx, mixer, e, 0);
  return ctx.startRendering();
}

/** 16-bit PCM WAV. */
export function encodeWav(buffer) {
  const ch = buffer.numberOfChannels, n = buffer.length, rate = buffer.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, rate, true);
  out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buffer.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  return new Blob([out.buffer], { type: 'audio/wav' });
}

/** Minimal ZIP (store method) for stems, built in the browser. */
export async function zipFiles(files) {
  const table = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const name = new TextEncoder().encode(f.name);
    const c = crc(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint32(14, c, true); head.setUint32(18, data.length, true); head.setUint32(22, data.length, true); head.setUint16(26, name.length, true);
    parts.push(new Uint8Array(head.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint32(16, c, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true); cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
