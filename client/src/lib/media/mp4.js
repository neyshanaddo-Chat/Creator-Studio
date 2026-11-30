/**
 * Minimal MP4 (ISO BMFF) muxer for WebCodecs output: one H.264 video track and an optional
 * AAC or Opus audio track. Samples are held in memory and written as one mdat followed by
 * the moov box. Written for this project to avoid a third-party dependency; it follows
 * ISO/IEC 14496-12 (boxes), 14496-15 (avcC) and the Opus-in-ISOBMFF mapping (dOps).
 */
const enc = new TextEncoder();
const u8 = (n) => [n & 255];
const u16 = (n) => [(n >> 8) & 255, n & 255];
const u24 = (n) => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
const u32 = (n) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const str = (s) => [...enc.encode(s)];
const zeros = (n) => new Array(n).fill(0);
const MATRIX = [...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)];

function concat(parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const flat = (parts) => concat(parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p))));
function box(type, ...parts) {
  const body = flat(parts);
  return concat([Uint8Array.from([...u32(body.length + 8), ...str(type)]), body]);
}
const full = (type, version, flags, ...parts) => box(type, [version, ...u24(flags)], ...parts);

/** Run-length table of sample durations (stts). */
function stts(durations) {
  const runs = [];
  for (const d of durations) {
    const last = runs[runs.length - 1];
    if (last && last[1] === d) last[0]++; else runs.push([1, d]);
  }
  return full('stts', 0, 0, u32(runs.length), ...runs.map(([n, d]) => [...u32(n), ...u32(d)]));
}

function esds(asc) {
  const desc = (tag, body) => [tag, 0x80, 0x80, 0x80, body.length, ...body];
  const dsi = desc(0x05, [...asc]);
  const dcd = desc(0x04, [0x40, 0x15, ...u24(0), ...u32(0), ...u32(0), ...dsi]);
  const es = desc(0x03, [...u16(1), 0, ...dcd, ...desc(0x06, [0x02])]);
  return full('esds', 0, 0, es);
}

/** Reads pre-skip from an OpusHead, if the encoder supplied one. */
function opusPreSkip(desc) {
  if (desc && desc.length >= 12 && String.fromCharCode(...desc.slice(0, 8)) === 'OpusHead') return desc[10] | (desc[11] << 8);
  return 312;
}

export class Mp4Muxer {
  /**
   * video: { width, height, fps }  audio: { codec: 'aac' | 'opus', sampleRate, channels } | null
   */
  constructor({ video, audio = null }) {
    this.v = { ...video, timescale: 90000, samples: [], desc: null };
    this.a = audio ? { ...audio, timescale: audio.sampleRate, samples: [], desc: null } : null;
  }

  addVideoChunk(chunk, meta) {
    if (meta?.decoderConfig?.description && !this.v.desc) this.v.desc = new Uint8Array(meta.decoderConfig.description instanceof ArrayBuffer ? meta.decoderConfig.description : meta.decoderConfig.description.buffer.slice(meta.decoderConfig.description.byteOffset, meta.decoderConfig.description.byteOffset + meta.decoderConfig.description.byteLength));
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    this.v.samples.push({ data, key: chunk.type === 'key', dur: Math.round(90000 / this.v.fps) });
  }

  addAudioChunk(chunk, meta) {
    if (!this.a) return;
    const d = meta?.decoderConfig?.description;
    if (d && !this.a.desc) this.a.desc = new Uint8Array(d instanceof ArrayBuffer ? d : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    this.a.samples.push({ data, dur: Math.max(1, Math.round(((chunk.duration ?? 20000) * this.a.sampleRate) / 1e6)) });
  }

  finalize() {
    if (!this.v.samples.length) throw new Error('No video frames were encoded.');
    if (!this.v.desc) throw new Error('The H.264 encoder did not provide its configuration.');
    const ftyp = box('ftyp', str('isom'), u32(512), str('isom'), str('iso2'), str('avc1'), str('mp41'));
    const tracks = [this.v, ...(this.a?.samples.length ? [this.a] : [])];
    const payload = [];
    let offset = ftyp.length + 8;
    for (const t of tracks) {
      t.chunkOffset = offset;
      for (const s of t.samples) { payload.push(s.data); offset += s.data.length; }
    }
    const mdatSize = offset - ftyp.length;
    if (mdatSize > 0xffffffff) throw new Error('The video is too large for this exporter (over 4 GB). Lower the resolution.');
    const mdat = concat([Uint8Array.from([...u32(mdatSize), ...str('mdat')]), ...payload]);

    const durMs = (t) => Math.round((t.samples.reduce((n, s) => n + s.dur, 0) * 1000) / t.timescale);
    const movieMs = Math.max(...tracks.map(durMs));
    const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieMs), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(tracks.length + 1));
    const traks = tracks.map((t, i) => this.trak(t, i + 1, durMs(t)));
    const moov = box('moov', mvhd, ...traks);
    return new Blob([ftyp, mdat, moov], { type: 'video/mp4' });
  }

  trak(t, id, ms) {
    const isVideo = t === this.v;
    const tkhd = full('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(ms), zeros(8), u16(0), u16(0), u16(isVideo ? 0 : 0x100), u16(0), MATRIX,
      u32(isVideo ? t.width << 16 : 0), u32(isVideo ? t.height << 16 : 0));
    const total = t.samples.reduce((n, s) => n + s.dur, 0);
    const mdhd = full('mdhd', 0, 0, u32(0), u32(0), u32(t.timescale), u32(total), u16(0x55c4), u16(0));
    const hdlr = full('hdlr', 0, 0, u32(0), str(isVideo ? 'vide' : 'soun'), zeros(12), str(isVideo ? 'VideoHandler' : 'SoundHandler'), [0]);
    const mhd = isVideo ? full('vmhd', 0, 1, zeros(8)) : full('smhd', 0, 0, zeros(4));
    const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
    let entry;
    if (isVideo) {
      entry = box('avc1', zeros(6), u16(1), zeros(16), u16(t.width), u16(t.height), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(0x18), u16(0xffff), box('avcC', t.desc));
    } else {
      const audioEntry = (type, ...extra) => box(type, zeros(6), u16(1), zeros(8), u16(t.channels), u16(16), u16(0), u16(0), u32(t.sampleRate << 16), ...extra);
      if (t.codec === 'aac') {
        if (!t.desc) throw new Error('The AAC encoder did not provide its configuration.');
        entry = audioEntry('mp4a', esds(t.desc));
      } else {
        const dOps = box('dOps', [0, t.channels], u16(opusPreSkip(t.desc)), u32(t.sampleRate), u16(0), [0]);
        entry = audioEntry('Opus', dOps);
      }
    }
    const stsd = full('stsd', 0, 0, u32(1), entry);
    const stsc = full('stsc', 0, 0, u32(1), u32(1), u32(t.samples.length), u32(1));
    const stsz = full('stsz', 0, 0, u32(0), u32(t.samples.length), ...t.samples.map((s) => u32(s.data.length)));
    const stco = full('stco', 0, 0, u32(1), u32(t.chunkOffset));
    const keys = isVideo ? t.samples.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean) : null;
    const stss = isVideo ? full('stss', 0, 0, u32(keys.length), ...keys.map((k) => u32(k))) : null;
    const stbl = box('stbl', stsd, stts(t.samples.map((s) => s.dur)), ...(stss ? [stss] : []), stsc, stsz, stco);
    return box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', mhd, dinf, stbl)));
  }
}
