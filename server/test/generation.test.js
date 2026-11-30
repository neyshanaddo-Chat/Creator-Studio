import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, signedIn, testProvider, PNG } from './helpers.js';

const servers = [];
after(async () => { for (const s of servers) await s.close(); });
const start = async (opts) => { const s = await startServer(opts); servers.push(s); return s; };

const waitDone = async (c, id) => {
  for (let i = 0; i < 100; i++) {
    const g = (await c.get(`/api/generations/${id}`)).data;
    if (!['pending', 'processing'].includes(g.status)) return g;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('generation did not finish');
};

async function characterSetup(c) {
  const p = (await c.post('/api/projects', { name: 'Franchise', category: 'character-franchise' })).data;
  const ch = (await c.post('/api/characters', {
    projectId: p.id, name: 'Kai Ember', kind: 'human', description: 'Courier in a flooded megacity',
    appearance: { age: 'young adult', build: 'athletic', skin: 'deep brown skin', hairStyle: 'locs', hairColour: 'black', eyes: 'brown', markings: ['scar over eye'] },
    clothing: [{ slot: 'top', item: 'oversized hoodie', material: 'cotton', colour: '#111111' }, { slot: 'footwear', item: 'sneakers', material: 'rubber', colour: '#ffd400' }],
    equipment: [{ item: 'mechanical arm', material: 'carbon fibre', colour: '#9a9ea3', attachments: 'grapple' }],
    presentation: { layout: 'full-body-hero', pose: 'hands in pockets' },
    style: { styleId: 'classic-anime', substyleId: 'classic-anime--modern-clean' },
    palette: { paletteId: 'street-culture', colors: { primary: '#0b0b0b', secondary: '#ffd400', accent: '#ffffff', neutral: '#3a3a3a' } },
    lockedFeatures: ['yellow sneakers', 'scar over left eye'],
  })).data;
  return { p, ch };
}

test('no provider configured: generation is recorded as failed with a clear activation message (no fake output)', async () => {
  const srv = await start();
  const c = await signedIn(srv.base);
  const { ch } = await characterSetup(c);
  const res = await c.post(`/api/characters/${ch.id}/generate`, {});
  assert.equal(res.status, 202);
  assert.equal(res.data.status, 'failed');
  assert.equal(res.data.error.code, 'provider_not_configured');
  assert.match(res.data.error.message, /OPENAI_API_KEY|STABILITY_API_KEY/);
  assert.deepEqual(res.data.outputAssetIds, []);
  const hist = (await c.get(`/api/generations?subjectId=${ch.id}`)).data;
  assert.equal(hist.total, 1, 'the attempt still appears in generation history');
  assert.equal((await c.get('/api/assets')).data.total, 0, 'no asset was fabricated');

  const providers = (await c.get('/api/providers')).data.providers;
  assert.ok(providers.every((p) => p.configured === false));
  assert.ok(providers.find((p) => p.id === 'openai').missing.includes('OPENAI_API_KEY'));
});

test('character workflow: create, customise, select style, generate, save identity, variations, approve, export', async () => {
  const double = testProvider();
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [double] });
  const c = await signedIn(srv.base);
  const { p, ch } = await characterSetup(c);

  // Prompt compiles identity + style + palette deterministically
  const prompt = (await c.post(`/api/characters/${ch.id}/prompt`, {})).data;
  assert.match(prompt.prompt, /Kai Ember/);
  assert.match(prompt.prompt, /black \(#111111\) cotton oversized hoodie/);
  assert.match(prompt.prompt, /yellow sneakers/);
  assert.match(prompt.prompt, /Modern clean/);
  assert.match(prompt.prompt, /primary #0b0b0b/);

  // Generate (async job -> completed -> asset linked as artwork)
  const g = (await c.post(`/api/characters/${ch.id}/generate`, { count: 2, aspect: 'portrait' })).data;
  assert.equal(g.status, 'pending');
  const done = await waitDone(c, g.id);
  assert.equal(done.status, 'completed', JSON.stringify(done.error));
  assert.equal(done.outputAssetIds.length, 2);
  assert.equal(done.provider, 'test-double');
  const withArt = (await c.get(`/api/characters/${ch.id}`)).data;
  assert.equal(withArt.assets.artwork.length, 2);
  assert.equal(withArt.assets.artwork[0].workspace, 'character');
  assert.equal(withArt.assets.artwork[0].projectId, p.id);
  assert.equal(withArt.assets.artwork[0].metadata.generationId, g.id);

  // Identity versioning
  await c.patch(`/api/characters/${ch.id}`, { clothing: [...ch.clothing, { slot: 'outerwear', item: 'bomber jacket', material: 'nylon', colour: '#4b5320' }], saveVersion: true, changes: 'Added bomber' });
  const vs = (await c.get(`/api/characters/${ch.id}/versions`)).data;
  assert.equal(vs.length, 2);
  const diff = (await c.get(`/api/characters/${ch.id}/versions/compare?a=1&b=2`)).data;
  assert.ok(diff.changes.some((d) => d.path === 'clothing'));
  const restored = (await c.post(`/api/characters/${ch.id}/versions/1/restore`)).data;
  assert.equal(restored.clothing.length, 2);
  assert.equal(restored.currentVersion, 3);

  // Style transformation as a variation of an existing artwork (new version, original kept)
  const art = withArt.assets.artwork[0];
  const tg = (await c.post(`/api/characters/${ch.id}/generate`, { style: { styleId: 'graphic-novel' }, targetAssetId: art.id })).data;
  const tdone = await waitDone(c, tg.id);
  assert.equal(tdone.status, 'completed');
  const artAfter = (await c.get(`/api/assets/${art.id}`)).data;
  assert.equal(artAfter.currentVersion, 2);
  assert.equal(artAfter.versions[0].isVariation, true);
  assert.ok(double.calls.at(-1).prompt.includes('Graphic novel'));
  assert.ok(double.calls.at(-1).prompt.includes('yellow sneakers'), 'identity anchors kept through style change');

  // Approve -> used as reference for consistency in later generations
  await c.post(`/api/characters/${ch.id}/assets`, { assetId: art.id, role: 'approved' });
  assert.equal((await c.get(`/api/assets/${art.id}`)).data.approved, true);
  const g3 = (await c.post(`/api/characters/${ch.id}/generate`, {})).data;
  await waitDone(c, g3.id);
  assert.equal(double.calls.at(-1).task, 'image-edit');
  assert.equal(double.calls.at(-1).referenceImages.length, 1);

  // Duplicate identity (alternate costume)
  const alt = (await c.post(`/api/characters/${ch.id}/duplicate`, { name: 'Kai Ember (winter)' })).data;
  assert.equal(alt.assets.approved.length, 1);
  assert.equal((await c.get(`/api/characters?projectId=${p.id}`)).data.length, 2);

  // Backstory through text provider
  const w = (await c.post(`/api/characters/${ch.id}/write`, { field: 'history' })).data;
  const wd = await waitDone(c, w.id);
  assert.equal(wd.outputText, 'A drafted backstory.');
  assert.equal(wd.cost.amount, 0.0001);

  // Exports
  const sheet = await c.get(`/api/characters/${ch.id}/sheet.svg`);
  assert.match(sheet.data.toString(), /<svg[\s\S]*Kai Ember/);
  const json = (await c.post(`/api/characters/${ch.id}/export`, { format: 'json' })).data;
  const jsonFile = await c.get(json.downloadUrl);
  const parsed = Buffer.isBuffer(jsonFile.data) ? JSON.parse(jsonFile.data.toString()) : jsonFile.data;
  assert.equal(parsed.character.name, 'Kai Ember');
  assert.equal(parsed.format, 'creative-studio.character');
  const zip = (await c.post(`/api/characters/${ch.id}/export`, { format: 'zip' })).data;
  const zipFile = await c.get(zip.downloadUrl);
  assert.equal(zipFile.data.subarray(0, 4).toString('hex'), '504b0304');
  assert.ok(zipFile.data.includes(Buffer.from('identity.json')));
  const pz = (await c.post(`/api/projects/${p.id}/export`)).data;
  assert.equal(pz.format, 'zip');
  const imgExp = (await c.post(`/api/assets/${art.id}/export`, { format: 'png' })).data;
  assert.equal(imgExp.mime, 'image/png');
  assert.equal((await c.post(`/api/assets/${art.id}/export`, { format: 'webp' })).status, 400, 'server explains browser conversion');
  const up = (await c.upload(`/api/assets/${art.id}/export-upload?format=png`, PNG)).data;
  assert.equal(up.format, 'png');
  const recent = (await c.get('/api/exports')).data;
  assert.ok(recent.length >= 5);

  // Dashboard aggregates
  const dash = (await c.get('/api/dashboard')).data;
  assert.equal(dash.recentProjects[0].id, p.id);
  assert.ok(dash.generations.length >= 4);
  assert.ok(dash.recentExports.length >= 1);

  // Project duplicate carries characters and assets
  const copy = (await c.post(`/api/projects/${p.id}/duplicate`)).data;
  const copyDetail = (await c.get(`/api/projects/${copy.id}`)).data;
  assert.equal(copyDetail.characters.length, 2);
  assert.ok(copyDetail.assetCount >= 2);
  const copyChar = (await c.get(`/api/characters/${copyDetail.characters.find((x) => x.name === 'Kai Ember').id}`)).data;
  assert.ok(copyChar.assets.artwork.every((a) => a.projectId === copy.id), 'duplicated links point at the copy\'s assets');
});

test('provider failures are recorded with a clear message and can be retried', async () => {
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [testProvider({ fail: 'rate_limited' })] });
  const c = await signedIn(srv.base);
  const g = (await c.post('/api/generations', { workspace: 'image', task: 'text-to-image', prompt: 'A neon alley at night' })).data;
  const done = await waitDone(c, g.id);
  assert.equal(done.status, 'failed');
  assert.equal(done.error.code, 'rate_limited');
  assert.equal(done.error.retryable, true);
  const retry = (await c.post(`/api/generations/${g.id}/retry`)).data;
  assert.notEqual(retry.id, g.id);
  assert.equal((await waitDone(c, retry.id)).status, 'failed');
  assert.equal((await c.post('/api/generations', { workspace: 'image', task: 'text-to-image', prompt: 'x', providerId: 'nope' })).status, 400);
});

test('timeouts stop long generations', async () => {
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x', GENERATION_TIMEOUT_MS: '5000' }, providers: [{
    ...testProvider(), async run(req, { signal }) {
      await new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { code: 'timeout', message: 'Test double did not respond in time.' }))));
    },
  }] });
  const c = await signedIn(srv.base);
  const started = Date.now();
  const g = (await c.post('/api/generations', { workspace: 'image', task: 'text-to-image', prompt: 'slow one' })).data;
  for (;;) {
    const r = (await c.get(`/api/generations/${g.id}`)).data;
    if (r.status === 'failed') { assert.equal(r.error.code, 'timeout'); break; }
    if (Date.now() - started > 9000) assert.fail('no timeout');
    await new Promise((res) => setTimeout(res, 100));
  }
});

test('interrupted jobs are marked failed on restart', async () => {
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [testProvider({ delay: 10000 })] });
  const c = await signedIn(srv.base);
  const g = (await c.post('/api/generations', { workspace: 'image', task: 'text-to-image', prompt: 'never finishes' })).data;
  srv.services.generations.recoverInterrupted();
  const after = (await c.get(`/api/generations/${g.id}`)).data;
  assert.equal(after.status, 'failed');
  assert.equal(after.error.code, 'interrupted');
});

test('API credentials never reach the client or API responses', async () => {
  const srv = await start({ env: { OPENAI_API_KEY: 'sk-test-SECRET-VALUE', STABILITY_API_KEY: 'sk-stab-SECRET' } });
  const c = await signedIn(srv.base);
  const providers = await c.get('/api/providers');
  const body = JSON.stringify(providers.data);
  assert.ok(!body.includes('SECRET'));
  assert.equal(providers.data.providers.find((p) => p.id === 'openai').configured, true);
  const dash = JSON.stringify((await c.get('/api/dashboard')).data);
  assert.ok(!dash.includes('SECRET'));

  // Built client bundle must not reference server-side key names.
  const here = dirname(fileURLToPath(import.meta.url));
  const dist = join(here, '../../client/dist');
  if (existsSync(dist)) {
    const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    for (const f of walk(dist).filter((x) => /\.(js|html)$/.test(x))) {
      const text = readFileSync(f, 'utf8');
      assert.ok(!/sk-[A-Za-z0-9]{10,}|OPENAI_API_KEY=|ANTHROPIC_API_KEY=/.test(text), `secret-like string in ${f}`);
    }
  }
});

test('input validation on generation requests', async () => {
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [testProvider()] });
  const c = await signedIn(srv.base);
  assert.equal((await c.post('/api/generations', { workspace: 'nowhere', task: 'text-to-image', prompt: 'hello there' })).status, 400);
  assert.equal((await c.post('/api/generations', { workspace: 'image', task: 'text-to-image', prompt: '' })).status, 400);
  assert.equal((await c.post('/api/generations', { workspace: 'image', task: 'text-to-image', prompt: 'ok prompt', count: 50 })).status, 400);
  assert.equal((await c.post('/api/generations', { workspace: 'image', task: 'text-to-image', prompt: 'ok prompt', referenceAssetIds: ['ast_nope'] })).status, 404);
});
