import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedIn, testProvider, PNG, MP4, MP3, wav } from './helpers.js';
import {
  sanitizeVideo, timeline, videoDuration, frameLayers, textState, audioGain, toSrt, storyboardToTimeline, parseGeneratedStoryboard, newVideo, TEXT_PRESETS,
} from '../../shared/video.js';
import { runway } from '../src/providers/runway.js';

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
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(40)]);

test('video model: sanitising, timeline with transitions, frame layers, text animation, audio gain, captions', () => {
  const v = sanitizeVideo({
    aspect: '9:16', fps: 99, clips: [
      { kind: 'color', duration: 4 }, { kind: 'title', title: 'Hi', duration: 3, transition: { type: 'dissolve', duration: 1 } },
      { kind: 'color', duration: 2, transition: { type: 'slide-left', duration: 5 } }, { kind: 'bogus', duration: -2 },
    ],
    texts: [{ text: 'Hello', start: 1, duration: 2, animIn: 'typewriter', animOut: 'fade', animDur: 0.5 }, { text: 'Later', start: 0.2, duration: 1 }],
    audio: [{ assetId: 'a1', kind: 'music', start: 0, duration: 8, volume: 0.8, fadeIn: 2, duck: true }, { assetId: 'a2', kind: 'voice', start: 3, duration: 2 }],
  });
  assert.equal(v.fps, 30);
  assert.equal(v.clips[3].kind, 'color');
  assert.equal(v.clips[3].duration, 0.2);
  const tl = timeline(v);
  assert.deepEqual(tl.map((x) => [x.start, x.end]), [[0, 4], [3, 6], [5, 7], [7, 7.2]]);
  assert.equal(tl[2].trans, 1, 'transition is capped at half of the shorter clip');
  assert.equal(videoDuration(v), 7.2);

  // Dissolve: halfway through, the incoming clip is half visible; outside, one layer.
  assert.equal(frameLayers(v, 1).length, 1);
  const mid = frameLayers(v, 3.5);
  assert.equal(mid.length, 2);
  assert.ok(Math.abs(mid[1].opacity - 0.5) < 1e-9);
  const slide = frameLayers(v, 5.5);
  assert.ok(slide[0].tx < 0 && slide[1].tx > 0 && slide[1].tx < 1);

  const o = v.texts[0];
  assert.equal(textState(o, 0.5), null);
  assert.ok(textState(o, 1.1).chars < 5);
  assert.equal(textState(o, 2.2).chars, 5);
  assert.ok(textState(o, 2.9).opacity < 0.5);

  assert.equal(audioGain(v, v.audio[0], 1, {}), 0.4, 'fade-in halfway');
  assert.ok(Math.abs(audioGain(v, v.audio[0], 3.5, {}) - 0.8 * 0.35) < 1e-9, 'ducked under the voiceover');
  assert.equal(audioGain(v, v.audio[0], 9, {}), 0);

  assert.equal(toSrt(v), '1\n00:00:00,200 --> 00:00:01,200\nLater\n\n2\n00:00:01,000 --> 00:00:03,000\nHello\n');

  const sb = parseGeneratedStoryboard('```json\n{"scenes":[{"title":"Open","description":"Dawn over a city","shot":"wide","camera":"crane","duration":3,"voiceover":"It begins."},{"title":"Face","shot":"nope","duration":200}]}\n```');
  assert.equal(sb.length, 2);
  assert.equal(sb[1].shot, 'medium');
  assert.equal(sb[1].duration, 60);
  assert.throws(() => parseGeneratedStoryboard('no json here'), /valid storyboard JSON/);
  const built = storyboardToTimeline({ scenes: sb, clips: [{ kind: 'color', duration: 1 }] }, { titles: true });
  assert.equal(built.clips.length, 3, 'one clip per scene plus the free clip');
  assert.equal(built.clips[0].kind, 'title');
  assert.equal(built.clips[0].motion, 'pan-down', 'camera move maps to motion');
  assert.equal(built.scenes[0].clipId, built.clips[0].id);

  for (const t of ['blank', 'promo', 'social']) {
    const nv = newVideo({ template: t, aspect: '1:1' });
    assert.ok(videoDuration(nv) > 0, t);
    assert.deepEqual(sanitizeVideo(nv), nv, `${t} is stable under sanitising`);
  }
  assert.equal(TEXT_PRESETS['lower-third'].align, 'left');
});

test('video workflow: storyboard, frames, clips and voiceover generation, renders, exports, restore', async () => {
  const story = JSON.stringify({ scenes: [
    { title: 'Arrival', description: 'A courier on a rain-slick street at night', shot: 'wide', camera: 'tracking', duration: 4, voiceover: 'Every night, the city waits.' },
    { title: 'Package', description: 'Close on gloved hands holding a glowing parcel', shot: 'close-up', camera: 'dolly-in', duration: 3, voiceover: '' },
  ] });
  const double = testProvider({ text: () => story });
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [double] });
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'Courier' })).data;
  const brand = (await c.post('/api/brands', { projectId: p.id, name: 'Courier Co', guidelines: 'Tone: terse, noir.' })).data;
  const created = await c.post('/api/videos', { projectId: p.id, name: 'Night Run', video: { ...newVideo({ aspect: '16:9' }), brief: 'Noir teaser for a delivery app', brandId: brand.id } });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const a = created.data;
  assert.equal(a.type, 'video-project');
  assert.equal(a.workspace, 'video');

  // Storyboard from the brief (text provider), with the brand voice in the prompt.
  const sbg = await waitDone(c, (await c.post(`/api/videos/${a.id}/generate`, { kind: 'storyboard', sceneCount: 2, seconds: 7 })).data.id);
  assert.equal(sbg.status, 'completed', JSON.stringify(sbg.error));
  assert.match(double.calls.at(-1).prompt, /Noir teaser for a delivery app[\s\S]*2 scenes[\s\S]*terse, noir/);
  let v = (await c.get(`/api/videos/${a.id}`)).data;
  assert.equal(v.currentVersion, 2);
  assert.deepEqual(v.current.source.scenes.map((s) => s.title), ['Arrival', 'Package']);

  // Build the timeline from the storyboard and save.
  const doc = storyboardToTimeline(v.current.source, { titles: true, keep: false });
  const saved = await c.put(`/api/videos/${a.id}`, { video: doc, changes: 'Timeline from storyboard' });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.metadata.clips, 2);
  assert.equal(saved.data.metadata.seconds, 6.4);
  const [s1, s2] = doc.scenes;

  // Frame for scene 1 (image provider, wide aspect), then a clip from that frame (image-to-video).
  const fr = await waitDone(c, (await c.post(`/api/videos/${a.id}/generate`, { kind: 'frame', sceneId: s1.id })).data.id);
  assert.equal(fr.status, 'completed', JSON.stringify(fr.error));
  assert.equal(double.calls.at(-1).aspect, 'landscape');
  assert.match(double.calls.at(-1).prompt, /^Wide shot\. A courier on a rain-slick street/);
  v = (await c.get(`/api/videos/${a.id}`)).data;
  const frameId = v.current.source.scenes[0].assetId;
  assert.ok(frameId);
  assert.equal(v.current.source.clips[0].kind, 'media');
  assert.equal(v.current.source.clips[0].mediaType, 'image');

  const cl = await waitDone(c, (await c.post(`/api/videos/${a.id}/generate`, { kind: 'clip', sceneId: s1.id, durationSec: 5 })).data.id);
  assert.equal(cl.status, 'completed', JSON.stringify(cl.error));
  const call = double.calls.at(-1);
  assert.equal(call.task, 'video');
  assert.equal(call.referenceImages.length, 1, 'clip is generated from the scene frame');
  assert.equal(call.options.durationSec, 5);
  assert.match(call.prompt, /Camera: tracking/);
  v = (await c.get(`/api/videos/${a.id}`)).data;
  const clip0 = v.current.source.clips[0];
  assert.equal(clip0.mediaType, 'video');
  assert.equal(clip0.srcDuration, 5);
  assert.equal(clip0.duration, 4);
  const clipAsset = (await c.get(`/api/assets/${clip0.assetId}`)).data;
  assert.equal(clipAsset.type, 'video');
  assert.equal(clipAsset.current.file.mime, 'video/mp4');

  // Voiceover for scene 1 (voice provider) lands at the scene's start; scene 2 has no narration.
  assert.equal((await c.post(`/api/videos/${a.id}/generate`, { kind: 'voice', sceneId: s2.id })).status, 400);
  const vo = await waitDone(c, (await c.post(`/api/videos/${a.id}/generate`, { kind: 'voice', sceneId: s1.id })).data.id);
  assert.equal(vo.status, 'completed', JSON.stringify(vo.error));
  assert.equal(double.calls.at(-1).prompt, 'Every night, the city waits.');
  v = (await c.get(`/api/videos/${a.id}`)).data;
  assert.equal(v.current.source.audio[0].kind, 'voice');
  assert.equal(v.current.source.audio[0].start, 0.2);
  assert.equal(v.currentVersion, 6);

  // Music from the library with ducking; a non-audio asset is refused.
  const song = (await c.upload(`/api/assets/upload?projectId=${p.id}&name=Theme&type=music`, wav(4410))).data.asset;
  const withMusic = v.current.source;
  withMusic.audio.push({ kind: 'music', assetId: song.id, name: 'Theme', start: 0, volume: 0.7, fadeOut: 1, duck: true });
  withMusic.texts.push({ text: 'NIGHT RUN', start: 0.5, duration: 2, ...TEXT_PRESETS.title });
  assert.equal((await c.put(`/api/videos/${a.id}`, { video: withMusic })).status, 200);
  const bad = structuredClone(withMusic);
  bad.audio.push({ kind: 'sfx', assetId: frameId });
  assert.equal((await c.put(`/api/videos/${a.id}`, { video: bad })).status, 400);

  // Server exports.
  const sb = await c.post(`/api/videos/${a.id}/export`, { format: 'storyboard' });
  assert.equal(sb.status, 201, JSON.stringify(sb.data));
  const zip = (await c.get(sb.data.downloadUrl)).data;
  const zs = zip.toString('latin1');
  assert.ok(zs.includes('night-run-storyboard/storyboard.html') && zs.includes('night-run-storyboard/frames/01.png') && zs.includes('night-run-storyboard/scenes.csv'));
  assert.match(zs, /Every night, the city waits/);
  const srt = await c.post(`/api/videos/${a.id}/export`, { format: 'srt' });
  assert.equal(srt.status, 201, JSON.stringify(srt.data));
  assert.match((await c.get(srt.data.downloadUrl)).data.toString(), /00:00:00,500 --> 00:00:02,500\nNIGHT RUN/);
  const js = await c.post(`/api/videos/${a.id}/export`, { format: 'json' });
  assert.equal(js.status, 201);
  assert.equal((await c.post(`/api/videos/${a.id}/export`, { format: 'mp4' })).status, 400);

  // Browser renders: types are checked; MP4 and WebM become versions of one linked video asset.
  assert.equal((await c.upload(`/api/videos/${a.id}/render-upload?format=mp4`, PNG)).status, 400);
  const r1 = await c.upload(`/api/videos/${a.id}/render-upload?format=mp4`, MP4);
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  assert.match(r1.data.name, /^night-run-v7\.mp4$/);
  const r2 = await c.upload(`/api/videos/${a.id}/render-upload?format=webm`, WEBM);
  assert.equal(r2.data.renderAssetId, r1.data.renderAssetId);
  const render = (await c.get(`/api/assets/${r1.data.renderAssetId}`)).data;
  assert.equal(render.type, 'video');
  assert.equal(render.name, 'Night Run (render)');
  assert.equal(render.currentVersion, 2);
  const gif = await c.upload(`/api/videos/${a.id}/render-upload?format=gif`, GIF);
  assert.equal(gif.status, 201);
  assert.equal(gif.data.renderAssetId, null);
  const history = { items: (await c.get(`/api/exports?projectId=${p.id}&limit=50`)).data };
  assert.ok(['storyboard', 'srt', 'json', 'mp4', 'webm', 'gif'].every((f) => history.items.some((x) => x.format === f && x.subjectType === 'video-project')));

  // Byte ranges for seeking.
  const ranged = await c.get(`/api/assets/${song.id}/file`, { headers: { Range: 'bytes=0-11' } });
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get('content-range'), `bytes 0-11/${44 + 4410 * 2}`);
  assert.equal(ranged.data.length, 12);
  assert.equal(ranged.data.toString('ascii', 0, 4), 'RIFF');
  assert.equal((await c.get(`/api/assets/${song.id}/file`, { headers: { Range: 'bytes=99999-' } })).status, 416);

  // Project bundle includes the video document; restore goes back to the blank first version.
  const bundle = await c.post(`/api/projects/${p.id}/export`);
  assert.match((await c.get(bundle.data.downloadUrl)).data.toString('latin1'), /courier\/video\/night-run-/);
  assert.equal((await c.post(`/api/assets/${a.id}/versions/1/restore`)).status, 200);
  v = (await c.get(`/api/videos/${a.id}`)).data;
  assert.equal(v.current.source.scenes.length, 0);
});

test('video: bad model output, providers not connected, Runway request shape, ownership', async () => {
  const double = testProvider({ text: () => 'Sorry, I cannot do that.' });
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [double] });
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'P' })).data;
  const v = (await c.post('/api/videos', { projectId: p.id, name: 'Clip', video: { ...newVideo(), brief: 'A short brand film' } })).data;
  const g = await waitDone(c, (await c.post(`/api/videos/${v.id}/generate`, { kind: 'storyboard' })).data.id);
  assert.equal(g.status, 'failed');
  assert.equal(g.error.code, 'invalid_output');
  assert.equal((await c.get(`/api/videos/${v.id}`)).data.currentVersion, 1, 'nothing changed');
  assert.equal((await c.post(`/api/videos/${v.id}/generate`, { kind: 'frame', sceneId: 'nope' })).status, 404);

  // Real app without keys: a video clip request fails and names the setting.
  const real = await start();
  const r = await signedIn(real.base);
  const rp = (await r.post('/api/projects', { name: 'R' })).data;
  const doc = newVideo({ template: 'promo' });
  const rv = (await r.post('/api/videos', { projectId: rp.id, name: 'Promo', video: doc })).data;
  const clip = (await r.post(`/api/videos/${rv.id}/generate`, { kind: 'clip', sceneId: doc.scenes[0].id })).data;
  assert.equal(clip.status, 'failed');
  assert.equal(clip.error.code, 'provider_not_configured');
  assert.match(clip.error.message, /RUNWAY_API_KEY/);
  const providers = (await r.get('/api/providers')).data.providers;
  assert.ok(providers.find((x) => x.id === 'runway').models.some((m) => m.id === 'veo3.1'));

  // Runway adapter: text-to-video then polling, with the version header; no real network.
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ url: String(url), method: init.method ?? 'GET', headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
    if (String(url).endsWith('/v1/text_to_video') || String(url).endsWith('/v1/image_to_video')) return new Response(JSON.stringify({ id: 'task-1' }), { status: 200 });
    if (String(url).includes('/v1/tasks/')) return new Response(JSON.stringify({ id: 'task-1', status: 'SUCCEEDED', output: ['https://cdn.example/out.mp4'] }), { status: 200 });
    return new Response(MP4, { status: 200 });
  };
  runway.pollMs = 0;
  try {
    const out = await runway.run({ task: 'video', model: 'veo3.1', prompt: 'A lighthouse at dusk', aspect: '9:16', referenceImages: [], options: { durationSec: 5 } }, { env: { RUNWAY_API_KEY: 'k' } });
    assert.equal(out.video[0].mime, 'video/mp4');
    assert.equal(seen[0].url, 'https://api.dev.runwayml.com/v1/text_to_video');
    assert.equal(seen[0].headers['X-Runway-Version'], '2024-11-06');
    assert.equal(seen[0].headers.Authorization, 'Bearer k');
    assert.deepEqual(seen[0].body, { model: 'veo3.1', ratio: '1080:1920', duration: 4, promptText: 'A lighthouse at dusk' });
    assert.equal(seen[1].url, 'https://api.dev.runwayml.com/v1/tasks/task-1');
    seen.length = 0;
    await runway.run({ task: 'video', model: 'gen4.5', prompt: 'Push in', aspect: '1:1', referenceImages: [{ buffer: PNG, mime: 'image/png' }], options: { durationSec: 12 } }, { env: { RUNWAY_API_KEY: 'k' } });
    assert.equal(seen[0].url, 'https://api.dev.runwayml.com/v1/image_to_video');
    assert.equal(seen[0].body.ratio, '960:960');
    assert.equal(seen[0].body.duration, 10);
    assert.match(seen[0].body.promptImage[0].uri, /^data:image\/png;base64,/);
    await assert.rejects(runway.run({ task: 'video', model: 'gen4.5', prompt: 'x', aspect: '1:1', referenceImages: [], options: {} }, { env: { RUNWAY_API_KEY: 'k' } }), /supports 16:9, 9:16/);
  } finally { globalThis.fetch = realFetch; delete runway.pollMs; }

  // Ownership.
  const b = await signedIn(srv.base);
  for (const [m, path, body] of [['get', `/api/videos/${v.id}`], ['put', `/api/videos/${v.id}`, { video: {} }], ['post', `/api/videos/${v.id}/export`, { format: 'json' }], ['post', `/api/videos/${v.id}/generate`, { kind: 'storyboard' }]]) {
    assert.equal((await b[m](path, body)).status, 404, `${m} ${path}`);
  }
  assert.equal((await b.upload(`/api/videos/${v.id}/render-upload?format=mp4`, MP4)).status, 404);
  const img = (await c.upload(`/api/assets/upload?projectId=${p.id}&name=Pic&type=image`, PNG)).data.asset;
  const bp = (await b.post('/api/projects', { name: 'B' })).data;
  assert.equal((await b.post('/api/videos', { projectId: bp.id, name: 'Steal', video: { clips: [{ kind: 'media', assetId: img.id }] } })).status, 404);
  assert.equal((await c.post('/api/videos', { projectId: p.id, name: 'Bad', video: { audio: [{ assetId: img.id }] } })).status, 400);
  void MP3;
});
