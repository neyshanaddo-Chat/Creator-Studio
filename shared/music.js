/**
 * Music Studio document model, music-theory pattern generator and MIDI writer. Shared by the
 * server (validation, MIDI export, provider prompts) and the browser (editor and audio engine).
 *
 * A song:
 *   { bpm, key, scale, timeSig, swing, genre, mood, energy, seed, tracks: [track], sections: [section], master }
 * A track:
 *   { id, name, kind: 'drums' | 'synth' | 'audio', instrument, volume, pan, mute, solo, reverb, delay, cutoff,
 *     patterns: [{ id, name, bars, notes: [{ s: step, p: pitch (MIDI) or drum lane, l: length in steps, v: velocity }] }],
 *     clip: { assetId, offsetBars, gain } (audio tracks only) }
 * A section (the arrangement, played in order):
 *   { id, name, bars, play: { [trackId]: patternId | null }, levels: { [trackId]: 0..1.5 } }
 *
 * The pattern generator below is deterministic music theory (seeded), not AI: it writes editable
 * drum patterns, basslines, chord progressions and melodies that the user then edits.
 */

export const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10], harmonicMinor: [0, 2, 3, 5, 7, 8, 11], pentatonicMinor: [0, 3, 5, 7, 10], pentatonicMajor: [0, 2, 4, 7, 9],
};
export const TIME_SIGS = { '4/4': 16, '3/4': 12, '6/8': 12 };
export const DRUM_LANES = ['Kick', 'Snare', 'Clap', 'Closed hat', 'Open hat', 'Tom', 'Rim', 'Shaker'];
export const GM_DRUMS = [36, 38, 39, 42, 46, 45, 37, 70];
export const DRUM_KITS = { '808': '808 kit', acoustic: 'Acoustic kit', electronic: 'Electronic kit' };
export const SYNTHS = {
  bass: 'Synth bass', sub: 'Sub bass', '808': '808 bass', reese: 'Reese bass', keys: 'Piano keys', epiano: 'Electric piano',
  organ: 'Organ', pad: 'Warm pad', strings: 'Strings', brass: 'Brass', lead: 'Square lead', pluck: 'Pluck', bell: 'Bell',
};
export const MOODS = ['dark', 'uplifting', 'chill', 'energetic', 'melancholic', 'aggressive', 'dreamy', 'romantic', 'epic', 'playful'];

/** Production direction per genre: tempo range, harmony, drum style and instrumentation. */
export const GENRES = {
  hiphop: { name: 'Hip-hop', bpm: [86, 96], scale: 'minor', drums: 'boombap', kit: 'acoustic', bass: 'follow', bassInst: 'bass', chords: 'epiano', chordStyle: 'sustain', lead: 'pluck', sevenths: true, swing: 20 },
  trap: { name: 'Trap', bpm: [130, 150], scale: 'minor', drums: 'trap', kit: '808', bass: 'long', bassInst: '808', chords: 'pad', chordStyle: 'sustain', lead: 'bell', swing: 0 },
  drill: { name: 'Drill', bpm: [138, 146], scale: 'harmonicMinor', drums: 'drill', kit: '808', bass: 'long', bassInst: '808', chords: 'strings', chordStyle: 'sustain', lead: 'bell', swing: 0 },
  rnb: { name: 'R&B', bpm: [70, 90], scale: 'dorian', drums: 'rnb', kit: 'electronic', bass: 'follow', bassInst: 'sub', chords: 'epiano', chordStyle: 'sustain', lead: 'keys', sevenths: true, swing: 15 },
  soul: { name: 'Soul', bpm: [90, 104], scale: 'major', drums: 'rnb', kit: 'acoustic', bass: 'follow', bassInst: 'bass', chords: 'organ', chordStyle: 'stabs', lead: 'epiano', sevenths: true, swing: 15 },
  jazz: { name: 'Jazz', bpm: [110, 160], scale: 'major', drums: 'jazz', kit: 'acoustic', bass: 'walking', bassInst: 'bass', chords: 'epiano', chordStyle: 'stabs', lead: 'keys', sevenths: true, jazz: true, swing: 50 },
  rock: { name: 'Rock', bpm: [110, 140], scale: 'major', drums: 'rock', kit: 'acoustic', bass: 'eighths', bassInst: 'bass', chords: 'organ', chordStyle: 'pulse', lead: 'lead', swing: 0 },
  metal: { name: 'Metal', bpm: [150, 200], scale: 'phrygian', drums: 'metal', kit: 'acoustic', bass: 'sixteenths', bassInst: 'reese', chords: 'brass', chordStyle: 'pulse', lead: 'lead', power: true, swing: 0 },
  electronic: { name: 'Electronic', bpm: [118, 128], scale: 'minor', drums: 'electronic', kit: 'electronic', bass: 'offbeat', bassInst: 'bass', chords: 'pluck', chordStyle: 'stabs', lead: 'lead', swing: 0 },
  house: { name: 'House', bpm: [120, 126], scale: 'minor', drums: 'house', kit: 'electronic', bass: 'offbeat', bassInst: 'bass', chords: 'organ', chordStyle: 'stabs', lead: 'pluck', sevenths: true, swing: 10 },
  techno: { name: 'Techno', bpm: [126, 134], scale: 'phrygian', drums: 'techno', kit: 'electronic', bass: 'sixteenths', bassInst: 'bass', chords: 'pad', chordStyle: 'sustain', lead: 'pluck', swing: 0 },
  dnb: { name: 'Drum and bass', bpm: [170, 176], scale: 'minor', drums: 'dnb', kit: 'electronic', bass: 'long', bassInst: 'reese', chords: 'pad', chordStyle: 'sustain', lead: 'lead', swing: 0 },
  classical: { name: 'Classical', bpm: [72, 100], scale: 'major', drums: 'none', kit: 'acoustic', bass: 'sustain', bassInst: 'strings', chords: 'keys', chordStyle: 'arp', lead: 'strings', swing: 0 },
  orchestral: { name: 'Orchestral', bpm: [80, 110], scale: 'minor', drums: 'cinematic', kit: 'acoustic', bass: 'sustain', bassInst: 'strings', chords: 'strings', chordStyle: 'sustain', lead: 'brass', swing: 0 },
  cinematic: { name: 'Cinematic', bpm: [70, 100], scale: 'minor', drums: 'cinematic', kit: 'acoustic', bass: 'sustain', bassInst: 'sub', chords: 'strings', chordStyle: 'pulse', lead: 'brass', swing: 0 },
  ambient: { name: 'Ambient', bpm: [60, 80], scale: 'major', drums: 'none', kit: 'electronic', bass: 'sustain', bassInst: 'sub', chords: 'pad', chordStyle: 'sustain', lead: 'bell', swing: 0 },
  afrobeat: { name: 'Afrobeat', bpm: [100, 115], scale: 'dorian', drums: 'afrobeat', kit: 'acoustic', bass: 'syncopated', bassInst: 'bass', chords: 'organ', chordStyle: 'stabs', lead: 'pluck', sevenths: true, swing: 10 },
  dancehall: { name: 'Dancehall', bpm: [90, 100], scale: 'minor', drums: 'dembow', kit: 'electronic', bass: 'follow', bassInst: 'sub', chords: 'pluck', chordStyle: 'stabs', lead: 'lead', swing: 0 },
  reggae: { name: 'Reggae', bpm: [70, 85], scale: 'major', drums: 'onedrop', kit: 'acoustic', bass: 'reggae', bassInst: 'bass', chords: 'organ', chordStyle: 'skank', lead: 'keys', swing: 20 },
  experimental: { name: 'Experimental', bpm: [90, 140], scale: 'phrygian', drums: 'euclid', kit: 'electronic', bass: 'syncopated', bassInst: 'reese', chords: 'bell', chordStyle: 'arp', lead: 'pluck', swing: 0 },
};

// ---------- sanitising ----------
const ID = /^[\w-]{1,64}$/;
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const num = (v, d, min, max) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(max, Math.max(min, +v)) : d);
let seq = 0;
export const uid = (p = 't') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const stepsPerBar = (song) => TIME_SIGS[song.timeSig] ?? 16;
const cleanId = (v, p) => (typeof v === 'string' && ID.test(v) ? v : uid(p));

function sanitizePattern(p, track, spb) {
  const bars = oneOf(+p?.bars, [1, 2, 4, 8], 1);
  const max = bars * spb;
  const notes = (Array.isArray(p?.notes) ? p.notes.slice(0, 2048) : []).map((n) => ({
    s: Math.round(num(n?.s, -1, -1, 1e6)),
    p: track.kind === 'drums' ? Math.round(num(n?.p, 0, 0, DRUM_LANES.length - 1)) : Math.round(num(n?.p, 60, 12, 120)),
    l: Math.round(num(n?.l, 1, 1, max)), v: Math.round(num(n?.v, 0.8, 0.05, 1) * 100) / 100,
  })).filter((n) => n.s >= 0 && n.s < max);
  // One note per step and pitch.
  const seen = new Set();
  return { id: cleanId(p?.id, 'pat'), name: typeof p?.name === 'string' && p.name.trim() ? p.name.slice(0, 60) : 'Pattern', bars, notes: notes.filter((n) => { const k = `${n.s}:${n.p}`; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.s - b.s || a.p - b.p) };
}

export function sanitizeTrack(t, spb = 16, i = 0) {
  const kind = oneOf(t?.kind, ['drums', 'synth', 'audio'], 'synth');
  const track = {
    id: cleanId(t?.id, 'trk'), kind,
    name: typeof t?.name === 'string' && t.name.trim() ? t.name.slice(0, 60) : `Track ${i + 1}`,
    instrument: kind === 'drums' ? oneOf(t?.instrument, Object.keys(DRUM_KITS), '808') : kind === 'synth' ? oneOf(t?.instrument, Object.keys(SYNTHS), 'keys') : 'audio',
    volume: num(t?.volume, 0.8, 0, 1.5), pan: num(t?.pan, 0, -1, 1), mute: !!t?.mute, solo: !!t?.solo,
    reverb: num(t?.reverb, 0.15, 0, 1), delay: num(t?.delay, 0, 0, 1), cutoff: Math.round(num(t?.cutoff, 18000, 200, 20000)),
    patterns: [], clip: null,
  };
  if (kind === 'audio') track.clip = { assetId: typeof t?.clip?.assetId === 'string' && ID.test(t.clip.assetId) ? t.clip.assetId : null, offsetBars: Math.round(num(t?.clip?.offsetBars, 0, 0, 512)), gain: num(t?.clip?.gain, 1, 0, 2) };
  else {
    track.patterns = (Array.isArray(t?.patterns) ? t.patterns.slice(0, 32) : []).map((p) => sanitizePattern(p, track, spb));
    if (!track.patterns.length) track.patterns = [sanitizePattern({ name: 'Pattern 1' }, track, spb)];
    const ids = new Set();
    for (const p of track.patterns) { while (ids.has(p.id)) p.id = uid('pat'); ids.add(p.id); }
  }
  return track;
}

export function sanitizeSong(input) {
  const d = input && typeof input === 'object' ? input : {};
  const song = {
    bpm: Math.round(num(d.bpm, 120, 40, 220)), key: oneOf(d.key, KEYS, 'A'), scale: oneOf(d.scale, Object.keys(SCALES), 'minor'),
    timeSig: oneOf(d.timeSig, Object.keys(TIME_SIGS), '4/4'), swing: Math.round(num(d.swing, 0, 0, 60)),
    genre: oneOf(d.genre, Object.keys(GENRES), 'electronic'), mood: oneOf(d.mood, MOODS, 'energetic'), energy: Math.round(num(d.energy, 3, 1, 5)),
    seed: Math.round(num(d.seed, 1, 0, 2 ** 31 - 1)), brief: typeof d.brief === 'string' ? d.brief.slice(0, 2000) : '',
    tracks: [], sections: [],
    master: { volume: num(d.master?.volume, 0.9, 0, 1.5), compress: d.master?.compress !== false, limit: d.master?.limit !== false },
  };
  const spb = stepsPerBar(song);
  song.tracks = (Array.isArray(d.tracks) ? d.tracks.slice(0, 24) : []).map((t, i) => sanitizeTrack(t, spb, i));
  const tids = new Set();
  for (const t of song.tracks) { while (tids.has(t.id)) t.id = uid('trk'); tids.add(t.id); }
  song.sections = (Array.isArray(d.sections) ? d.sections.slice(0, 64) : []).map((s, i) => {
    const play = {}, levels = {};
    for (const t of song.tracks) {
      const pid = s?.play?.[t.id];
      play[t.id] = t.kind === 'audio' ? null : (t.patterns.some((p) => p.id === pid) ? pid : null);
      levels[t.id] = num(s?.levels?.[t.id], 1, 0, 1.5);
    }
    return { id: cleanId(s?.id, 'sec'), name: typeof s?.name === 'string' && s.name.trim() ? s.name.slice(0, 40) : `Section ${i + 1}`, bars: Math.round(num(s?.bars, 4, 1, 64)), play, levels };
  });
  if (!song.sections.length) song.sections = [{ id: uid('sec'), name: 'Loop', bars: 4, play: Object.fromEntries(song.tracks.map((t) => [t.id, t.patterns[0]?.id ?? null])), levels: Object.fromEntries(song.tracks.map((t) => [t.id, 1])) }];
  return song;
}

// ---------- timing ----------
export const secondsPerStep = (song) => 60 / song.bpm / 4;
export const totalBars = (song) => song.sections.reduce((n, s) => n + s.bars, 0);
export const songSeconds = (song) => totalBars(song) * stepsPerBar(song) * secondsPerStep(song);
export function timeline(song) {
  let bar = 0;
  return song.sections.map((s) => { const out = { section: s, startBar: bar }; bar += s.bars; return out; });
}
/** Swing delays every second 16th by up to a third of a step. */
export const swingOffset = (song, step) => (step % 2 === 1 ? (song.swing / 100) * secondsPerStep(song) * 0.33 : 0);

/**
 * Every note the song plays, in seconds: [{ track, time, dur, pitch, vel, level }]. Patterns loop
 * inside their section. Used by the audio engine (live and offline) and the MIDI writer.
 */
export function songEvents(song, { fromBar = 0, toBar = Infinity } = {}) {
  const spb = stepsPerBar(song);
  const sps = secondsPerStep(song);
  const out = [];
  for (const { section, startBar } of timeline(song)) {
    for (const t of song.tracks) {
      if (t.kind === 'audio') continue;
      const pat = t.patterns.find((p) => p.id === section.play[t.id]);
      if (!pat) continue;
      const patSteps = pat.bars * spb;
      for (let b = 0; b < section.bars; b += pat.bars) {
        for (const n of pat.notes) {
          const absStep = (startBar + b) * spb + n.s;
          const bar = absStep / spb;
          if (n.s + b * spb >= section.bars * spb || bar < fromBar || bar >= toBar) continue;
          const dur = Math.min(n.l, patSteps - n.s, section.bars * spb - (b * spb + n.s)) * sps;
          out.push({ track: t.id, time: (absStep - fromBar * spb) * sps + swingOffset(song, n.s), dur, pitch: n.p, vel: n.v, level: section.levels[t.id] ?? 1, step: absStep });
        }
      }
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

// ---------- music theory generator ----------
export function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, list) => list[Math.floor(r() * list.length)];
/** MIDI note for a scale degree (can be negative or above 7) in an octave. */
export function degreeToMidi(song, degree, octave) {
  const sc = SCALES[song.scale].length >= 7 ? SCALES[song.scale] : SCALES[song.scale.includes('Major') ? 'major' : 'minor'];
  const n = sc.length;
  const o = Math.floor(degree / n);
  return 12 * (octave + 1 + o) + KEYS.indexOf(song.key) + sc[((degree % n) + n) % n];
}
/** Pitches of the key's scale between lo and hi (for the piano roll). */
export function scalePitches(song, lo, hi) {
  const root = KEYS.indexOf(song.key);
  const set = new Set(SCALES[song.scale].map((x) => (x + root) % 12));
  const out = [];
  for (let p = lo; p <= hi; p++) if (set.has(p % 12)) out.push(p);
  return out;
}
export const noteName = (p) => `${KEYS[p % 12]}${Math.floor(p / 12) - 1}`;

const PROGRESSIONS = {
  minor: [[0, 5, 2, 6], [0, 3, 4, 0], [0, 6, 5, 6], [0, 5, 3, 4], [0, 2, 6, 5]],
  major: [[0, 4, 5, 3], [0, 5, 3, 4], [0, 3, 4, 3], [0, 3, 0, 4], [5, 3, 0, 4]],
  jazz: [[1, 4, 0, 0], [0, 5, 1, 4], [2, 5, 1, 4]],
};
const MINORISH = ['minor', 'dorian', 'phrygian', 'harmonicMinor', 'pentatonicMinor'];
export function progression(song) {
  const g = GENRES[song.genre];
  const r = rng(song.seed * 7 + 3);
  return pick(r, g.jazz ? PROGRESSIONS.jazz : MINORISH.includes(song.scale) ? PROGRESSIONS.minor : PROGRESSIONS.major);
}
function chordDegrees(song, root) {
  const g = GENRES[song.genre];
  if (g.power) return [root, root + 4, root + 7];
  return g.sevenths ? [root, root + 2, root + 4, root + 6] : [root, root + 2, root + 4];
}

const DRUM_STYLES = {
  // [lane, steps] in a 16-step bar. Second bar adds a fill.
  boombap: { 0: [0, 7, 10], 1: [4, 12], 3: [0, 2, 4, 6, 8, 10, 12, 14], 4: [] },
  trap: { 0: [0, 10], 2: [8], 3: [0, 2, 4, 6, 8, 10, 12, 13, 14, 15], 4: [] },
  drill: { 0: [0, 11], 1: [6, 14], 3: [0, 3, 6, 8, 11, 14], 6: [12] },
  rnb: { 0: [0, 3, 8, 11], 1: [4, 12], 3: [0, 2, 4, 6, 8, 10, 12, 14], 6: [7] },
  jazz: { 0: [0, 10], 1: [7], 3: [0, 4, 6, 8, 12, 14], 4: [] },
  rock: { 0: [0, 8, 10], 1: [4, 12], 3: [0, 2, 4, 6, 8, 10, 12, 14] },
  metal: { 0: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], 1: [4, 12], 3: [0, 2, 4, 6, 8, 10, 12, 14] },
  electronic: { 0: [0, 4, 8, 12], 1: [4, 12], 3: [2, 6, 10, 14] },
  house: { 0: [0, 4, 8, 12], 2: [4, 12], 3: [0, 1, 3, 5, 7, 9, 11, 13, 15], 4: [2, 6, 10, 14] },
  techno: { 0: [0, 4, 8, 12], 6: [3, 11], 3: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], 4: [2, 6, 10, 14] },
  dnb: { 0: [0, 10], 1: [4, 12], 3: [0, 2, 4, 6, 8, 10, 12, 14] },
  cinematic: { 5: [0, 6, 10], 0: [0] },
  afrobeat: { 0: [0, 6, 10], 6: [4, 12], 7: [0, 2, 3, 4, 6, 8, 10, 11, 12, 14], 5: [14], 3: [0, 4, 8, 12] },
  dembow: { 0: [0, 4, 8, 12], 1: [3, 6, 11, 14], 3: [0, 2, 4, 6, 8, 10, 12, 14] },
  onedrop: { 0: [8], 6: [8], 3: [2, 6, 10, 14] },
  none: {},
};
function euclid(k, n, rot = 0) { const out = []; for (let i = 0; i < n; i++) if (Math.floor((i * k) / n) !== Math.floor(((i - 1) * k) / n)) out.push((i + rot) % n); return out; }

/** Two-bar drum pattern (the second bar ends with a fill). */
export function generateDrums(song, seed = song.seed) {
  const g = GENRES[song.genre];
  const spb = stepsPerBar(song);
  const r = rng(seed * 13 + 1);
  let style = DRUM_STYLES[g.drums] ?? {};
  if (g.drums === 'euclid') style = { 0: euclid(3 + Math.floor(r() * 3), 16), 1: euclid(2, 16, 4), 3: euclid(5 + Math.floor(r() * 4), 16, 1), 7: euclid(7, 16, 2) };
  const fit = (s) => Math.round((s / 16) * spb);
  const notes = [];
  for (const bar of [0, 1]) {
    for (const [lane, steps] of Object.entries(style)) {
      for (const s0 of steps) {
        const s = fit(s0);
        if (bar === 1 && s >= spb - 4 && song.energy >= 3 && +lane === 3) continue;
        const accent = s0 % 4 === 0 ? 0.95 : 0.7 + r() * 0.15;
        notes.push({ s: bar * spb + s, p: +lane, l: 1, v: Math.round(accent * 100) / 100 });
      }
    }
    if (g.drums === 'trap' && song.energy >= 3) { const st = bar * spb + fit(14) - 1; for (let i = 0; i < 3; i++) notes.push({ s: Math.min(bar * spb + spb - 1, st + i), p: 3, l: 1, v: 0.55 }); }
  }
  if (song.energy >= 2 && g.drums !== 'none') {
    // Fill: snare or tom run at the end of bar two.
    const lane = ['cinematic', 'afrobeat'].includes(g.drums) ? 5 : 1;
    for (let i = 4; i >= 1; i--) if (r() < 0.45 + song.energy * 0.08) notes.push({ s: 2 * spb - i, p: lane, l: 1, v: 0.6 + (4 - i) * 0.1 });
  }
  return { name: 'Beat', bars: 2, notes };
}

/** Four-bar bassline following the progression and the genre's bass style. */
export function generateBass(song, seed = song.seed) {
  const g = GENRES[song.genre];
  const spb = stepsPerBar(song);
  const r = rng(seed * 17 + 5);
  const prog = progression(song);
  const drums = generateDrums(song, seed);
  const kicks = drums.notes.filter((n) => n.p === 0 && n.s < spb).map((n) => n.s);
  const notes = [];
  prog.forEach((deg, bar) => {
    const root = degreeToMidi(song, deg, 1);
    const at = (s, p, l, v = 0.85) => notes.push({ s: bar * spb + s, p, l, v });
    switch (g.bass) {
      case 'long': kicks.forEach((k, i) => at(k, root + (i && r() < 0.25 ? 12 : 0), (kicks[i + 1] ?? spb) - k)); break;
      case 'follow': (kicks.length ? kicks : [0, spb / 2]).forEach((k, i, a) => at(k, root, Math.max(1, Math.min(4, (a[i + 1] ?? spb) - k)))); break;
      case 'walking': for (let q = 0; q < spb / 4; q++) at(q * 4, degreeToMidi(song, deg + [0, 2, 4, 5][q % 4] - (q === 3 ? 1 : 0), 1), 3, 0.75); break;
      case 'eighths': for (let s = 0; s < spb; s += 2) at(s, root, 2, s % 4 ? 0.7 : 0.9); break;
      case 'sixteenths': for (let s = 0; s < spb; s++) at(s, root + (s % 8 === 6 ? 12 : 0), 1, s % 4 ? 0.65 : 0.9); break;
      case 'offbeat': for (let s = 2; s < spb; s += 4) at(s, root, 2); break;
      case 'reggae': at(0, root, 3); at(6, root, 2, 0.7); at(8, degreeToMidi(song, deg + 4, 1), 3); at(14, root, 2, 0.7); break;
      case 'syncopated': for (const s of [0, 3, 6, 10, 12]) if (s < spb) at(s, s === 6 ? degreeToMidi(song, deg + 4, 1) : root, 2, s ? 0.75 : 0.9); break;
      default: at(0, root, spb, 0.75);
    }
  });
  return { name: 'Bassline', bars: 4, notes };
}

/** Four-bar chord progression in the genre's rhythm (sustained, stabs, pulse, skank or arpeggio). */
export function generateChords(song, seed = song.seed) {
  const g = GENRES[song.genre];
  const spb = stepsPerBar(song);
  const prog = progression(song);
  const notes = [];
  prog.forEach((deg, bar) => {
    const pitches = chordDegrees(song, deg).map((d) => degreeToMidi(song, d, 3));
    const chord = (s, l, v = 0.6) => pitches.forEach((p) => notes.push({ s: bar * spb + s, p, l, v }));
    switch (g.chordStyle) {
      case 'stabs': for (const s of [0, 6, 10]) if (s < spb) chord(s, 2, 0.6); break;
      case 'pulse': for (let s = 0; s < spb; s += 2) chord(s, 2, s % 4 ? 0.45 : 0.6); break;
      case 'skank': for (let s = 2; s < spb; s += 4) chord(s, 1, 0.55); break;
      case 'arp': for (let s = 0; s < spb; s += 2) notes.push({ s: bar * spb + s, p: pitches[(s / 2) % pitches.length] + (s >= spb / 2 ? 12 : 0), l: 2, v: 0.55 }); break;
      default: chord(0, spb, 0.5);
    }
  });
  return { name: 'Chords', bars: 4, notes };
}

/** Four-bar melody: chord tones on strong beats, stepwise motion, a repeated motif and a resolution. */
export function generateMelody(song, seed = song.seed) {
  const spb = stepsPerBar(song);
  const r = rng(seed * 31 + 11);
  const prog = progression(song);
  const density = 2 + song.energy;
  const candidates = [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14].filter((s) => s < spb);
  const bars = [];
  let deg = 4;
  for (let bar = 0; bar < 4; bar++) {
    const chordTones = chordDegrees(song, prog[bar]);
    if (bar === 2) { bars.push(bars[0].map((n) => ({ ...n, d: n.d + (prog[2] - prog[0]) }))); continue; }
    const steps = [0, ...candidates.slice(1).sort(() => r() - 0.5).slice(0, density - 1)].sort((a, b) => a - b);
    const line = [];
    for (const [i, s] of steps.entries()) {
      if (s === 0 || s === spb / 2) { const near = chordTones.map((c) => c + 7 * Math.round((deg - c) / 7)); deg = near.reduce((a, b) => (Math.abs(b - deg) < Math.abs(a - deg) ? b : a)); }
      else deg += pick(r, [-2, -1, -1, 1, 1, 2]);
      deg = Math.max(0, Math.min(11, deg));
      line.push({ s, d: deg, l: Math.max(1, (steps[i + 1] ?? spb) - s) });
    }
    if (bar === 3) { line.length = Math.max(1, line.length - 2); line.push({ s: Math.max(line.at(-1).s + 2, spb / 2), d: 7, l: spb / 2 }); }
    bars.push(line.filter((n) => n.s < spb));
  }
  const notes = bars.flatMap((line, bar) => line.map((n) => ({ s: bar * spb + n.s, p: degreeToMidi(song, n.d, 4), l: Math.min(n.l, spb - n.s), v: n.s % 4 === 0 ? 0.85 : 0.7 })));
  return { name: 'Melody', bars: 4, notes };
}

const GENERATORS = { drums: generateDrums, bass: generateBass, chords: generateChords, melody: generateMelody };
export const ROLE_OF = (t) => (t.kind === 'drums' ? 'drums' : t.name.toLowerCase().includes('bass') || ['bass', 'sub', '808', 'reese'].includes(t.instrument) ? 'bass' : t.name.toLowerCase().includes('melod') || t.name.toLowerCase().includes('lead') ? 'melody' : 'chords');
export function generatePattern(song, role, seed) { const p = GENERATORS[role](song, seed); return { ...p, id: uid('pat') }; }

/**
 * A complete starting arrangement for a genre and mood: drums, bass, chords and lead tracks,
 * and intro, verse, chorus, bridge and outro sections with volume automation.
 */
export function composeSong({ genre = 'electronic', mood = 'energetic', key, scale, bpm, energy, timeSig = '4/4', seed = 1, brief = '' } = {}) {
  const g = GENRES[genre] ?? GENRES.electronic;
  const r = rng(seed);
  const moodScale = ['dark', 'melancholic', 'aggressive', 'epic'].includes(mood) && !MINORISH.includes(g.scale) ? 'minor' : ['uplifting', 'playful', 'romantic'].includes(mood) && MINORISH.includes(g.scale) && !['drill', 'metal'].includes(genre) ? 'major' : g.scale;
  const song = sanitizeSong({
    genre, mood, seed, brief, timeSig, swing: g.swing,
    key: key ?? pick(r, ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'F#', 'C#']), scale: scale ?? moodScale,
    bpm: bpm ?? Math.round(g.bpm[0] + r() * (g.bpm[1] - g.bpm[0])),
    energy: energy ?? ({ energetic: 4, aggressive: 5, epic: 4, chill: 2, dreamy: 2, melancholic: 2 }[mood] ?? 3),
  });
  const tracks = [];
  if (g.drums !== 'none') tracks.push({ id: uid('trk'), name: 'Drums', kind: 'drums', instrument: g.kit, volume: 0.9, reverb: 0.08, patterns: [{ ...generateDrums(song), id: uid('pat') }] });
  tracks.push({ id: uid('trk'), name: 'Bass', kind: 'synth', instrument: g.bassInst, volume: 0.85, reverb: 0.02, cutoff: 4000, patterns: [{ ...generateBass(song), id: uid('pat') }] });
  tracks.push({ id: uid('trk'), name: 'Chords', kind: 'synth', instrument: g.chords, volume: 0.55, reverb: 0.3, pan: -0.15, patterns: [{ ...generateChords(song), id: uid('pat') }] });
  tracks.push({ id: uid('trk'), name: 'Lead melody', kind: 'synth', instrument: g.lead, volume: 0.6, reverb: 0.25, delay: 0.2, pan: 0.15, patterns: [{ ...generateMelody(song), id: uid('pat') }, { ...generateMelody(song, seed + 101), id: uid('pat'), name: 'Melody B' }] });
  const [drums, bass, chords, lead] = g.drums !== 'none' ? tracks : [null, ...tracks];
  const P = (t, i = 0) => (t ? t.patterns[i].id : null);
  const sec = (name, bars, on, levels = {}) => ({
    id: uid('sec'), name, bars,
    play: Object.fromEntries(tracks.map((t) => [t.id, on.includes(t) ? (t === lead && name === 'Chorus' ? P(t, 1) : P(t)) : null])),
    levels: Object.fromEntries(tracks.map((t) => [t.id, levels[t.id] ?? 1])),
  });
  const sections = [
    sec('Intro', 4, [chords, drums && song.energy >= 4 ? drums : null].filter(Boolean), drums ? { [drums.id]: 0.6 } : {}),
    sec('Verse', 8, [drums, bass, chords].filter(Boolean)),
    sec('Chorus', 8, [drums, bass, chords, lead].filter(Boolean), { [chords.id]: 1.15 }),
    sec('Bridge', 4, [chords, lead, bass].filter(Boolean), { [lead.id]: 0.8 }),
    sec('Chorus', 8, [drums, bass, chords, lead].filter(Boolean), { [chords.id]: 1.15 }),
    sec('Outro', 4, [chords, lead].filter(Boolean), { [lead.id]: 0.6, [chords.id]: 0.8 }),
  ];
  return sanitizeSong({ ...song, tracks, sections });
}

// ---------- MIDI ----------
const vlq = (n) => { const bytes = [n & 0x7f]; while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80); return bytes; };
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type, data) => [...[...type].map((c) => c.charCodeAt(0)), ...u32(data.length), ...data];
const GM_PROGRAMS = { bass: 38, sub: 38, '808': 38, reese: 38, keys: 0, epiano: 4, organ: 16, pad: 89, strings: 48, brass: 61, lead: 80, pluck: 45, bell: 14 };

/** Standard MIDI File (format 1): tempo map plus one track per instrument, drums on channel 10. */
export function songToMidi(song, { trackIds } = {}) {
  const ppq = 480, tps = ppq / 4;
  const events = songEvents({ ...song, swing: 0 });
  const [num, den] = song.timeSig.split('/').map(Number);
  const tempo = Math.round(60_000_000 / song.bpm);
  const conductor = [0, 0xff, 0x51, 3, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255, 0, 0xff, 0x58, 4, num, Math.log2(den), 24, 8, 0, 0xff, 0x2f, 0];
  const tracks = [chunk('MTrk', conductor)];
  let ch = 0;
  for (const t of song.tracks) {
    if (t.kind === 'audio' || (trackIds && !trackIds.includes(t.id))) continue;
    const channel = t.kind === 'drums' ? 9 : ch++ % 9;
    const evs = [];
    for (const e of events.filter((x) => x.track === t.id)) {
      const pitch = t.kind === 'drums' ? GM_DRUMS[e.pitch] : e.pitch;
      const vel = Math.max(1, Math.min(127, Math.round(e.vel * Math.min(1, e.level) * 127)));
      const on = e.step * tps;
      const off = on + Math.max(1, Math.round(e.dur / secondsPerStep(song) * tps) - (t.kind === 'drums' ? 0 : 10));
      evs.push([on, 1, [0x90 | channel, pitch, vel]], [off, 0, [0x80 | channel, pitch, 0]]);
    }
    evs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const name = [...new TextEncoder().encode(t.name)].slice(0, 60);
    const data = [0, 0xff, 0x03, name.length, ...name];
    if (t.kind !== 'drums') data.push(0, 0xc0 | channel, GM_PROGRAMS[t.instrument] ?? 0);
    let last = 0;
    for (const [tick, , bytes] of evs) { data.push(...vlq(tick - last), ...bytes); last = tick; }
    data.push(0, 0xff, 0x2f, 0);
    tracks.push(chunk('MTrk', data));
  }
  const header = chunk('MThd', [0, 1, 0, tracks.length, (ppq >> 8) & 255, ppq & 255]);
  return Uint8Array.from([...header, ...tracks.flat()]);
}

// ---------- AI provider prompts ----------
/** Text prompt describing the song for a music-generation provider (complete tracks). */
export function musicPrompt(song, { brief, instrumental = true, durationSec }) {
  const g = GENRES[song.genre];
  const inst = song.tracks.filter((t) => t.kind !== 'audio').map((t) => (t.kind === 'drums' ? DRUM_KITS[t.instrument] : SYNTHS[t.instrument]).toLowerCase());
  return [
    brief?.trim(),
    `${g.name}, ${song.mood} mood, energy ${song.energy} of 5.`,
    `${song.bpm} BPM, ${song.key} ${song.scale.replace(/([A-Z])/g, ' $1').toLowerCase()}, ${song.timeSig} time.`,
    inst.length ? `Instrumentation: ${[...new Set(inst)].join(', ')}.` : '',
    `Structure: ${song.sections.map((s) => `${s.name.toLowerCase()} (${s.bars} bars)`).join(', ')}.`,
    instrumental ? 'Instrumental, no vocals.' : '',
    durationSec ? `About ${durationSec} seconds long.` : '',
  ].filter(Boolean).join(' ');
}
