import { badRequest, notFound, now } from '../lib/util.js';
import { detectFileType } from '../lib/filetypes.js';
import { sanitizeSong, songToMidi, songSeconds, totalBars, musicPrompt, uid, GENRES } from '../../../shared/music.js';

const safeName = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'song';
const KINDS = {
  music: { task: 'music', outputType: 'music', label: 'Generated track' },
  sfx: { task: 'audio', outputType: 'audio', label: 'Sound effect' },
  voice: { task: 'voice', outputType: 'audio', label: 'Voiceover' },
};

/**
 * Music Studio projects. A song is an asset of type "music-project" whose versions hold the
 * editable arrangement (tracks, patterns, sections, mix). Audio is rendered in the browser with
 * Web Audio; mixdowns are uploaded back, stored as versions of a linked "music" asset and recorded
 * in export history. Complete tracks, sound effects and voiceovers come from audio providers.
 */
export function musicService(db, { assets, generations }) {
  const require = (ownerId, id) => {
    const a = assets.get(ownerId, id);
    if (a.type !== 'music-project') throw notFound('Song');
    return a;
  };
  const checkRefs = (ownerId, song) => {
    for (const t of song.tracks) {
      if (!t.clip?.assetId) continue;
      const a = assets.get(ownerId, t.clip.assetId);
      if (!a.current?.file?.mime?.startsWith('audio/') || a.current.file.mime === 'audio/midi') throw badRequest(`"${a.name}" is not an audio file.`);
    }
  };
  const meta = (song, prev = {}) => ({ ...prev, genre: song.genre, bpm: song.bpm, key: `${song.key} ${song.scale}`, bars: totalBars(song), seconds: Math.round(songSeconds(song)), tracks: song.tracks.length });
  const songOf = (a) => sanitizeSong(a.current?.source);

  const svc = {
    list(ownerId, { projectId } = {}) { return assets.list(ownerId, { projectId, type: 'music-project', limit: 200 }).items; },
    get: require,

    async create(ownerId, { projectId, name, song }) {
      const clean = sanitizeSong(song);
      checkRefs(ownerId, clean);
      const { asset } = await assets.create(ownerId, { projectId, type: 'music-project', name, workspace: 'music', source: clean, metadata: meta(clean), tags: [GENRES[clean.genre].name.toLowerCase()], changes: 'Created song' });
      return asset;
    },

    async save(ownerId, id, { song, changes }) {
      const a = require(ownerId, id);
      const clean = sanitizeSong(song);
      checkRefs(ownerId, clean);
      await assets.addVersion(ownerId, id, { source: clean, changes: changes || 'Edited song' });
      return assets.update(ownerId, id, { metadata: meta(clean, a.metadata) });
    },

    /**
     * Queues an audio generation: a complete track from the song's settings and brief, a sound
     * effect or a voiceover. Results become audio assets and are added to the song as audio tracks.
     */
    generate(ownerId, id, { kind = 'music', brief = '', durationSec, instrumental = true, voiceId, providerId, modelId }) {
      const a = require(ownerId, id);
      const song = songOf(a);
      const k = KINDS[kind];
      if (!k) throw badRequest('Generate music, sfx or voice.');
      if (kind !== 'music' && brief.trim().length < 3) throw badRequest(kind === 'voice' ? 'Write the script to read.' : 'Describe the sound.');
      const prompt = kind === 'music' ? musicPrompt(song, { brief, instrumental, durationSec }) : brief.trim();
      return generations.create(ownerId, {
        projectId: a.projectId, workspace: 'music', task: k.task, providerId, modelId, subjectType: 'music-project', subjectId: a.id,
        compiledPrompt: prompt,
        input: {
          purpose: 'music-attach', songId: a.id, kind, outputType: k.outputType, tags: ['music', kind],
          outputName: `${a.name} · ${k.label}${kind !== 'music' ? `: ${brief.trim().slice(0, 40)}` : ''}`,
          options: { durationSec: durationSec ?? (kind === 'music' ? Math.round(Math.min(600, songSeconds(song))) : undefined), instrumental, voiceId },
          timeoutMs: kind === 'music' ? 600000 : 120000,
        },
      });
    },

    /** Generation handler: adds each generated audio file to the song as an audio track (a new version). */
    async attachGenerated(ownerId, g, _result, outputIds) {
      if (!outputIds?.length) return [];
      const a = require(ownerId, g.input.songId);
      const song = songOf(a);
      for (const aid of outputIds) {
        const asset = assets.get(ownerId, aid);
        const t = { id: uid('trk'), name: asset.name.split(' · ').pop().slice(0, 60), kind: 'audio', volume: 0.9, reverb: 0, clip: { assetId: aid, offsetBars: 0, gain: 1 } };
        song.tracks.push(t);
      }
      const clean = sanitizeSong(song);
      await assets.addVersion(ownerId, a.id, { source: clean, changes: `Added ${g.input.kind === 'music' ? 'generated track' : g.input.kind === 'sfx' ? 'sound effect' : 'voiceover'} (${g.provider} ${g.model})`, generationId: g.id });
      assets.update(ownerId, a.id, { metadata: meta(clean, a.metadata) });
      return [a.id];
    },

    /** Server-side exports: MIDI (all tracks or one) and the editable JSON. */
    exportFiles(ownerId, id, { format = 'mid', trackId } = {}) {
      const a = require(ownerId, id);
      const song = songOf(a);
      const base = safeName(a.name);
      if (format === 'json') return { name: `${base}-song.json`, buffer: Buffer.from(JSON.stringify({ format: 'creative-studio.song', schemaVersion: 1, exportedAt: now(), name: a.name, version: a.currentVersion, song }, null, 2)) };
      if (format === 'mid') {
        const t = trackId ? song.tracks.find((x) => x.id === trackId) : null;
        if (trackId && (!t || t.kind === 'audio')) throw notFound('MIDI track');
        return { name: `${base}${t ? `-${safeName(t.name)}` : ''}.mid`, buffer: Buffer.from(songToMidi(song, { trackIds: t ? [t.id] : undefined })) };
      }
      throw badRequest('Server music exports: mid or json. WAV and stems are rendered in the browser.');
    },

    /**
     * Stores a browser-rendered mixdown (WAV) or stems (ZIP of WAVs). The mixdown also becomes a new
     * version of the song's linked "music" asset so other workspaces can use it.
     */
    async recordRender(ownerId, id, { format, buffer }) {
      const a = require(ownerId, id);
      const type = detectFileType(buffer);
      if (format === 'wav' && type.mime !== 'audio/wav') throw badRequest('A WAV mixdown was expected.');
      if (format === 'stems' && type.mime !== 'application/zip') throw badRequest('Stems must be a ZIP of WAV files.');
      let mixAssetId = null;
      if (format === 'wav') {
        const existing = a.metadata?.mixAssetId;
        let mix = null;
        try { mix = existing ? assets.get(ownerId, existing) : null; } catch { mix = null; }
        if (mix) await assets.addVersion(ownerId, mix.id, { buffer, originalName: 'mixdown.wav', changes: `Mixdown of song version ${a.currentVersion}` });
        else mix = (await assets.create(ownerId, { projectId: a.projectId, type: 'music', name: `${a.name} (mix)`, workspace: 'music', tags: ['music', 'mixdown'], metadata: { songId: a.id }, buffer, originalName: 'mixdown.wav', changes: `Mixdown of song version ${a.currentVersion}` })).asset;
        mixAssetId = mix.id;
        if (existing !== mix.id) assets.update(ownerId, a.id, { metadata: { ...a.metadata, mixAssetId: mix.id } });
      }
      return { name: `${safeName(a.name)}-v${a.currentVersion}${format === 'stems' ? '-stems.zip' : '.wav'}`, mixAssetId };
    },
  };
  return svc;
}
