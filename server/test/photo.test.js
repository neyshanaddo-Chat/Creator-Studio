import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedIn, testProvider, PNG, MP3 } from './helpers.js';
import { sanitizePhoto, newPhoto, cropForRatio, outputSize, applyAdjust, applyLook, defaultAdjust, layerFilter, isNeutral } from '../../shared/photo.js';
import { imageSize } from '../src/lib/imagesize.js';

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
/** The 1×1 test PNG with its header rewritten to a given size (enough for size detection). */
const pngOf = (w, h) => { const b = Buffer.from(PNG); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x02, 0x58, 0x03, 0x20, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xd9]);

test('photo model: sanitising, crop ratios, output size, looks and colour pipeline', () => {
  assert.deepEqual(imageSize(pngOf(1600, 1200)), { w: 1600, h: 1200 });
  assert.deepEqual(imageSize(JPEG), { w: 800, h: 600 });
  assert.equal(imageSize(MP3), null);

  const d = sanitizePhoto({
    canvas: { w: 1000, h: 500 }, layers: [
      { id: 'a', type: 'image', assetId: 'x', opacity: 4, blend: 'nope', mask: { enabled: true, strokes: [{ points: [1, 2, 3, 4], size: 9000 }, { points: [1] }], shapes: [{ type: 'ellipse', mode: 'erase', w: 10, h: 10 }] } },
      { id: 'a', type: 'text', text: 'dup id dropped' }, { type: 'bogus' },
    ],
    crop: { x: 900, y: 0, w: 400, h: 9999, rotate: 45, straighten: 99 }, look: 'nope',
  });
  assert.equal(d.layers.length, 2);
  assert.equal(d.layers[0].opacity, 1);
  assert.equal(d.layers[0].blend, 'source-over');
  assert.equal(d.layers[0].mask.strokes.length, 1, 'a stroke needs a point');
  assert.equal(d.layers[0].mask.strokes[0].size, 2000);
  assert.equal(d.layers[0].mask.shapes[0].mode, 'erase');
  assert.equal(d.layers[1].type, 'fill');
  assert.deepEqual([d.crop.x, d.crop.w, d.crop.h, d.crop.rotate, d.crop.straighten], [600, 400, 500, 0, 45], 'crop stays inside the canvas');
  assert.equal(d.look, 'none');

  const sq = cropForRatio(d, '1:1');
  assert.deepEqual([sq.x, sq.y, sq.w, sq.h], [250, 0, 500, 500]);
  const story = cropForRatio(d, '9:16');
  assert.equal(story.h, 500);
  assert.ok(Math.abs(story.w - 281.25) < 0.01);
  assert.deepEqual(outputSize({ ...d, crop: { ...sq, w: 500, h: 300, rotate: 90 } }), { w: 300, h: 500 });

  for (const n of [newPhoto({ assetId: 'img1', w: 1200, h: 800 }), newPhoto()]) assert.deepEqual(sanitizePhoto(n), n, 'stable under sanitising');
  assert.equal(newPhoto().background, '#ffffff');

  // Colour pipeline: neutral leaves pixels alone; exposure brightens; mono removes colour; warm shifts red/blue.
  const px = () => new Uint8ClampedArray([200, 100, 50, 255, 20, 40, 60, 255, 128, 128, 128, 255, 250, 250, 250, 255]);
  assert.ok(isNeutral(defaultAdjust()));
  assert.deepEqual([...applyAdjust(px(), 2, 2, defaultAdjust())], [...px()]);
  const bright = applyAdjust(px(), 2, 2, { ...defaultAdjust(), exposure: 1 });
  assert.ok(bright[4] > 20 && bright[8] > 128);
  const mono = applyAdjust(px(), 2, 2, applyLook(d, 'mono').adjust);
  assert.ok(Math.abs(mono[0] - mono[1]) <= 1 && Math.abs(mono[1] - mono[2]) <= 1, 'black and white');
  const warm = applyAdjust(px(), 2, 2, { ...defaultAdjust(), temperature: 100 });
  assert.ok(warm[8] > 128 && warm[10] < 128);
  assert.equal(layerFilter({ brightness: 100, contrast: 100, saturation: 100, hue: 0, blur: 0, grayscale: 0, sepia: 0, invert: 0 }), 'none');
  assert.equal(layerFilter({ brightness: 120, contrast: 100, saturation: 100, hue: 30, blur: 2, grayscale: 0, sepia: 0, invert: 0 }), 'brightness(120%) hue-rotate(30deg) blur(2px)');
});

test('photo workflow: edit from a library photo, layers, AI layer and AI edit, renders, exports, restore', async () => {
  const double = testProvider();
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [double] });
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'Shoot' })).data;
  const photo = (await c.upload(`/api/assets/upload?projectId=${p.id}&name=Beach&type=image`, pngOf(1600, 1200))).data.asset;
  const song = (await c.upload(`/api/assets/upload?projectId=${p.id}&name=Song&type=audio`, MP3)).data.asset;

  assert.equal((await c.post('/api/photos', { projectId: p.id, name: 'x', fromAssetId: song.id })).status, 400);
  assert.equal((await c.post('/api/photos', { projectId: p.id, name: 'x' })).status, 400);
  const created = await c.post('/api/photos', { projectId: p.id, fromAssetId: photo.id });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const a = created.data;
  assert.equal(a.type, 'photo-edit');
  assert.equal(a.workspace, 'image');
  assert.equal(a.name, 'Beach (edit)');
  assert.deepEqual([a.metadata.width, a.metadata.height, a.metadata.layers], [1600, 1200, 1]);
  let doc = a.current.source;
  assert.deepEqual(doc.canvas, { w: 1600, h: 1200 });
  assert.equal(doc.layers[0].assetId, photo.id);
  assert.deepEqual((await c.get(`/api/photos/image-size/${photo.id}`)).data, { w: 1600, h: 1200 });

  // Non-destructive edits: grade, crop square, add a masked text layer. The source photo is unchanged.
  doc = { ...applyLook(doc, 'film'), crop: cropForRatio(doc, '1:1') };
  doc.layers.push({ id: 'title', type: 'text', text: 'Summer', x: 300, y: 900, w: 1000, h: 200, mask: { enabled: true, shapes: [{ type: 'rect', x: 0, y: 0, w: 500, h: 200 }] } });
  const saved = await c.put(`/api/photos/${a.id}`, { photo: doc, changes: 'Film look, square crop, title' });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.deepEqual([saved.data.metadata.width, saved.data.metadata.height, saved.data.metadata.look], [1200, 1200, 'film']);
  assert.equal((await c.get(`/api/assets/${photo.id}`)).data.currentVersion, 1, 'the original photo is never changed');
  const bad = await c.put(`/api/photos/${a.id}`, { photo: { ...doc, layers: [{ type: 'image', assetId: song.id }] } });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error.message, /not a PNG, JPEG/);

  // AI layer: text-to-image at the output's aspect, fitted into the canvas above the selected layer.
  const lg = await waitDone(c, (await c.post(`/api/photos/${a.id}/generate`, { kind: 'layer', layerId: doc.layers[0].id, prompt: 'a red kite in the sky' })).data.id);
  assert.equal(lg.status, 'completed', JSON.stringify(lg.error));
  assert.equal(double.calls.at(-1).task, 'text-to-image');
  assert.equal(double.calls.at(-1).aspect, 'square');
  let cur = (await c.get(`/api/photos/${a.id}`)).data;
  assert.equal(cur.current.source.layers.length, 3);
  const kite = cur.current.source.layers[1];
  assert.equal(kite.type, 'image');
  assert.deepEqual([kite.x, kite.y, kite.w, kite.h], [200, 0, 1200, 1200], '1×1 result fitted and centred in a 1600×1200 canvas');
  assert.equal(cur.current.source.adjust.fade, 30, 'existing edits are kept');

  // AI edit of the photo: the photo goes to the provider as the reference; the result sits above the original.
  assert.equal((await c.post(`/api/photos/${a.id}/generate`, { kind: 'edit', layerId: 'title', prompt: 'remove the people' })).status, 400);
  const eg = await waitDone(c, (await c.post(`/api/photos/${a.id}/generate`, { kind: 'edit', layerId: doc.layers[0].id, prompt: 'remove the people in the background' })).data.id);
  assert.equal(eg.status, 'completed', JSON.stringify(eg.error));
  const ecall = double.calls.at(-1);
  assert.equal(ecall.task, 'image-edit');
  assert.equal(ecall.referenceImages.length, 1);
  assert.equal(ecall.aspect, 'landscape');
  assert.match(ecall.prompt, /^Edit this photo: remove the people in the background\. Keep everything else/);
  cur = (await c.get(`/api/photos/${a.id}`)).data;
  const L = cur.current.source.layers;
  assert.equal(L.length, 4);
  assert.equal(L[1].name, 'AI edit: remove the people in the background');
  assert.deepEqual([L[1].x, L[1].y, L[1].w, L[1].h], [0, 0, 1600, 1200]);
  assert.notEqual(L[1].assetId, photo.id);
  assert.equal(L[0].assetId, photo.id, 'the original stays underneath');
  assert.equal(cur.currentVersion, 4);
  assert.equal((await c.get(`/api/generations/${eg.id}`)).data.subjectId, a.id);

  // Browser renders become versions of one linked "(edited)" image; the type must match.
  assert.equal((await c.upload(`/api/photos/${a.id}/render-upload?format=jpeg`, pngOf(1200, 1200))).status, 400);
  assert.equal((await c.upload(`/api/photos/${a.id}/render-upload?format=tiff`, PNG)).status, 400);
  const r1 = await c.upload(`/api/photos/${a.id}/render-upload?format=png`, pngOf(1200, 1200));
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  const r2 = await c.upload(`/api/photos/${a.id}/render-upload?format=jpeg`, JPEG);
  assert.equal(r2.data.renderAssetId, r1.data.renderAssetId);
  const edited = (await c.get(`/api/assets/${r1.data.renderAssetId}`)).data;
  assert.equal(edited.name, 'Beach (edited)');
  assert.equal(edited.type, 'image');
  assert.equal(edited.currentVersion, 2);
  assert.equal(edited.current.file.mime, 'image/jpeg');
  assert.match(edited.current.changes, /Render of edit version 4 \(JPEG, 800×600\)/);

  const ex = await c.post(`/api/photos/${a.id}/export`, { format: 'json' });
  assert.equal(ex.status, 201);
  const json = (await c.get(ex.data.downloadUrl)).data;
  assert.equal(json.format, 'creative-studio.photo');
  assert.equal(json.photo.layers.length, 4);
  const hist = (await c.get('/api/exports', { projectId: p.id })).data;
  assert.ok((hist.items ?? hist).filter((e) => e.subjectId === a.id).length >= 3);

  // Restore version 2 (before AI): back to two layers.
  const rs = await c.post(`/api/assets/${a.id}/versions/2/restore`);
  assert.ok([200, 201].includes(rs.status), JSON.stringify(rs.data));
  cur = (await c.get(`/api/photos/${a.id}`)).data;
  assert.equal(cur.current.source.layers.length, 2);

  // Blank canvas, project bundle includes the edit.
  const blank = await c.post('/api/photos', { projectId: p.id, name: 'Poster', photo: newPhoto({ w: 1080, h: 1350 }) });
  assert.equal(blank.status, 201);
  assert.equal((await c.get('/api/photos', { projectId: p.id })).data.length, 2);
  assert.equal((await c.get('/api/catalog')).data.workspaces.find((w) => w.id === 'image').status, 'available');

  // Another user cannot read or edit it.
  const other = await signedIn(srv.base);
  assert.equal((await other.get(`/api/photos/${a.id}`)).status, 404);
  assert.equal((await other.post(`/api/photos/${a.id}/generate`, { kind: 'layer', prompt: 'anything at all' })).status, 404);
});

test('photo AI without a provider fails clearly and changes nothing', async () => {
  const srv = await start();
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'P' })).data;
  const a = (await c.post('/api/photos', { projectId: p.id, name: 'Blank', photo: newPhoto() })).data;
  const g = await waitDone(c, (await c.post(`/api/photos/${a.id}/generate`, { kind: 'layer', prompt: 'a mountain lake' })).data.id);
  assert.equal(g.status, 'failed');
  assert.equal(g.error.code, 'provider_not_configured');
  assert.equal((await c.get(`/api/photos/${a.id}`)).data.currentVersion, 1);
});
