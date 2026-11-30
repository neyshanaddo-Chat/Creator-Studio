/**
 * Video Studio document model, shared by the server (validation, storyboard parsing, captions)
 * and the browser (preview, frame rendering, export).
 *
 * A video holds:
 *   storyboard  scenes with shot, camera, duration, a still frame, an optional video clip and voiceover text
 *   clips       the picture track: a sequence of media, colour or title clips; each clip's
 *               transition blends it in from the previous clip (overlapping by its duration)
 *   texts       text overlays with position, style and in/out animation
 *   audio       music, voiceover and sound clips placed on the timeline, with fades
 * Times are seconds.
 */

export const ASPECTS = {
  '16:9': { w: 1920, h: 1080, label: 'Landscape 16:9', image: 'landscape', video: '16:9' },
  '9:16': { w: 1080, h: 1920, label: 'Vertical 9:16', image: 'portrait', video: '9:16' },
  '1:1': { w: 1080, h: 1080, label: 'Square 1:1', image: 'square', video: '1:1' },
  '4:5': { w: 1080, h: 1350, label: 'Portrait 4:5', image: 'portrait', video: '9:16' },
};
export const FPS = [24, 25, 30];
export const TRANSITIONS = {
  cut: 'Cut', dissolve: 'Dissolve', fade: 'Fade through black', 'slide-left': 'Slide left', 'slide-up': 'Slide up',
  'wipe-left': 'Wipe left', 'wipe-down': 'Wipe down', zoom: 'Zoom', circle: 'Circle reveal',
};
export const MOTIONS = { none: 'Still', 'zoom-in': 'Slow zoom in', 'zoom-out': 'Slow zoom out', 'pan-left': 'Pan left', 'pan-right': 'Pan right', 'pan-up': 'Pan up', 'pan-down': 'Pan down' };
export const TEXT_IN = { none: 'None', fade: 'Fade', 'slide-up': 'Slide up', 'slide-left': 'Slide in', pop: 'Pop', typewriter: 'Typewriter', blur: 'Focus' };
export const TEXT_OUT = { none: 'None', fade: 'Fade', 'slide-down': 'Slide down', pop: 'Shrink' };
export const TEXT_PRESETS = {
  title: { label: 'Title', x: 0.5, y: 0.45, size: 0.11, weight: 800, align: 'center', box: '', animIn: 'pop', animOut: 'fade' },
  subtitle: { label: 'Subtitle', x: 0.5, y: 0.6, size: 0.05, weight: 500, align: 'center', box: '', animIn: 'fade', animOut: 'fade' },
  'lower-third': { label: 'Lower third', x: 0.06, y: 0.82, size: 0.05, weight: 700, align: 'left', box: '#000000', boxOpacity: 0.6, animIn: 'slide-left', animOut: 'fade' },
  caption: { label: 'Caption', x: 0.5, y: 0.9, size: 0.045, weight: 600, align: 'center', box: '#000000', boxOpacity: 0.55, animIn: 'none', animOut: 'none' },
  kinetic: { label: 'Kinetic', x: 0.5, y: 0.5, size: 0.09, weight: 900, align: 'center', box: '', animIn: 'typewriter', animOut: 'pop' },
};
export const SHOTS = { 'extreme-wide': 'Extreme wide', wide: 'Wide', medium: 'Medium', 'close-up': 'Close-up', 'extreme-close-up': 'Extreme close-up', overhead: 'Overhead', pov: 'Point of view', insert: 'Insert' };
export const CAMERAS = { static: 'Static', pan: 'Pan', tilt: 'Tilt', 'dolly-in': 'Dolly in', 'dolly-out': 'Dolly out', tracking: 'Tracking', handheld: 'Handheld', crane: 'Crane', orbit: 'Orbit' };
export const AUDIO_KINDS = { music: 'Music', voice: 'Voiceover', sfx: 'Sound effect' };
export const FONTS = ['Inter', 'Georgia', 'Arial', 'Impact', 'Courier New', 'Trebuchet MS'];

const clamp = (v, lo, hi, d = lo) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v, max = 200, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const pick = (v, obj, d) => (Object.hasOwn(obj, v) ? v : d);
const hex = (v, d = '#ffffff') => (/^#[0-9a-f]{6}$/i.test(v ?? '') ? v.toLowerCase() : d);
let counter = 0;
export const uid = (p = 'v') => `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const id = (v, p) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : uid(p));
const assetRef = (v) => (typeof v === 'string' && /^[\w-]{1,60}$/.test(v) ? v : null);
const r3 = (n) => Math.round(n * 1000) / 1000;

export function sanitizeScene(s = {}) {
  return {
    id: id(s.id, 'scn'), title: str(s.title, 80, 'Scene'), description: str(s.description, 1000), shot: pick(s.shot, SHOTS, 'medium'),
    camera: pick(s.camera, CAMERAS, 'static'), duration: r3(clamp(s.duration, 0.5, 60, 4)), assetId: assetRef(s.assetId), videoAssetId: assetRef(s.videoAssetId),
    voiceover: str(s.voiceover, 1000), notes: str(s.notes, 500), clipId: typeof s.clipId === 'string' ? s.clipId.slice(0, 40) : null,
  };
}

export function sanitizeClip(c = {}) {
  const kind = pick(c.kind, { media: 1, color: 1, title: 1 }, 'color');
  return {
    id: id(c.id, 'clp'), kind, name: str(c.name, 80, kind === 'media' ? 'Clip' : kind === 'title' ? 'Title card' : 'Colour'),
    assetId: kind === 'media' ? assetRef(c.assetId) : null, mediaType: kind === 'media' ? pick(c.mediaType, { image: 1, video: 1 }, 'image') : null,
    color: hex(c.color, '#101014'), title: kind === 'title' ? str(c.title, 200, 'Title') : '', titleColor: hex(c.titleColor, '#ffffff'),
    in: r3(clamp(c.in, 0, 36000, 0)), duration: r3(clamp(c.duration, 0.2, 600, 3)), srcDuration: c.srcDuration == null ? null : r3(clamp(c.srcDuration, 0.05, 36000, 1)),
    fit: pick(c.fit, { cover: 1, contain: 1 }, 'cover'), motion: pick(c.motion, MOTIONS, 'none'),
    transition: { type: pick(c.transition?.type, TRANSITIONS, 'cut'), duration: r3(clamp(c.transition?.duration, 0.1, 3, 0.6)) },
    volume: r3(clamp(c.volume, 0, 2, 1)), speed: r3(clamp(c.speed, 0.25, 4, 1)),
    adjust: { brightness: r3(clamp(c.adjust?.brightness, 0, 2, 1)), contrast: r3(clamp(c.adjust?.contrast, 0, 2, 1)), saturation: r3(clamp(c.adjust?.saturation, 0, 2, 1)) },
    sceneId: typeof c.sceneId === 'string' ? c.sceneId.slice(0, 40) : null,
  };
}

export function sanitizeText(t = {}) {
  return {
    id: id(t.id, 'txt'), text: str(t.text, 500, 'Text'), start: r3(clamp(t.start, 0, 36000, 0)), duration: r3(clamp(t.duration, 0.2, 600, 3)),
    x: r3(clamp(t.x, 0, 1, 0.5)), y: r3(clamp(t.y, 0, 1, 0.5)), size: r3(clamp(t.size, 0.015, 0.4, 0.07)), color: hex(t.color, '#ffffff'),
    font: FONTS.includes(t.font) ? t.font : (typeof t.font === 'string' && /^[\w ]{1,40}$/.test(t.font) ? t.font : 'Inter'),
    weight: [300, 400, 500, 600, 700, 800, 900].includes(t.weight) ? t.weight : 700, align: pick(t.align, { left: 1, center: 1, right: 1 }, 'center'),
    box: t.box ? hex(t.box, '#000000') : '', boxOpacity: r3(clamp(t.boxOpacity, 0, 1, 0.6)), shadow: t.shadow !== false,
    animIn: pick(t.animIn, TEXT_IN, 'fade'), animOut: pick(t.animOut, TEXT_OUT, 'fade'), animDur: r3(clamp(t.animDur, 0.1, 3, 0.5)),
  };
}

export function sanitizeAudio(a = {}) {
  return {
    id: id(a.id, 'aud'), kind: pick(a.kind, AUDIO_KINDS, 'music'), name: str(a.name, 80, 'Audio'), assetId: assetRef(a.assetId),
    start: r3(clamp(a.start, 0, 36000, 0)), in: r3(clamp(a.in, 0, 36000, 0)), duration: a.duration == null ? null : r3(clamp(a.duration, 0.1, 36000, 10)),
    volume: r3(clamp(a.volume, 0, 2, 1)), fadeIn: r3(clamp(a.fadeIn, 0, 30, 0)), fadeOut: r3(clamp(a.fadeOut, 0, 30, 0)),
    duck: a.duck === true, sceneId: typeof a.sceneId === 'string' ? a.sceneId.slice(0, 40) : null,
  };
}

export function sanitizeVideo(v = {}) {
  const arr = (x, max) => (Array.isArray(x) ? x.slice(0, max) : []);
  const uniq = (list) => { const seen = new Set(); return list.filter((x) => (seen.has(x.id) ? false : seen.add(x.id))); };
  return {
    aspect: pick(v.aspect, ASPECTS, '16:9'), fps: FPS.includes(v.fps) ? v.fps : 30, background: hex(v.background, '#000000'),
    brief: str(v.brief, 2000), brandId: typeof v.brandId === 'string' ? v.brandId.slice(0, 60) : null,
    scenes: uniq(arr(v.scenes, 100).map(sanitizeScene)), clips: uniq(arr(v.clips, 300).map(sanitizeClip)),
    texts: uniq(arr(v.texts, 300).map(sanitizeText)), audio: uniq(arr(v.audio, 100).map(sanitizeAudio)),
    master: { volume: r3(clamp(v.master?.volume, 0, 2, 1)), duckLevel: r3(clamp(v.master?.duckLevel, 0, 1, 0.35)) },
  };
}

/** Effective transition length into clip i (0 for the first clip or a cut). */
export function transitionLength(clips, i) {
  const c = clips[i];
  if (i === 0 || c.transition.type === 'cut') return 0;
  return Math.min(c.transition.duration, clips[i - 1].duration / 2, c.duration / 2);
}

/** Start and end of every clip on the picture track. */
export function timeline(v) {
  const out = [];
  let end = 0;
  v.clips.forEach((clip, i) => {
    const trans = transitionLength(v.clips, i);
    const start = Math.max(0, end - trans);
    out.push({ clip, index: i, start, end: start + clip.duration, trans });
    end = start + clip.duration;
  });
  return out;
}
export const videoDuration = (v) => { const t = timeline(v); return t.length ? t[t.length - 1].end : 0; };
export const sceneStart = (v, sceneId) => timeline(v).find((x) => x.clip.sceneId === sceneId)?.start ?? null;

const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
const c01 = (u) => Math.min(1, Math.max(0, u));

/** Ken Burns style motion: scale and offset (fractions of the frame) at progress u. */
export function motionAt(motion, u) {
  const e = ease(c01(u));
  switch (motion) {
    case 'zoom-in': return { scale: 1 + 0.15 * e, dx: 0, dy: 0 };
    case 'zoom-out': return { scale: 1.15 - 0.15 * e, dx: 0, dy: 0 };
    case 'pan-left': return { scale: 1.12, dx: 0.05 - 0.1 * e, dy: 0 };
    case 'pan-right': return { scale: 1.12, dx: -0.05 + 0.1 * e, dy: 0 };
    case 'pan-up': return { scale: 1.12, dx: 0, dy: 0.05 - 0.1 * e };
    case 'pan-down': return { scale: 1.12, dx: 0, dy: -0.05 + 0.1 * e };
    default: return { scale: 1, dx: 0, dy: 0 };
  }
}

/**
 * What the picture track shows at time t: one layer, or two during a transition. Each layer has
 * the source time to show (for video), opacity, translation and scale (fractions of the frame)
 * and an optional reveal mask for wipes.
 */
export function frameLayers(v, t) {
  const tl = timeline(v);
  const layers = [];
  for (const x of tl) {
    if (t < x.start || t >= x.end) continue;
    const local = t - x.start;
    const m = motionAt(x.clip.motion, local / x.clip.duration);
    layers.push({ clip: x.clip, sourceTime: x.clip.in + local * x.clip.speed, local, opacity: 1, tx: m.dx, ty: m.dy, scale: m.scale, mask: null, index: x.index, x });
  }
  if (layers.length === 2) {
    const [prev, cur] = layers;
    const p = c01(cur.local / cur.x.trans);
    const e = ease(p);
    switch (cur.clip.transition.type) {
      case 'dissolve': cur.opacity = e; break;
      case 'fade': prev.opacity = c01(1 - p * 2); cur.opacity = c01(p * 2 - 1); break;
      case 'slide-left': prev.tx -= e; cur.tx += 1 - e; break;
      case 'slide-up': prev.ty -= e; cur.ty += 1 - e; break;
      case 'wipe-left': cur.mask = { type: 'rect', x0: 1 - e, y0: 0, x1: 1, y1: 1 }; break;
      case 'wipe-down': cur.mask = { type: 'rect', x0: 0, y0: 0, x1: 1, y1: e }; break;
      case 'zoom': prev.scale *= 1 + e * 0.6; prev.opacity = 1 - e; cur.scale *= 0.7 + 0.3 * e; cur.opacity = e; break;
      case 'circle': cur.mask = { type: 'circle', r: e }; break;
      default: break;
    }
  }
  return layers;
}

/** Text overlay animation state at time t, or null when it is not on screen. */
export function textState(o, t) {
  if (t < o.start || t >= o.start + o.duration) return null;
  const d = Math.min(o.animDur, o.duration / 2);
  const pin = c01((t - o.start) / d);
  const pout = c01((o.start + o.duration - t) / d);
  const s = { opacity: 1, dx: 0, dy: 0, scale: 1, chars: o.text.length, blur: 0 };
  const ei = ease(pin);
  switch (o.animIn) {
    case 'fade': s.opacity *= ei; break;
    case 'slide-up': s.opacity *= ei; s.dy += (1 - ei) * 0.06; break;
    case 'slide-left': s.opacity *= ei; s.dx += (1 - ei) * 0.08; break;
    case 'pop': { const b = pin < 1 ? 1 + Math.sin(pin * Math.PI) * 0.12 : 1; s.scale *= (0.6 + 0.4 * ei) * b; s.opacity *= ei; break; }
    case 'typewriter': s.chars = Math.floor(o.text.length * c01((t - o.start) / Math.max(d * 2, Math.min(o.duration * 0.6, o.text.length * 0.05)))); break;
    case 'blur': s.blur = (1 - ei) * 12; s.opacity *= ei; break;
    default: break;
  }
  const eo = ease(pout);
  switch (o.animOut) {
    case 'fade': s.opacity *= eo; break;
    case 'slide-down': s.opacity *= eo; s.dy += (1 - eo) * 0.06; break;
    case 'pop': s.scale *= 0.6 + 0.4 * eo; s.opacity *= eo; break;
    default: break;
  }
  return s;
}

/** Gain of an audio clip at timeline time t (fades and ducking under voiceover), 0 outside it. lengths: file lengths for clips with no set duration. */
export function audioGain(v, a, t, lengths = {}) {
  const len = a.duration ?? lengths[a.id] ?? 0;
  if (t < a.start || t >= a.start + len) return 0;
  let g = a.volume;
  if (a.fadeIn > 0) g *= c01((t - a.start) / a.fadeIn);
  if (a.fadeOut > 0) g *= c01((a.start + len - t) / a.fadeOut);
  if (a.duck && v.audio.some((x) => x.kind === 'voice' && x.id !== a.id && t >= x.start && t < x.start + (x.duration ?? lengths[x.id] ?? 0))) g *= v.master.duckLevel;
  return g * v.master.volume;
}

/** Captions (SRT) from the text overlays, in time order. */
export function toSrt(v) {
  const ts = (s) => {
    const ms = Math.round(s * 1000);
    const p = (n, l = 2) => String(n).padStart(l, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  return [...v.texts].sort((a, b) => a.start - b.start).map((o, i) => `${i + 1}\n${ts(o.start)} --> ${ts(o.start + o.duration)}\n${o.text}\n`).join('\n');
}

/**
 * Builds the picture track from the storyboard: one clip per scene (its frame image or video, or
 * a title card), a scene-title overlay when asked, and (unless keep is false) keeps clips that
 * are not tied to a scene.
 */
export function storyboardToTimeline(v, { titles = false, transition = 'dissolve', keep = true } = {}) {
  const out = sanitizeVideo(v);
  const byScene = new Map(out.clips.filter((c) => c.sceneId).map((c) => [c.sceneId, c]));
  const clips = out.scenes.map((s, i) => {
    const old = byScene.get(s.id);
    const src = s.videoAssetId ?? s.assetId;
    const same = old?.assetId === src;
    const media = src ? { kind: 'media', assetId: src, mediaType: s.videoAssetId ? 'video' : 'image' } : { kind: 'title', title: s.title, color: '#101014' };
    const motion = { 'dolly-in': 'zoom-in', 'dolly-out': 'zoom-out', pan: 'pan-right', tracking: 'pan-left', tilt: 'pan-up', crane: 'pan-down' }[s.camera] ?? 'none';
    return sanitizeClip({ ...(old ?? {}), ...media, id: old?.id, name: s.title, duration: s.duration, sceneId: s.id,
      motion: old?.motion ?? motion, transition: old?.transition ?? { type: i === 0 ? 'cut' : transition, duration: 0.6 },
      in: same ? old.in : 0, srcDuration: same ? old.srcDuration : null });
  });
  for (const s of out.scenes) {
    const c = clips.find((x) => x.sceneId === s.id);
    s.clipId = c.id;
  }
  out.clips = [...clips, ...(keep ? out.clips.filter((c) => !c.sceneId || !out.scenes.some((s) => s.id === c.sceneId)) : [])];
  if (titles) {
    const tl = timeline(out);
    out.texts = out.texts.filter((t) => !t.id.startsWith('txt_scene_'));
    for (const s of out.scenes) {
      const x = tl.find((y) => y.clip.sceneId === s.id);
      if (x && (s.assetId || s.videoAssetId)) out.texts.push(sanitizeText({ ...TEXT_PRESETS['lower-third'], id: `txt_scene_${s.id}`.slice(0, 40), text: s.title, start: x.start + 0.3, duration: Math.max(1, x.clip.duration - 0.8) }));
    }
  }
  return sanitizeVideo(out);
}

/** Prompt for drafting a storyboard with a text model. */
export function storyboardPrompt({ brief, name, aspect, seconds, sceneCount, brand, existing }) {
  return [
    `Write a shot-by-shot storyboard for a video called "${name}".`,
    `Brief: ${brief || 'none given'}`,
    `Format: ${ASPECTS[aspect]?.label ?? aspect}, about ${seconds} seconds in total, ${sceneCount} scenes.`,
    brand ? `Brand: ${brand.name}${brand.visualStyle ? `. Visual style: ${String(brand.visualStyle).slice(0, 300)}` : ''}${brand.guidelines ? `. Guidelines: ${String(brand.guidelines).slice(0, 500)}` : ''}` : '',
    existing?.length ? `Existing scenes to improve on: ${existing.map((s) => `${s.title}: ${s.description}`).join(' | ').slice(0, 1500)}` : '',
    'Answer with JSON only, no prose and no code fences, in this shape:',
    '{"scenes":[{"title":"short scene title","description":"what the camera sees, as a visual prompt for an image or video model: subject, setting, lighting, mood","shot":"one of ' + Object.keys(SHOTS).join('|') + '","camera":"one of ' + Object.keys(CAMERAS).join('|') + '","duration":seconds,"voiceover":"narration for this scene or empty"}]}',
    'Durations must add up to roughly the total length. Keep descriptions under 60 words.',
  ].filter(Boolean).join('\n');
}

export function parseGeneratedStoryboard(text) {
  if (!text) throw new Error('The model returned no storyboard.');
  const s = String(text).replace(/^```(?:json)?\s*|\s*```\s*$/g, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  let j;
  try { j = JSON.parse(s.slice(a, b + 1)); } catch { throw new Error('The model did not return valid storyboard JSON.'); }
  const scenes = Array.isArray(j) ? j : j.scenes;
  if (!Array.isArray(scenes) || !scenes.length) throw new Error('The storyboard had no scenes.');
  return scenes.slice(0, 40).map((x) => sanitizeScene({ title: x.title, description: x.description, shot: x.shot, camera: x.camera, duration: x.duration, voiceover: x.voiceover }));
}

/** Prompt for a scene's frame image or clip. */
export function scenePrompt(scene, { brief, aspect, motion = false } = {}) {
  return [
    `${SHOTS[scene.shot]} shot. ${scene.description || scene.title}.`,
    motion ? `Camera: ${CAMERAS[scene.camera].toLowerCase()}.` : '',
    brief ? `Overall film: ${brief.slice(0, 400)}` : '',
    motion ? '' : `Cinematic still frame, ${ASPECTS[aspect]?.label ?? ''} composition, no text or captions.`,
  ].filter(Boolean).join(' ');
}

export function newVideo({ aspect = '16:9', brief = '', template = 'blank' } = {}) {
  const v = sanitizeVideo({ aspect, brief });
  if (template === 'promo') {
    v.scenes = [
      { title: 'Hook', description: 'Bold close-up of the product in dramatic light', shot: 'close-up', camera: 'dolly-in', duration: 3, voiceover: '' },
      { title: 'Problem', description: 'Person frustrated with the old way', shot: 'medium', camera: 'handheld', duration: 4 },
      { title: 'Solution', description: 'The product in use, clean bright setting', shot: 'medium', camera: 'tracking', duration: 5 },
      { title: 'Call to action', description: 'Logo on a clean background', shot: 'wide', camera: 'static', duration: 3 },
    ].map(sanitizeScene);
    Object.assign(v, storyboardToTimeline(v));
    v.texts = [sanitizeText({ ...TEXT_PRESETS.title, text: 'Your headline', start: 0.2, duration: 2.6 }), sanitizeText({ ...TEXT_PRESETS.subtitle, text: 'Available now', start: videoDuration(v) - 2.8, duration: 2.6 })];
    // The overlays carry the words on the first and last cards.
    v.clips[0].title = '';
    v.clips[v.clips.length - 1].title = '';
  } else if (template === 'social') {
    v.scenes = [
      { title: 'Hook', description: 'Eye-catching opening moment', shot: 'close-up', camera: 'handheld', duration: 2 },
      { title: 'Point one', description: 'First tip in action', shot: 'medium', camera: 'static', duration: 3 },
      { title: 'Point two', description: 'Second tip in action', shot: 'medium', camera: 'static', duration: 3 },
      { title: 'Follow', description: 'Creator smiling at camera', shot: 'close-up', camera: 'static', duration: 2 },
    ].map(sanitizeScene);
    Object.assign(v, storyboardToTimeline(v, { transition: 'slide-left' }));
    v.texts = v.scenes.map((s, i) => sanitizeText({ ...TEXT_PRESETS.kinetic, text: ['Wait for it', 'Tip 1', 'Tip 2', 'Follow for more'][i], start: timeline(v)[i].start + 0.1, duration: s.duration - 0.3, y: 0.3 }));
  } else {
    v.clips = [sanitizeClip({ kind: 'title', title: 'Untitled', duration: 3 })];
  }
  return sanitizeVideo(v);
}
