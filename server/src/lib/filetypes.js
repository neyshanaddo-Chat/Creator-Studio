import { badRequest } from './util.js';

const MB = 1024 * 1024;

/** Allowed upload formats, detected from file content (not the file name). */
const TYPES = [
  { mime: 'image/png', ext: 'png', kind: 'image', max: 40 * MB, test: (b) => hex(b, 0, 8) === '89504e470d0a1a0a' },
  { mime: 'image/jpeg', ext: 'jpg', kind: 'image', max: 40 * MB, test: (b) => hex(b, 0, 3) === 'ffd8ff' },
  { mime: 'image/gif', ext: 'gif', kind: 'image', max: 40 * MB, test: (b) => ascii(b, 0, 4) === 'GIF8' },
  { mime: 'image/webp', ext: 'webp', kind: 'image', max: 40 * MB, test: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP' },
  { mime: 'audio/wav', ext: 'wav', kind: 'audio', max: 500 * MB, test: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE' },
  { mime: 'audio/flac', ext: 'flac', kind: 'audio', max: 500 * MB, test: (b) => ascii(b, 0, 4) === 'fLaC' },
  { mime: 'audio/ogg', ext: 'ogg', kind: 'audio', max: 200 * MB, test: (b) => ascii(b, 0, 4) === 'OggS' },
  { mime: 'audio/mpeg', ext: 'mp3', kind: 'audio', max: 200 * MB, test: (b) => ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  { mime: 'audio/midi', ext: 'mid', kind: 'audio', max: 10 * MB, test: (b) => ascii(b, 0, 4) === 'MThd' },
  { mime: 'video/mp4', ext: 'mp4', kind: 'video', max: 2048 * MB, test: (b) => ascii(b, 4, 4) === 'ftyp' },
  { mime: 'video/webm', ext: 'webm', kind: 'video', max: 2048 * MB, test: (b) => hex(b, 0, 4) === '1a45dfa3' },
  { mime: 'application/pdf', ext: 'pdf', kind: 'document', max: 100 * MB, test: (b) => ascii(b, 0, 5) === '%PDF-' },
  { mime: 'font/woff2', ext: 'woff2', kind: 'font', max: 20 * MB, test: (b) => ascii(b, 0, 4) === 'wOF2' },
  { mime: 'font/woff', ext: 'woff', kind: 'font', max: 20 * MB, test: (b) => ascii(b, 0, 4) === 'wOFF' },
  { mime: 'font/otf', ext: 'otf', kind: 'font', max: 20 * MB, test: (b) => ascii(b, 0, 4) === 'OTTO' },
  { mime: 'font/ttf', ext: 'ttf', kind: 'font', max: 20 * MB, test: (b) => hex(b, 0, 4) === '00010000' },
  { mime: 'model/gltf-binary', ext: 'glb', kind: 'model', max: 500 * MB, test: (b) => ascii(b, 0, 4) === 'glTF' },
  { mime: 'application/zip', ext: 'zip', kind: 'archive', max: 1024 * MB, test: (b) => hex(b, 0, 4) === '504b0304' },
  { mime: 'image/svg+xml', ext: 'svg', kind: 'image', max: 5 * MB, test: (b) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text(b)) },
  { mime: 'application/x-subrip', ext: 'srt', kind: 'document', max: 10 * MB, test: (b) => /^\uFEFF?\d+\r?\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}/.test(text(b, 200)) },
  { mime: 'text/calendar', ext: 'ics', kind: 'document', max: 10 * MB, test: (b) => /^\uFEFF?BEGIN:VCALENDAR\r?\n/.test(text(b, 100)) },
  { mime: 'text/csv', ext: 'csv', kind: 'document', max: 50 * MB, test: (b) => /^\uFEFF?"?[\w ]{1,40}"?(,"?[\w ]{1,40}"?){2,60}\r?\n/.test(text(b, 4000)) },
  { mime: 'application/x-roblox-place', ext: 'rbxlx', kind: 'source', max: 200 * MB, test: (b) => /^\uFEFF?(<\?xml[^>]*>\s*)?<roblox[\s>]/.test(text(b, 300)) },
  { mime: 'application/json', ext: 'json', kind: 'source', max: 20 * MB, test: (b) => { try { JSON.parse(text(b, Infinity)); return true; } catch { return false; } } },
];

function hex(b, start, len) { return b.subarray(start, start + len).toString('hex'); }
function ascii(b, start, len) { return b.subarray(start, start + len).toString('latin1'); }
function text(b, len = 2048) { return b.subarray(0, Math.min(b.length, len)).toString('utf8'); }

export const MAX_UPLOAD_BYTES = 2048 * MB;

/** Detects the real file type and enforces its size limit. Throws a user-facing error otherwise. */
export function detectFileType(buffer) {
  if (!buffer || buffer.length === 0) throw badRequest('The file is empty.');
  const t = TYPES.find((x) => x.test(buffer));
  if (!t) throw badRequest('This file type is not supported. Supported: PNG, JPEG, WebP, GIF, SVG, WAV, MP3, FLAC, OGG, MIDI, MP4, WebM, PDF, fonts (TTF, OTF, WOFF), GLB, ZIP, JSON, SRT captions, CSV, iCalendar and Roblox place (.rbxlx) files.');
  if (buffer.length > t.max) throw badRequest(`This ${t.kind} file is ${(buffer.length / MB).toFixed(1)} MB; the limit is ${t.max / MB} MB.`);
  if (t.mime === 'image/svg+xml' && /<script|<foreignObject|\son\w+\s*=|javascript:/i.test(buffer.toString('utf8'))) {
    throw badRequest('SVG files with scripts or event handlers are not allowed.');
  }
  return { mime: t.mime, ext: t.ext, kind: t.kind };
}

/** Suggests an asset type from the detected kind. */
export function defaultAssetType(kind) {
  return { image: 'image', audio: 'audio', video: 'video', font: 'font', model: '3d', document: 'source', archive: 'source', source: 'source' }[kind] ?? 'source';
}

export const ASSET_TYPES = [
  'image', 'illustration', 'character', 'logo', 'font', 'audio', 'music', 'video', 'animation', 'icon',
  'template', 'ui-component', 'background', 'palette', 'texture', '3d', 'source', 'design', 'website', 'app-design', 'music-project', 'video-project', 'photo-edit', 'campaign', 'game-project',
];
