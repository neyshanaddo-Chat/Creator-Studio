/**
 * Minimal WebM (Matroska) muxer for WebCodecs output: one VP9 or VP8 video track and an
 * optional Opus audio track. Everything is held in memory, so element sizes are known and Cues
 * are written before the Clusters for fast seeking. Written for this project to avoid a
 * third-party dependency; it follows the Matroska and WebM container specifications.
 */
const enc = new TextEncoder();

function concat(parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function idBytes(id) {
  const b = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) b.unshift(v & 255);
  return Uint8Array.from(b);
}
/** EBML variable-size integer; width 8 when fixed is set. */
function vsize(n, fixed = false) {
  const width = fixed ? 8 : n < 127 ? 1 : n < 16383 ? 2 : n < 2097151 ? 3 : n < 268435455 ? 4 : 8;
  const b = new Uint8Array(width);
  let v = n;
  for (let i = width - 1; i >= 0; i--) { b[i] = v % 256; v = Math.floor(v / 256); }
  b[0] |= 1 << (8 - width);
  return b;
}
const el = (id, ...children) => { const body = concat(children.map((c) => (c instanceof Uint8Array ? c : Uint8Array.from(c)))); return concat([idBytes(id), vsize(body.length), body]); };
function uint(id, n, width) {
  const w = width ?? Math.max(1, Math.ceil(Math.log2(n + 1) / 8));
  const b = new Uint8Array(w);
  let v = n;
  for (let i = w - 1; i >= 0; i--) { b[i] = v % 256; v = Math.floor(v / 256); }
  return el(id, b);
}
const float = (id, n) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, n); return el(id, b); };
const text = (id, s) => el(id, enc.encode(s));

function opusHead(channels, sampleRate, preSkip = 312) {
  const b = new Uint8Array(19);
  b.set(enc.encode('OpusHead'));
  const v = new DataView(b.buffer);
  v.setUint8(8, 1); v.setUint8(9, channels); v.setUint16(10, preSkip, true); v.setUint32(12, sampleRate, true); v.setInt16(16, 0, true); v.setUint8(18, 0);
  return b;
}

export class WebmMuxer {
  /** video: { width, height, fps, codec: 'vp9' | 'vp8' }  audio: { sampleRate, channels } | null */
  constructor({ video, audio = null }) {
    this.video = video;
    this.audio = audio;
    this.frames = []; // { track, ms, key, data }
    this.audioDesc = null;
  }

  addVideoChunk(chunk) {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    this.frames.push({ track: 1, ms: Math.round(chunk.timestamp / 1000), key: chunk.type === 'key', data });
  }

  addAudioChunk(chunk, meta) {
    if (!this.audio) return;
    const d = meta?.decoderConfig?.description;
    if (d && !this.audioDesc) this.audioDesc = new Uint8Array(d instanceof ArrayBuffer ? d : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    this.frames.push({ track: 2, ms: Math.round(chunk.timestamp / 1000), key: true, data, end: Math.round((chunk.timestamp + (chunk.duration ?? 20000)) / 1000) });
  }

  finalize() {
    const vids = this.frames.filter((f) => f.track === 1);
    if (!vids.length) throw new Error('No video frames were encoded.');
    const hasAudio = this.audio && this.frames.some((f) => f.track === 2);
    const durationMs = Math.max(...this.frames.map((f) => f.end ?? f.ms + Math.round(1000 / this.video.fps)));
    const ebml = el(0x1a45dfa3, uint(0x4286, 1), uint(0x42f7, 1), uint(0x42f2, 4), uint(0x42f3, 8), text(0x4282, 'webm'), uint(0x4287, 4), uint(0x4285, 2));
    const info = el(0x1549a966, uint(0x2ad7b1, 1000000), text(0x4d80, 'Creative Studio'), text(0x5741, 'Creative Studio'), float(0x4489, durationMs));
    const vTrack = el(0xae, uint(0xd7, 1), uint(0x73c5, 1), uint(0x83, 1), text(0x86, this.video.codec === 'vp8' ? 'V_VP8' : 'V_VP9'),
      uint(0x23e383, Math.round(1e9 / this.video.fps)), el(0xe0, uint(0xb0, this.video.width), uint(0xba, this.video.height)));
    const tracks = [vTrack];
    if (hasAudio) {
      const head = this.audioDesc && this.audioDesc.length >= 19 ? this.audioDesc : opusHead(this.audio.channels, this.audio.sampleRate);
      const preSkip = head[10] | (head[11] << 8);
      tracks.push(el(0xae, uint(0xd7, 2), uint(0x73c5, 2), uint(0x83, 2), text(0x86, 'A_OPUS'), el(0x63a2, head),
        uint(0x56aa, Math.round((preSkip / 48000) * 1e9)), uint(0x56bb, 80000000), el(0xe1, float(0xb5, this.audio.sampleRate), uint(0x9f, this.audio.channels))));
    }
    const tracksEl = el(0x1654ae6b, ...tracks);

    // Clusters start at each video keyframe (or every 5 s), holding frames in time order.
    const sorted = [...this.frames].sort((a, b) => a.ms - b.ms || a.track - b.track);
    const clusters = [];
    let cur = null;
    for (const f of sorted) {
      if (!cur || (f.track === 1 && f.key && f.ms > cur.ms) || f.ms - cur.ms > 5000 || f.ms - cur.ms > 32000) { cur = { ms: f.ms, frames: [] }; clusters.push(cur); }
      cur.frames.push(f);
    }
    const clusterBytes = clusters.map((c) => el(0x1f43b675, uint(0xe7, c.ms), ...c.frames.map((f) => {
      const rel = f.ms - c.ms;
      const head = Uint8Array.from([0x80 | f.track, (rel >> 8) & 255, rel & 255, f.key ? 0x80 : 0]);
      return el(0xa3, concat([head, f.data]));
    })));
    // Cues use fixed-width positions, so their size is known before positions are computed.
    const cuePoint = (ms, pos) => el(0xbb, uint(0xb3, ms, 8), el(0xb7, uint(0xf7, 1), uint(0xf1, pos, 8)));
    const cueSize = el(0x1c53bb6b, ...clusters.map(() => cuePoint(0, 0))).length;
    let pos = info.length + tracksEl.length + cueSize;
    const cues = el(0x1c53bb6b, ...clusters.map((c, i) => { const p = cuePoint(c.ms, pos); pos += clusterBytes[i].length; return p; }));
    const body = [info, tracksEl, cues, ...clusterBytes];
    const size = body.reduce((n, b) => n + b.length, 0);
    return new Blob([ebml, concat([idBytes(0x18538067), vsize(size, true)]), ...body], { type: 'video/webm' });
  }
}
