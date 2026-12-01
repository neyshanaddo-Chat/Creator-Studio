import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedIn, testProvider, PNG, wav } from './helpers.js';
import { createZip } from '../src/lib/zip.js';
import {
  sanitizeSong, composeSong, songEvents, songToMidi, songSeconds, generatePattern, scalePitches, degreeToMidi, GENRES, musicPrompt, stepsPerBar,
} from '../../shared/music.js';

const servers = [];
const start = async (opts) => { const s = await startServer(opts); servers.push(s); return s; };
after(async () => { for (const s of servers) await s.close(); });
const waitDone = async (c, id) => {
  for (let i = 0; i < 100; i++) {
    const g = (await c.get(`/api/generations/${id}`)).data;
    if (!['pending', 'processing'].includes(g.status)) return g;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('generation did not finish');
};

test('music model: sanitising, theory generator, arrangement timing and MIDI', () => {
  const s = sanitizeSong({ bpm: 999, key: 'H', scale: 'lydian-ish', tracks: [{ kind: 'drums', patterns: [{ bars: 1, notes: [{ s: 0, p: 0 }, { s: 0, p: 0 }, { s: 40, p: 1 }, { s: 2, p: 99 }] }] }, { kind: 'audio', clip: { assetId: 'bad id!' } }], sections: [{ bars: 2, play: { nope: 'x' } }] });
  assert.equal(s.bpm, 220);
  assert.equal(s.key, 'A');
  assert.equal(s.scale, 'minor');
  assert.equal(s.tracks[0].patterns[0].notes.length, 2, 'duplicate and out-of-range notes are dropped');
  assert.equal(s.tracks[0].patterns[0].notes[1].p, 7, 'drum lanes are clamped');
  assert.equal(s.tracks[1].clip.assetId, null);
  assert.equal(s.sections[0].play[s.tracks[0].id], null);

  assert.deepEqual(scalePitches({ key: 'C', scale: 'major' }, 60, 72), [60, 62, 64, 65, 67, 69, 71, 72]);
  assert.equal(degreeToMidi({ key: 'A', scale: 'minor' }, 0, 3), 57);
  assert.equal(degreeToMidi({ key: 'A', scale: 'minor' }, 7, 3), 69);

  for (const genre of Object.keys(GENRES)) {
    const song = composeSong({ genre, mood: 'energetic', seed: 7 });
    assert.ok(song.bpm >= GENRES[genre].bpm[0] && song.bpm <= GENRES[genre].bpm[1], `${genre} tempo in range`);
    assert.equal(song.sections.length, 6);
    assert.ok(songEvents(song).length > 50, `${genre} has notes`);
    const scale = new Set(scalePitches(song, 0, 127).map((p) => p % 12));
    const pitched = song.tracks.filter((t) => t.kind === 'synth').flatMap((t) => t.patterns.flatMap((p) => p.notes));
    if (!GENRES[genre].power) assert.ok(pitched.every((n) => scale.has(n.p % 12)), `${genre} notes stay in key`);
  }
  assert.deepEqual(composeSong({ genre: 'trap', seed: 5 }).tracks.map((t) => t.patterns[0].notes), composeSong({ genre: 'trap', seed: 5 }).tracks.map((t) => t.patterns[0].notes), 'generator is deterministic');

  // A 2-bar pattern looping in a 3-bar section stops at the section end.
  const song = sanitizeSong({ bpm: 120, tracks: [{ id: 'k', kind: 'drums', patterns: [{ id: 'p', bars: 2, notes: [{ s: 0, p: 0 }, { s: 16, p: 0 }] }] }], sections: [{ bars: 3, play: { k: 'p' }, levels: { k: 0.5 } }] });
  const ev = songEvents(song);
  assert.deepEqual(ev.map((e) => e.time), [0, 2, 4]);
  assert.equal(ev[0].level, 0.5);
  assert.equal(songSeconds(song), 6);
  assert.equal(stepsPerBar(sanitizeSong({ timeSig: '3/4' })), 12);

  const midi = Buffer.from(songToMidi(composeSong({ genre: 'house', seed: 2 })));
  assert.equal(midi.subarray(0, 4).toString(), 'MThd');
  assert.equal(midi.readUInt16BE(8), 1, 'format 1');
  assert.equal(midi.readUInt16BE(10), 5, 'tempo track plus four instruments');
  assert.equal(midi.readUInt16BE(12), 480);
  assert.ok(midi.includes(Buffer.from([0xff, 0x51, 3])), 'tempo meta event');
  assert.ok(midi.includes(Buffer.from([0x99, 36])), 'kick on channel 10');

  const pat = generatePattern(song, 'melody', 9);
  assert.equal(pat.bars, 4);
  assert.match(musicPrompt(composeSong({ genre: 'jazz', seed: 1 }), { brief: 'Late night', instrumental: true }), /^Late night Jazz, .* BPM, .* Instrumental, no vocals\.$/);
});

test('music workflow: compose, edit, generate audio, export MIDI, mixdown and stems, restore', async () => {
  const double = testProvider();
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [double] });
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'Night Drive' })).data;
  const created = await c.post('/api/music', { projectId: p.id, name: 'Night Drive', song: composeSong({ genre: 'electronic', mood: 'dreamy', seed: 4 }) });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const a = created.data;
  assert.equal(a.type, 'music-project');
  assert.equal(a.workspace, 'music');
  assert.equal(a.metadata.bars, 36);

  // Edit: tempo and a regenerated bassline pattern.
  const song = a.current.source;
  song.bpm = 100;
  const bass = song.tracks.find((t) => t.name === 'Bass');
  bass.patterns.push({ ...generatePattern(song, 'bass', 99), name: 'Bass B' });
  song.sections[2].play[bass.id] = bass.patterns[1].id;
  const saved = await c.put(`/api/music/${a.id}`, { song, changes: 'Slower, new chorus bass' });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.currentVersion, 2);
  assert.equal(saved.data.metadata.bpm, 100);

  // Generate a complete track: the prompt is built from the song, the audio becomes an asset
  // and is added to the song as an audio track in a new version.
  const g = await c.post(`/api/music/${a.id}/generate`, { kind: 'music', brief: 'Neon city at 3am', durationSec: 30 });
  assert.equal(g.status, 202, JSON.stringify(g.data));
  const done = await waitDone(c, g.data.id);
  assert.equal(done.status, 'completed', JSON.stringify(done.error));
  assert.equal(done.task, 'music');
  const call = double.calls.at(-1);
  assert.match(call.prompt, /Neon city at 3am Electronic, dreamy mood/);
  assert.equal(call.options.durationSec, 30);
  const track = (await c.get(`/api/assets/${done.outputAssetIds.find((x) => x !== a.id)}`)).data;
  assert.equal(track.type, 'music');
  assert.equal(track.current.file.mime, 'audio/mpeg');
  const v3 = (await c.get(`/api/music/${a.id}`)).data;
  assert.equal(v3.currentVersion, 3);
  assert.equal(v3.current.source.tracks.at(-1).clip.assetId, track.id);

  // Sound effect and voiceover need a description or script.
  assert.equal((await c.post(`/api/music/${a.id}/generate`, { kind: 'voice', brief: '' })).status, 400);
  const sfx = await waitDone(c, (await c.post(`/api/music/${a.id}/generate`, { kind: 'sfx', brief: 'Car door slam in the rain', durationSec: 2 })).data.id);
  assert.equal(sfx.status, 'completed');
  assert.equal(double.calls.at(-1).task, 'audio');

  // Server exports: MIDI (all, one track) and JSON.
  const mid = await c.post(`/api/music/${a.id}/export`, { format: 'mid' });
  assert.equal(mid.status, 201, JSON.stringify(mid.data));
  assert.equal(mid.data.mime, 'audio/midi');
  const midBytes = (await c.get(mid.data.downloadUrl)).data;
  assert.equal(midBytes.subarray(0, 4).toString(), 'MThd');
  const one = await c.post(`/api/music/${a.id}/export`, { format: 'mid', trackId: bass.id });
  assert.match(one.data.name, /night-drive-bass\.mid/);
  assert.equal((await c.post(`/api/music/${a.id}/export`, { format: 'mid', trackId: v3.current.source.tracks.at(-1).id })).status, 404, 'audio tracks have no MIDI');
  assert.equal((await c.post(`/api/music/${a.id}/export`, { format: 'flac' })).status, 400);

  // Browser renders: WAV mixdown becomes a reusable music asset; re-rendering adds a version.
  const r1 = await c.upload(`/api/music/${a.id}/render-upload?format=wav`, wav());
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  assert.equal(r1.data.mime, 'audio/wav');
  const mix = (await c.get(`/api/assets/${r1.data.mixAssetId}`)).data;
  assert.equal(mix.type, 'music');
  assert.equal(mix.name, 'Night Drive (mix)');
  const r2 = await c.upload(`/api/music/${a.id}/render-upload?format=wav`, wav(882));
  assert.equal(r2.data.mixAssetId, mix.id);
  assert.equal((await c.get(`/api/assets/${mix.id}`)).data.currentVersion, 2);
  assert.equal((await c.upload(`/api/music/${a.id}/render-upload?format=wav`, PNG)).status, 400);
  const stems = await c.upload(`/api/music/${a.id}/render-upload?format=stems`, createZip([{ name: 'drums.wav', data: wav() }, { name: 'bass.wav', data: wav() }]));
  assert.equal(stems.status, 201, JSON.stringify(stems.data));
  assert.match(stems.data.name, /-stems\.zip$/);
  const history = (await c.get(`/api/exports?projectId=${p.id}`)).data.filter((e) => e.subjectType === 'music-project');
  assert.equal(history.length, 5);

  // Project bundle includes MIDI; the mixdown is usable from other workspaces' pickers.
  const bundle = await c.post(`/api/projects/${p.id}/export`);
  assert.match((await c.get(bundle.data.downloadUrl)).data.toString('latin1'), /music\/night-drive-.*\.mid/);
  const audioAssets = (await c.get(`/api/assets?projectId=${p.id}&type=music,audio`)).data.items;
  assert.ok(audioAssets.some((x) => x.id === mix.id));

  // Restore version 2: the generated track is removed from the song, the asset stays in the library.
  const restored = (await c.post(`/api/assets/${a.id}/versions/2/restore`)).data;
  assert.equal(restored.current.source.tracks.filter((t) => t.kind === 'audio').length, 0);
  assert.equal((await c.get(`/api/assets/${track.id}`)).status, 200);
});

test('music: providers not connected are reported honestly; ownership enforced', async () => {
  const srv = await start();
  const a = await signedIn(srv.base);
  const b = await signedIn(srv.base);
  const pa = (await a.post('/api/projects', { name: 'A' })).data;
  const pb = (await b.post('/api/projects', { name: 'B' })).data;
  const song = (await a.post('/api/music', { projectId: pa.id, name: 'Mine', song: composeSong({ genre: 'jazz' }) })).data;
  const g = (await a.post(`/api/music/${song.id}/generate`, { kind: 'music', brief: 'A jazz tune' })).data;
  assert.equal(g.status, 'failed');
  assert.equal(g.error.code, 'provider_not_configured');
  assert.match(g.error.message, /ELEVENLABS_API_KEY/);
  const providers = (await a.get('/api/providers')).data.providers;
  assert.ok(providers.find((p) => p.id === 'elevenlabs').models.some((m) => m.tasks.includes('voice')));

  for (const [m, path, body] of [['get', `/api/music/${song.id}`], ['put', `/api/music/${song.id}`, { song: {} }], ['post', `/api/music/${song.id}/export`, { format: 'mid' }], ['post', `/api/music/${song.id}/generate`, { kind: 'music' }]]) {
    assert.equal((await b[m](path, body)).status, 404, `${m} ${path}`);
  }
  assert.equal((await b.upload(`/api/music/${song.id}/render-upload?format=wav`, wav())).status, 404);
  // Audio tracks cannot point at someone else's file or at a non-audio asset.
  const img = (await a.upload(`/api/assets/upload?projectId=${pa.id}&name=Pic&type=image`, PNG)).data.asset;
  const withClip = { tracks: [{ kind: 'audio', clip: { assetId: img.id } }] };
  assert.equal((await a.post('/api/music', { projectId: pa.id, name: 'Bad', song: withClip })).status, 400);
  assert.equal((await b.post('/api/music', { projectId: pb.id, name: 'Steal', song: withClip })).status, 404);
});
