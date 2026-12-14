import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { startServer, signedIn, testProvider } from './helpers.js';
import {
  sanitizeGame, newGame, TEMPLATES, gameChecks, levelChecks, luauCheck, parseDesign, parseLevelOutput, parseScript, setTile, resizeRows,
  jumpReach, reachable, designDoc,
} from '../../shared/game.js';
import { createSim, stepSim, solveLevel } from '../../shared/gameRuntime.js';
import { buildParts, systemScripts, rojoFiles, placeXml, layout } from '../../shared/roblox.js';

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
/** Reads a stored (uncompressed) ZIP into { name: Buffer }. */
function unzip(buf) {
  const out = {};
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const size = buf.readUInt32LE(i + 18), nameLen = buf.readUInt16LE(i + 26), extra = buf.readUInt16LE(i + 28);
    const name = buf.subarray(i + 30, i + 30 + nameLen).toString('utf8');
    out[name] = buf.subarray(i + 30 + nameLen + extra, i + 30 + nameLen + extra + size);
    i += 30 + nameLen + extra + size;
  }
  return out;
}

test('game model: sanitising, level editing, reach and checks', () => {
  const g = sanitizeGame({ target: 'xbox', genre: 'nope', physics: { gravity: -5, jumpPower: 9999 }, theme: { preset: 'lava', sky: 'red', groundMaterial: 'Lava' },
    levels: [{ rows: ['..S..S..Q', '#########'], width: 9, height: 6 }], roblox: { scripts: [{ name: 'Config', source: 'x' }, { name: 'My script!', kind: 'weird' }, { name: 'Myscript' }] } });
  assert.equal(g.target, 'roblox');
  assert.equal(g.genre, 'obby');
  assert.equal(g.physics.gravity, 20);
  assert.equal(g.physics.jumpPower, 200);
  assert.equal(g.theme.sky, '#2b1d2f', 'invalid colours fall back to the preset');
  assert.equal(g.theme.groundMaterial, 'Slate');
  const rows = g.levels[0].rows;
  assert.equal(rows.length, 6);
  assert.ok(rows.every((r) => r.length === 9));
  assert.equal(rows.join('').split('S').length - 1, 1, 'only one spawn is kept');
  assert.ok(!rows.join('').includes('Q'), 'unknown tiles are cleared');
  assert.deepEqual(g.roblox.scripts.map((s) => [s.name, s.kind]), [['Config2', 'server'], ['Myscript', 'server'], ['Myscript2', 'server']], 'names are unique and never shadow generated scripts');
  assert.equal(g.roblox.systems.saveData, false);
  assert.equal(g.roblox.systems.hud, true);
  const obby = newGame('roblox-obby');
  assert.deepEqual(sanitizeGame(obby), obby, 'stable under sanitising');

  // Editing helpers.
  let r = ['....', '.S..', '####'];
  r = setTile(r, 3, 1, 'S');
  assert.deepEqual(r, ['....', '...S', '####'], 'placing a spawn moves it');
  const grown = resizeRows(['ab......', 'cd......', '........', '........', '........', '########'], 10, 7);
  assert.equal(grown.length, 7);
  assert.equal(grown[0], '..........', 'grows upwards');
  assert.equal(grown[1], 'ab........', 'and to the right');
  assert.deepEqual(resizeRows(grown, 8, 6), ['ab......', 'cd......', '........', '........', '........', '########'], 'shrinks from the top and the right');

  // Reach from Roblox default physics: 50 jump power and 196.2 gravity jump about 6.4 studs.
  const reach = jumpReach(g.physics.gravity === 20 ? sanitizeGame({}).physics : g.physics);
  assert.equal(reach.up, 1);
  assert.equal(reach.gap, 2);
  const P = sanitizeGame({}).physics;
  const wall = ['........', '........', '........', '........', '.S...G..', '....####', '....####', '########'];
  assert.ok(levelChecks({ id: 'a', name: 'A', rows: wall }, P).some((c) => /out of reach/.test(c.message)), 'a 2-tile wall is too high');
  const step = ['........', '........', '........', '........', '.S...G..', '....####', '########', '########'];
  assert.deepEqual(levelChecks({ id: 'a', name: 'A', rows: step }, P), [], 'a 1-tile step is fine');
  assert.ok(reachable(step, P).seen.has('5,4'));
  assert.match(levelChecks({ id: 'a', name: 'A', rows: ['....', '....', '....', '####'] }, P).map((c) => c.message).join(), /no spawn.*no goal/);

  // Every template is valid and passes its own checks.
  for (const t of Object.keys(TEMPLATES)) {
    const game = newGame(t);
    assert.deepEqual(gameChecks(game).filter((c) => c.severity !== 'info'), [], t);
  }
  assert.match(designDoc(newGame('roblox-obby'), 'x'), /## Core loop[\s\S]*### 1\. Stage 1/);
});

test('luau syntax check', () => {
  const ok = [
    'local x = if a then 1 else 2\nif x then print(x) else print(1) end',
    'function f()\n  for i = 1, 3 do print(i) end\n  while true do task.wait() end\n  repeat x() until y\nend',
    '--[[ if ]] local s = [==[ end ]==] .. "end" .. `{if}`',
    'local t = { a = function() return 1 end, b = (2) }',
    'return if a then b elseif c then d else e',
  ];
  for (const src of ok) assert.ok(luauCheck(src).ok, `${src}: ${luauCheck(src).errors}`);
  const bad = [
    ['function f()\n  if a then\n  end', /"function" on line 1/],
    ['local s = "abc', /Unfinished string/],
    ['local t = {a = (1}', /Unexpected "}"/],
    ['end', /Unexpected "end"/],
    ['until x', /without "repeat"/],
    ['for i = 1, 3 print(i) end', /Unexpected "end"|missing its "do"/],
  ];
  for (const [src, re] of bad) assert.match(luauCheck(src).errors.join(' '), re, src);
  // Every generated system script passes, in every configuration.
  for (const t of Object.keys(TEMPLATES)) {
    const g = newGame(t);
    for (const on of [true, false]) {
      for (const k of Object.keys(g.roblox.systems)) g.roblox.systems[k] = on;
      for (const s of systemScripts(g)) assert.ok(luauCheck(s.source).ok, `${t} ${s.name}: ${luauCheck(s.source).errors}`);
    }
  }
});

test('runtime: physics, pickups, hazards, checkpoints, and every template level can be finished', () => {
  const g = sanitizeGame({ target: 'web', web: { lives: 2 }, levels: [{ rows: ['..........', '..........', '..........', '.S.oC.^.G.', '##########'] }] });
  const sim = createSim(g, 0);
  stepSim(sim, 0.5, {});
  assert.ok(sim.player.onGround, 'falls onto the floor');
  const y0 = sim.player.y;
  stepSim(sim, 0.12, { jump: true });
  assert.ok(sim.player.y < y0 - 3, 'jumps');
  stepSim(sim, 1, {});
  for (let i = 0; i < 30 && sim.state === 'playing'; i++) stepSim(sim, 0.1, { right: true });
  assert.equal(sim.coins, 1, 'collects the coin');
  assert.equal(sim.state, 'dead', 'runs into the hazard');
  assert.equal(sim.lives, 1);
  stepSim(sim, 1.2, {});
  assert.equal(sim.state, 'playing');
  assert.equal(Math.floor(sim.player.x / 4), 4, 'respawns at the checkpoint');

  for (const t of Object.keys(TEMPLATES)) {
    const game = newGame(t);
    game.levels.forEach((_, i) => assert.ok(solveLevel(game, i).solved, `${t} level ${i + 1} can be finished`));
  }
  const blocked = newGame('blank');
  blocked.levels[0].rows = blocked.levels[0].rows.map((r, y) => (y >= 6 && y <= 9 ? `${r.slice(0, 20)}#${r.slice(21)}` : r));
  assert.equal(solveLevel(blocked, 0, { maxSteps: 150 }).solved, false, 'a level walled off is not finished');
});

test('roblox build: parts, layout, project files and place file', () => {
  const g = newGame('roblox-obby');
  const L = layout(g);
  assert.equal(L[1].offsetX, L[0].W * 4 + 40);
  assert.equal(L[1].startStage, 1 + L[0].checkpoints.length);
  const parts = buildParts(g);
  const tagged = (tag) => parts.filter((p) => p.tags.includes(tag));
  assert.equal(tagged('Spawn').length, 2);
  assert.equal(parts.filter((p) => p.className === 'SpawnLocation').length, 1, 'only the first level has the SpawnLocation');
  assert.equal(tagged('Goal').length, 2);
  assert.equal(tagged('Coin').length, g.levels.reduce((n, l) => n + l.rows.join('').split('o').length - 1, 0));
  assert.ok(parts.filter((p) => p.name === 'Ground').length < 30, 'ground cells are merged into a few parts');
  const ground = parts.filter((p) => p.name === 'Ground' && p.level === 0);
  const groundArea = ground.reduce((n, p) => n + (p.size[0] * p.size[1]) / 16, 0);
  assert.equal(groundArea, g.levels[0].rows.join('').split('#').length - 1, 'merged parts cover exactly the ground tiles');
  const enemy = tagged('Enemy')[0];
  assert.ok(enemy.attributes.MinX < enemy.position[0] && enemy.attributes.MaxX > enemy.position[0]);

  const files = Object.fromEntries(rojoFiles(g, { name: 'Obby' }).map((f) => [f.name, f.data]));
  const project = JSON.parse(files['default.project.json']);
  assert.equal(project.tree.Workspace.$properties.Gravity, 196.2);
  assert.equal(project.tree.StarterPlayer.$properties.CharacterUseJumpPower, true);
  assert.ok(files['src/server/Checkpoints.server.luau'] && files['src/client/Hud.client.luau'] && files['src/shared/Config.luau']);
  assert.ok(!files['src/server/PlayerData.server.luau'].includes('GetDataStore("PlayerData_v1")') || g.roblox.systems.saveData === false);
  assert.match(files['src/shared/Config.luau'], /LevelStartStages = \{ 0, \d+ \}/);
  const map = JSON.parse(files['src/map/Map.model.json']);
  assert.equal(map.Children.length, 2);
  const coin = map.Children[0].Children.find((c) => c.Name === 'Coin');
  assert.deepEqual(coin.Properties.Tags, ['Coin']);
  assert.equal(coin.Properties.Shape, 'Ball');

  const xml = placeXml(g, { name: 'Obby' });
  assert.match(xml, /^<roblox version="4">/);
  assert.equal((xml.match(/<Item class="Script"/g) ?? []).length, systemScripts(g).filter((s) => s.kind === 'server').length);
  assert.match(xml, /<BinaryString name="Tags">Q29pbg==<\/BinaryString>/, 'tags are base64 of the tag names');

  // When Rojo is installed (ROJO_BIN), the project must build, and Rojo's place must match ours.
  if (process.env.ROJO_BIN) {
    const dir = mkdtempSync(join(tmpdir(), 'cs-rojo-'));
    for (const [name, data] of Object.entries(files)) { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), data); }
    execFileSync(process.env.ROJO_BIN, ['build', join(dir, 'default.project.json'), '-o', join(dir, 'rojo.rbxlx')]);
    const theirs = readFileSync(join(dir, 'rojo.rbxlx'), 'utf8');
    const count = (s, re) => (s.match(re) ?? []).length;
    assert.equal(count(xml, /<Item /g), count(theirs, /<Item /g), 'same number of instances as Rojo builds');
    assert.equal(count(xml, /name="Tags"/g), count(theirs, /name="Tags"/g));
  }
});

test('game workflow: create, edit, generate design/level/script/icon, exports', async () => {
  const design = JSON.stringify({
    title: 'Sky Hop', pitch: 'Hop between clouds.', design: { coreLoop: 'Jump and collect.', controls: 'WASD' },
    levels: [{ name: 'Clouds', rows: ['....................', '....................', '....................', '.S.o.......o.....G..', '####################', '####################'] }],
  });
  const script = JSON.stringify({ name: 'DoubleCoins', description: 'Doubles coins on weekends.', source: 'local Players = game:GetService("Players")\nPlayers.PlayerAdded:Connect(function(player)\n\tprint(player.Name)\nend)\n' });
  const level = JSON.stringify({ name: 'Bonus', rows: ['..........', '..........', '..........', '.S......G.', '##########', '##########'] });
  const answers = { design, script, level };
  const double = testProvider({ text: (req) => (/Write a Roblox/.test(req.prompt) ? answers.script : /Draw one new level/.test(req.prompt) ? answers.level : answers.design) });
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [double] });
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'Games' })).data;
  const created = await c.post('/api/games', { projectId: p.id, name: 'Lava obby', game: newGame('roblox-obby') });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const id = created.data.id;
  assert.equal(created.data.type, 'game-project');
  assert.equal(created.data.metadata.levels, 2);
  assert.ok((await c.get('/api/catalog')).data.workspaces.some((w) => w.id === 'game' && w.status === 'available'));

  // Edit: add a coin and save a version.
  let doc = (await c.get(`/api/games/${id}`)).data.current.source;
  doc.levels[0].rows = setTile(doc.levels[0].rows, 3, 3, 'o');
  const saved = await c.put(`/api/games/${id}`, { game: doc, changes: 'Added a coin' });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.currentVersion, 2);
  const built = (await c.get(`/api/games/${id}/build`)).data;
  assert.ok(built.parts > 20);
  assert.ok(built.scripts.some((s) => s.name === 'Checkpoints'));

  // AI: design (adds a level), level, script (checked), icon.
  let g = await waitDone(c, (await c.post(`/api/games/${id}/generate`, { kind: 'design', brief: 'A cloud hopping obby for kids', levels: 1 })).data.id);
  assert.equal(g.status, 'completed', JSON.stringify(g.error));
  doc = (await c.get(`/api/games/${id}`)).data.current.source;
  assert.equal(doc.levels.length, 3);
  assert.equal(doc.levels[2].name, 'Clouds');
  assert.equal(doc.title, 'Lava Leap Obby', 'an existing title is kept');
  assert.match(double.calls.at(-1).prompt, /A normal jump rises 1 tile/);
  g = await waitDone(c, (await c.post(`/api/games/${id}/generate`, { kind: 'level', brief: 'A short bonus level' })).data.id);
  assert.equal(g.status, 'completed', JSON.stringify(g.error));
  g = await waitDone(c, (await c.post(`/api/games/${id}/generate`, { kind: 'script', scriptKind: 'server', brief: 'Print each player who joins' })).data.id);
  assert.equal(g.status, 'completed', JSON.stringify(g.error));
  doc = (await c.get(`/api/games/${id}`)).data.current.source;
  assert.equal(doc.levels.length, 4);
  assert.deepEqual(doc.roblox.scripts.map((s) => [s.name, s.kind]), [['DoubleCoins', 'server']]);
  g = await waitDone(c, (await c.post(`/api/games/${id}/generate`, { kind: 'icon', brief: '' })).data.id);
  assert.equal(g.status, 'completed', JSON.stringify(g.error));
  doc = (await c.get(`/api/games/${id}`)).data.current.source;
  assert.ok(doc.roblox.iconAssetId);
  assert.equal(double.calls.at(-1).aspect ?? 'square', 'square');

  // Bad model output changes nothing.
  const before = (await c.get(`/api/games/${id}`)).data.currentVersion;
  answers.script = JSON.stringify({ name: 'Broken', source: 'function f()\n  if x then\n' });
  g = await waitDone(c, (await c.post(`/api/games/${id}/generate`, { kind: 'script', brief: 'Something that breaks' })).data.id);
  assert.equal(g.status, 'failed');
  assert.equal(g.error.code, 'invalid_output');
  assert.match(g.error.message, /syntax check/);
  answers.level = JSON.stringify({ name: 'Bad', rows: ['....', '....'] });
  g = await waitDone(c, (await c.post(`/api/games/${id}/generate`, { kind: 'level', brief: 'Another bonus level' })).data.id);
  assert.equal(g.error.code, 'invalid_output');
  assert.equal((await c.get(`/api/games/${id}`)).data.currentVersion, before);

  // Exports.
  const rojo = await c.post(`/api/games/${id}/export`, { format: 'rojo' });
  assert.equal(rojo.status, 201, JSON.stringify(rojo.data));
  const zip = unzip((await c.get(rojo.data.downloadUrl)).data);
  const names = Object.keys(zip);
  for (const f of ['default.project.json', 'src/map/Map.model.json', 'src/server/DoubleCoins.server.luau', 'src/shared/GameMessage.model.json', 'lava-leap-obby.rbxlx', 'README.md', 'GAME_DESIGN.md', 'icon.png']) {
    assert.ok(names.includes(`lava-leap-obby/${f}`), `${f} in ${names.join(', ')}`);
  }
  assert.equal(JSON.parse(zip['lava-leap-obby/src/map/Map.model.json']).Children.length, 4);
  const place = await c.post(`/api/games/${id}/export`, { format: 'rbxlx' });
  assert.equal(place.status, 201, JSON.stringify(place.data));
  assert.equal(place.data.mime, 'application/x-roblox-place');
  assert.match(String((await c.get(place.data.downloadUrl)).data).slice(0, 40), /^<roblox version="4">/);
  const web = await c.post(`/api/games/${id}/export`, { format: 'web' });
  const html = unzip((await c.get(web.data.downloadUrl)).data)['lava-leap-obby/index.html'].toString('utf8');
  assert.match(html, /function runGame\(/);
  assert.ok(!/^export /m.test(html), 'the inlined runtime has no module syntax');
  assert.match(html, /"title":"Lava Leap Obby"/);
  const json = await c.post(`/api/games/${id}/export`, { format: 'json' });
  const jd = (await c.get(json.data.downloadUrl)).data;
  assert.equal((typeof jd === 'object' && !Buffer.isBuffer(jd) ? jd : JSON.parse(String(jd))).format, 'creative-studio.game');

  // A game with an error cannot be exported to Roblox.
  doc.levels[0].rows = doc.levels[0].rows.map((r) => r.replaceAll('S', '.'));
  await c.put(`/api/games/${id}`, { game: doc });
  const refused = await c.post(`/api/games/${id}/export`, { format: 'rbxlx' });
  assert.equal(refused.status, 400);
  assert.match(refused.data.error.message, /no spawn/);

  const bundle = await c.post(`/api/projects/${p.id}/export`, {});
  assert.equal(bundle.status, 201, JSON.stringify(bundle.data));
  assert.ok(Object.keys(unzip((await c.get(bundle.data.downloadUrl)).data)).some((n) => n.includes('/games/')));

  // Ownership.
  const other = await signedIn(srv.base);
  assert.equal((await other.get(`/api/games/${id}`)).status, 404);
});

test('game generation with no provider fails and names the key', async () => {
  const srv = await start();
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'G' })).data;
  const a = (await c.post('/api/games', { projectId: p.id, name: 'G', game: newGame('blank') })).data;
  const r = await c.post(`/api/games/${a.id}/generate`, { kind: 'script', brief: 'Give players a sword when they join' });
  const msg = r.status >= 400 ? JSON.stringify(r.data) : JSON.stringify((await waitDone(c, r.data.id)).error);
  assert.match(msg, /ANTHROPIC_API_KEY/);
});

test('parsers reject malformed model output', () => {
  assert.throws(() => parseDesign('no json here'), /valid game design JSON/);
  assert.throws(() => parseDesign('{"levels":[]}'), /no levels/);
  assert.throws(() => parseLevelOutput('{"rows":["..S.......","..........","..X.......","........G.","##########","##########"]}'), /unknown tiles: X/);
  assert.throws(() => parseLevelOutput('{"rows":["..........","..........","..........",".S.S....G.","##########","##########"]}'), /exactly one spawn/);
  assert.equal(parseLevelOutput('{"name":"A","rows":["..........","..........","..........",".S......G","##########","##########"]}').rows[3], '.S......G.', 'short rows are padded');
  assert.throws(() => parseScript('{"name":"X","source":""}', 'server'), /empty script/);
  assert.equal(parseScript('{"name":"give sword!","source":"local x = 1\\nprint(x)"}', 'client').name, 'givesword');
});
