import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, signedIn, PNG, PNG2 } from './helpers.js';
import { createServices } from '../src/app.js';

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.close(); });

test('auth: register, session, logout, login, wrong password', async () => {
  const c = client(srv.base);
  assert.equal((await c.get('/api/projects')).status, 401);
  const reg = await c.post('/api/auth/register', { email: 'owner@test.dev', name: 'Owner', password: 'long-password' });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.user.email, 'owner@test.dev');
  assert.equal(reg.data.user.password_hash, undefined);
  assert.equal((await c.get('/api/auth/me')).data.user.name, 'Owner');
  assert.equal((await c.post('/api/auth/register', { email: 'OWNER@test.dev', name: 'x', password: 'long-password' })).status, 409);
  await c.post('/api/auth/logout');
  assert.equal((await c.get('/api/auth/me')).data.user, null);
  assert.equal((await c.post('/api/auth/login', { email: 'owner@test.dev', password: 'nope-nope' })).status, 401);
  assert.equal((await c.post('/api/auth/login', { email: 'owner@test.dev', password: 'long-password' })).status, 200);
  assert.equal((await c.get('/api/auth/me')).data.user.email, 'owner@test.dev');
});

test('csrf: state-changing requests without the client header are rejected', async () => {
  const c = await signedIn(srv.base);
  const res = await c.rawFetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"x"}' });
  assert.equal(res.status, 403);
});

test('projects: create, retrieve, update, version history, compare, restore, duplicate', async () => {
  const c = await signedIn(srv.base);
  const created = await c.post('/api/projects', { name: 'Nightfall', description: 'Franchise pitch', category: 'character-franchise', workspaces: ['character'], brief: { goal: 'Pitch deck' } });
  assert.equal(created.status, 201);
  const id = created.data.id;
  assert.match(id, /^prj_/);
  const got = await c.get(`/api/projects/${id}`);
  assert.equal(got.data.name, 'Nightfall');
  assert.deepEqual(got.data.brief, { goal: 'Pitch deck' });

  await c.patch(`/api/projects/${id}`, { name: 'Nightfall Saga', brief: { audience: 'Teens' } });
  const updated = (await c.get(`/api/projects/${id}`)).data;
  assert.equal(updated.name, 'Nightfall Saga');
  assert.deepEqual(updated.brief, { goal: 'Pitch deck', audience: 'Teens' });

  const versions = (await c.get(`/api/projects/${id}/versions`)).data;
  assert.equal(versions.length, 2);
  const cmp = (await c.get(`/api/projects/${id}/versions/compare?a=1&b=2`)).data;
  assert.ok(cmp.changes.some((ch) => ch.path === 'name' && ch.from === 'Nightfall' && ch.to === 'Nightfall Saga'));

  const restored = (await c.post(`/api/projects/${id}/versions/1/restore`)).data;
  assert.equal(restored.name, 'Nightfall');
  assert.equal((await c.get(`/api/projects/${id}/versions`)).data.length, 3, 'restore adds a version instead of deleting history');

  assert.equal((await c.post('/api/projects', { name: 'Bad', workspaces: ['nope'] })).status, 400);
  assert.equal((await c.post('/api/projects', { description: 'no name' })).status, 400);
});

test('authorisation: one user cannot read or change another user\'s data', async () => {
  const a = await signedIn(srv.base);
  const b = await signedIn(srv.base);
  const p = (await a.post('/api/projects', { name: 'Private' })).data;
  const up = (await a.upload(`/api/assets/upload?name=secret&projectId=${p.id}`, PNG)).data.asset;
  const ch = (await a.post('/api/characters', { projectId: p.id, name: 'Hidden' })).data;
  for (const path of [`/api/projects/${p.id}`, `/api/assets/${up.id}`, `/api/assets/${up.id}/file`, `/api/characters/${ch.id}`, `/api/characters/${ch.id}/sheet.svg`]) {
    assert.equal((await b.get(path)).status, 404, path);
  }
  assert.equal((await b.patch(`/api/projects/${p.id}`, { name: 'pwned' })).status, 404);
  assert.equal((await b.post('/api/characters', { projectId: p.id, name: 'Intruder' })).status, 404);
  assert.equal((await b.upload(`/api/assets/upload?name=x&projectId=${p.id}`, PNG)).status, 404);
  assert.equal((await b.get('/api/projects')).data.total, 0);
  assert.equal((await b.get('/api/assets')).data.total, 0);
});

test('assets: upload validation, de-duplication, versions preserve originals, restore, compare, duplicate', async () => {
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'Assets' })).data;

  const bad = await c.upload(`/api/assets/upload?name=evil`, Buffer.from('MZ\x90\x00 not an image'));
  assert.equal(bad.status, 400);
  assert.match(bad.data.error.message, /not supported/);
  const svg = await c.upload(`/api/assets/upload?name=x`, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
  assert.equal(svg.status, 400);
  assert.equal((await c.upload('/api/assets/upload?name=empty', Buffer.alloc(0))).status, 400);

  const up = await c.upload(`/api/assets/upload?name=Hero%20ref&projectId=${p.id}&type=image&workspace=character&tags=ref,hero`, PNG);
  assert.equal(up.status, 201);
  const asset = up.data.asset;
  assert.equal(asset.current.file.mime, 'image/png');
  assert.deepEqual(asset.tags, ['ref', 'hero']);
  const dup = await c.upload(`/api/assets/upload?name=Again`, PNG);
  assert.equal(dup.data.duplicateFile, true, 'identical content is stored once');

  const v2 = await c.upload(`/api/assets/${asset.id}/versions?changes=Colour%20pass`, PNG2);
  assert.equal(v2.data.currentVersion, 2);
  const orig = await c.get(`/api/assets/${asset.id}/file?v=1`);
  assert.deepEqual(orig.data, PNG, 'version 1 bytes are preserved');
  assert.deepEqual((await c.get(`/api/assets/${asset.id}/file`)).data, PNG2);
  assert.equal(orig.headers.get('x-content-type-options'), 'nosniff');

  const cmp = (await c.get(`/api/assets/${asset.id}/compare?a=1&b=2`)).data;
  assert.equal(cmp.sameFile, false);
  const restored = (await c.post(`/api/assets/${asset.id}/versions/1/restore`)).data;
  assert.equal(restored.currentVersion, 3);
  assert.equal(restored.versions.length, 3);
  assert.deepEqual((await c.get(`/api/assets/${asset.id}/file`)).data, PNG);

  const fav = (await c.patch(`/api/assets/${asset.id}`, { favorite: true, approved: true })).data;
  assert.equal(fav.favorite, true);
  assert.equal((await c.get('/api/assets?favorite=1')).data.total, 1);
  assert.equal((await c.get('/api/assets?tag=hero')).data.total, 1);

  const copy = (await c.post(`/api/assets/${asset.id}/duplicate`, {})).data;
  assert.notEqual(copy.id, asset.id);
  assert.equal(copy.duplicatedFrom, asset.id);
  assert.deepEqual((await c.get(`/api/assets/${copy.id}/file`)).data, PNG);

  const src = (await c.post('/api/assets', { type: 'ui-component', name: 'Button', workspace: 'app', source: { kind: 'button', label: 'Go' } })).data;
  assert.deepEqual(src.current.source, { kind: 'button', label: 'Go' });
  const srcV2 = (await c.upload(`/api/assets/${src.id}/versions`, Buffer.from(JSON.stringify({ source: { kind: 'button', label: 'Start' }, changes: 'Label' })), { headers: { 'Content-Type': 'application/json' } })).data;
  assert.equal(srcV2.current.source.label, 'Start');
  assert.equal(srcV2.versions.find((v) => v.versionNumber === 1).source.label, 'Go');

  await c.del(`/api/assets/${copy.id}`);
  assert.equal((await c.get(`/api/assets/${copy.id}`)).status, 404);
});

test('assets are reusable across workspaces and projects', async () => {
  const c = await signedIn(srv.base);
  const p1 = (await c.post('/api/projects', { name: 'Brand' })).data;
  const p2 = (await c.post('/api/projects', { name: 'Campaign' })).data;
  const logo = (await c.upload(`/api/assets/upload?name=Logo&type=logo&projectId=${p1.id}&workspace=graphic`, PNG)).data.asset;
  const brand = (await c.post('/api/brands', { projectId: p1.id, name: 'Acme', colors: { primary: '#111111', accent: '#ff6a13' }, typography: { heading: 'Bebas Neue' }, logoAssetId: logo.id })).data;
  assert.equal(brand.logoAssetId, logo.id);
  const ch = (await c.post('/api/characters', { projectId: p1.id, name: 'Mascot' })).data;
  const linked = (await c.post(`/api/characters/${ch.id}/assets`, { assetId: logo.id, role: 'reference' })).data;
  assert.equal(linked.assets.reference[0].id, logo.id, 'graphic asset used as character reference');
  const reused = (await c.post(`/api/assets/${logo.id}/duplicate`, { projectId: p2.id })).data;
  assert.equal(reused.projectId, p2.id);
  assert.equal((await c.get(`/api/projects/${p1.id}`)).data.workspaces.includes('graphic'), true);
});

test('brands persist with version history and validate colours', async () => {
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'B' })).data;
  assert.equal((await c.post('/api/brands', { projectId: p.id, name: 'Bad', colors: { primary: 'red' } })).status, 400);
  const b = (await c.post('/api/brands', { projectId: p.id, name: 'Nova', colors: { primary: '#000000' }, guidelines: 'Use lots of space.' })).data;
  await c.patch(`/api/brands/${b.id}`, { colors: { primary: '#ffffff' }, saveVersion: true, changes: 'Invert' });
  const got = (await c.get(`/api/brands/${b.id}`)).data;
  assert.equal(got.colors.primary, '#ffffff');
  assert.equal(got.guidelines, 'Use lots of space.');
  const vs = (await c.get(`/api/brands/${b.id}/versions`)).data;
  assert.equal(vs.length, 2);
  const back = (await c.post(`/api/brands/${b.id}/versions/1/restore`)).data;
  assert.equal(back.colors.primary, '#000000');
});

test('style, palette and template libraries', async () => {
  const c = await signedIn(srv.base);
  const styles = (await c.get('/api/styles')).data;
  assert.equal(styles.filter((s) => s.builtIn).length, 20);
  const anime = styles.find((s) => s.id === 'classic-anime');
  assert.ok(anime.substyles.length >= 5);
  for (const f of ['visual', 'colour', 'linework', 'shading', 'lighting', 'texture', 'composition', 'typography', 'proportions', 'materials', 'background', 'animation']) assert.ok(anime.definition[f], f);

  const mix = (await c.post('/api/styles/resolve', { styleId: 'classic-anime', substyleId: 'classic-anime--dark', influences: [{ styleId: 'graffiti', weight: 0.6 }] })).data;
  assert.match(mix.name, /Dark \+ Graffiti/);
  assert.match(mix.definition.texture, /strong influence/);

  const custom = (await c.post('/api/styles', { name: 'My ink', definition: { visual: 'brush ink', linework: 'heavy' } })).data;
  assert.equal(custom.builtIn, false);
  assert.equal((await c.patch('/api/styles/classic-anime', { name: 'x' })).status, 403);
  assert.equal((await c.post('/api/styles', { name: 'Bad', definition: { colour: 5 } })).status, 400);

  const palettes = (await c.get('/api/palettes')).data;
  assert.equal(palettes.filter((p) => p.builtIn).length, 12);
  assert.equal((await c.post('/api/palettes', { name: 'Bad', colors: { primary: '#fff' } })).status, 400);
  const mine = (await c.post('/api/palettes', { name: 'Mine', colors: { primary: '#101010', secondary: '#202020', accent: '#ff0000', neutral: '#eeeeee' }, adjustments: { saturation: 10 } })).data;
  assert.equal(mine.colors.accent, '#ff0000');

  const tpls = (await c.get('/api/templates?workspace=character')).data;
  assert.ok(tpls.length >= 3);
});

test('data persists across a server restart', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'cs-persist-'));
  const s1 = createServices({ env: {}, dataDir: dir, log: () => {} });
  const { user } = await s1.auth.register({ email: 'p@test.dev', name: 'P', password: 'long-password' });
  const p = s1.projects.create(user.id, { name: 'Persisted' });
  const { asset } = await s1.assets.create(user.id, { projectId: p.id, type: 'image', name: 'Img', buffer: PNG });
  const ch = s1.identities.characters.create(user.id, p.id, { name: 'Kai', appearance: { hairStyle: 'braids' } });
  s1.db.close();
  const s2 = createServices({ env: {}, dataDir: dir, log: () => {} });
  assert.equal(s2.projects.require(user.id, p.id).name, 'Persisted');
  assert.equal(s2.identities.characters.get(user.id, ch.id).appearance.hairStyle, 'braids');
  const buf = await s2.assets.readCurrentBuffer(user.id, asset.id);
  assert.deepEqual(buf.buffer, PNG);
  s2.db.close();
});

test('database integrity: foreign keys enforced', async () => {
  const s = srv.services;
  assert.throws(() => s.db.prepare("INSERT INTO assets (id, owner_id, type, name, created_at, updated_at) VALUES ('x', 'missing-user', 'image', 'n', 't', 't')").run(), /FOREIGN KEY/);
});
