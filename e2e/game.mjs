// Game Studio browser check: node e2e/game.mjs <baseUrl> <shotDir>
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] ?? 'http://localhost:4300';
const shots = process.argv[3] ?? '/tmp';
const errors = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && !/fonts\.(googleapis|gstatic)/.test(m.text()) && errors.push(`console: ${m.text()}`));
page.on('dialog', (d) => d.accept());
const step = (s) => console.log('✓', s);
const fail = (m) => { throw new Error(m); };
const api = (method, path, body) => page.evaluate(async ([m, p, b]) => {
  const r = await fetch(`/api${p}`, { method: m, headers: { 'X-CS-Client': '1', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return r.json();
}, [method, path, body]);
const download = async (fn) => { const dl = page.waitForEvent('download', { timeout: 60000 }); await fn(); const d = await dl; return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) }; };
const game = async () => (await api('GET', `/games/${page.url().split('/').pop()}`));
function unzip(buf) {
  const out = {};
  let i = 0;
  while (buf.readUInt32LE(i) === 0x04034b50) {
    const size = buf.readUInt32LE(i + 18), n = buf.readUInt16LE(i + 26), x = buf.readUInt16LE(i + 28);
    out[buf.subarray(i + 30, i + 30 + n).toString('utf8')] = buf.subarray(i + 30 + n + x, i + 30 + n + x + size);
    i += 30 + n + x + size;
  }
  return out;
}
const canvasHash = (sel) => page.locator(sel).evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) | 0; return h; });

await page.goto(base);
await page.getByRole('button', { name: /Create an account/ }).click();
await page.getByLabel('Name').fill('Game Tester');
await page.getByLabel('Email').fill(`game${Date.now()}@test.dev`);
await page.getByLabel('Password').fill('password123');
await page.getByRole('button', { name: 'Create account' }).click();
await page.getByRole('heading', { name: /Good to see you/ }).waitFor();
const project = await api('POST', '/projects', { name: 'Arcade', workspaces: ['game'] });
await page.evaluate((id) => localStorage.setItem('cs.project', id), project.id);

// New Roblox obby from the template.
await page.goto(`${base}/studio/game`);
await page.getByRole('heading', { name: 'Game Studio' }).waitFor();
await page.getByText('No games yet').waitFor();
await page.getByRole('button', { name: 'New game' }).first().click();
await page.getByPlaceholder('Lava Leap').fill('Lava Leap');
await page.locator('.mk-tpl', { hasText: 'Roblox obby' }).click();
await page.getByRole('button', { name: 'Create game' }).click();
await page.waitForURL(/\/studio\/game\/[\w-]+$/);
await page.getByTestId('level-canvas').waitFor();
let g = await game();
if (g.current.source.levels.length !== 2 || g.current.source.target !== 'roblox') fail('template not applied');
step('Roblox obby created from the template');

// Paint a coin, undo and redo, then save.
const coinsIn = (rows) => rows.join('').split('o').length - 1;
const before = coinsIn(g.current.source.levels[0].rows);
await page.getByRole('radio', { name: /Coin/ }).click();
await page.getByLabel('Zoom').fill('22');
const cv = page.getByTestId('level-canvas');
await cv.click({ position: { x: 3 * 22 + 11, y: 2 * 22 + 11 } });
await page.getByRole('button', { name: 'Undo' }).click();
await page.getByRole('button', { name: 'Redo' }).click();
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.getByText(/Saved as version 2/).waitFor();
g = await game();
if (g.current.source.levels[0].rows[2][3] !== 'o' || coinsIn(g.current.source.levels[0].rows) !== before + 1) fail('painted coin was not saved');
// A drag paints a row of ground in one undo step.
await page.getByRole('radio', { name: /Ground/ }).click();
const box = await cv.boundingBox();
await page.mouse.move(box.x + 30 * 22 + 5, box.y + 1 * 22 + 5);
await page.mouse.down();
for (let x = 30; x <= 34; x++) await page.mouse.move(box.x + x * 22 + 11, box.y + 1 * 22 + 11);
await page.mouse.up();
await page.getByRole('button', { name: 'Undo' }).click();
if (!(await page.getByRole('button', { name: 'Save', exact: true }).isDisabled())) fail('one undo should remove the whole stroke');
step('tiles painted with click and drag, undo/redo, saved as a version');

// Reach overlay and the bot proof.
await page.getByText('Show where players can stand').click();
await page.getByTestId('solve').click();
await page.getByTestId('solve-result').filter({ hasText: /Beatable/ }).waitFor({ timeout: 30000 });
await page.screenshot({ path: `${shots}/game-levels.png` });
await page.getByRole('button', { name: 'Watch the bot' }).click();
await page.getByTestId('play-status').filter({ hasText: 'The bot reached the goal.' }).waitFor({ timeout: 40000 });
step('level proved beatable; the bot replay reaches the goal in the play test');

// Play test by keyboard: the character moves.
await page.getByRole('button', { name: 'Play it yourself' }).click();
const play = page.getByTestId('play-canvas');
await play.waitFor();
await page.waitForTimeout(400);
const h0 = await canvasHash('[data-testid=play-canvas]');
await play.focus();
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(700);
await page.keyboard.press('Space');
await page.waitForTimeout(500);
await page.keyboard.up('ArrowRight');
const h1 = await canvasHash('[data-testid=play-canvas]');
if (h0 === h1) fail('play test did not change when moving');
await page.screenshot({ path: `${shots}/game-play.png` });
step('play test runs with keyboard controls');

// AI: design from a brief adds a level; draw a level.
await page.getByRole('tab', { name: 'Design' }).click();
await page.getByLabel('Game brief').fill('A candy obby with gentle jumps for younger players');
await page.getByLabel('Levels').selectOption('1');
await page.getByRole('button', { name: 'Design game' }).click();
await page.getByText('Design and levels added').waitFor({ timeout: 30000 });
g = await game();
if (g.current.source.levels.length !== 3 || g.current.source.levels[2].name !== 'Candy start') fail('designed level not added');
await page.getByRole('tab', { name: /Levels/ }).click();
await page.getByLabel('Level idea').fill('A bonus room with a jump pad');
await page.getByRole('button', { name: 'Draw level' }).click();
await page.getByText('Level added').waitFor({ timeout: 30000 });
await page.getByLabel('Level name').filter({ hasText: '' }).first().waitFor();
if ((await page.getByLabel('Level name').inputValue()) !== 'Bonus room') fail('new level not selected');
step('AI designed a level from a brief and drew another one');

// Physics show their reach.
await page.getByRole('tab', { name: 'Design' }).click();
await page.getByLabel('Jump power').fill('60');
if (!/2 tiles/.test(await page.getByTestId('reach').textContent())) fail('reach did not update with jump power');
await page.getByRole('button', { name: 'Use Roblox defaults' }).click();
step('physics edit updates jump reach');

// Roblox tab: preview, systems, scripts.
await page.getByRole('tab', { name: 'Roblox' }).click();
await page.getByTestId('roblox-preview').waitFor();
await page.getByText('Save progress (DataStore)').click();
await page.getByText('Side-scrolling camera').click();
if (await page.getByTestId('script').filter({ hasText: 'SideCamera' }).count()) fail('turning a system off should remove its script');
await page.getByText('Side-scrolling camera').click();
await page.getByTestId('script').filter({ hasText: 'SideCamera' }).waitFor();
await page.getByLabel('Script description').fill('Give players more speed when they respawn');
await page.getByRole('button', { name: 'Write script' }).click();
await page.getByText('Script added').waitFor({ timeout: 30000 });
const custom = page.getByTestId('script').filter({ has: page.getByLabel('Script name') });
if ((await custom.getByLabel('Script name').inputValue()) !== 'SpeedBoost') fail('AI script missing');
await custom.getByText('Syntax OK').waitFor();
await custom.getByRole('button', { name: 'Edit' }).click();
const src = custom.getByLabel('SpeedBoost source');
await src.fill(`${await src.inputValue()}\nif true then\n`);
await custom.getByText(/has no matching "end"/).waitFor();
await page.getByRole('tab', { name: 'Export' }).click();
await page.getByText(/Script SpeedBoost: .*has no matching "end"/).waitFor();
if (!(await page.getByRole('button', { name: 'Place file (.rbxlx)' }).isDisabled())) fail('export should be blocked by a script error');
await page.getByRole('tab', { name: 'Roblox' }).click();
await custom.getByRole('button', { name: 'Edit' }).click();
await page.getByLabel('SpeedBoost source').fill((await page.getByLabel('SpeedBoost source').inputValue()).replace(/\nif true then\n$/, '\n'));
await page.getByText('Syntax OK').last().waitFor();
await page.screenshot({ path: `${shots}/game-roblox.png`, fullPage: true });
step('Roblox map preview, systems toggle scripts, AI script added and syntax-checked');

// Exports.
await page.getByRole('tab', { name: 'Export' }).click();
const rojo = await download(() => page.getByRole('button', { name: 'Roblox project (.zip)' }).click());
const files = unzip(rojo.bytes);
const root = Object.keys(files)[0].split('/')[0];
for (const f of ['default.project.json', 'src/map/Map.model.json', 'src/server/SpeedBoost.server.luau', 'src/server/PlayerData.server.luau', 'src/client/SideCamera.client.luau', `${root}.rbxlx`, 'README.md']) if (!files[`${root}/${f}`]) fail(`${f} missing from ${rojo.name}`);
if (!files[`${root}/src/server/PlayerData.server.luau`].toString().includes('GetDataStore("PlayerData_v1")')) fail('saving not in the build');
if (!/SaveData = true/.test(files[`${root}/src/shared/Config.luau`].toString())) fail('config does not turn saving on');
if (JSON.parse(files[`${root}/src/map/Map.model.json`]).Children.length !== 4) fail('map should have 4 levels');
const place = await download(() => page.getByRole('button', { name: 'Place file (.rbxlx)' }).click());
if (!place.name.endsWith('.rbxlx') || !place.bytes.toString('utf8').startsWith('<roblox version="4">')) fail('place file');
const web = await download(() => page.getByRole('button', { name: 'Playable web game (.zip)' }).click());
const html = unzip(web.bytes)[`${root}/index.html`].toString('utf8');
step(`exports: ${rojo.name} (${Object.keys(files).length} files), ${place.name}, ${web.name}`);

// The exported web game runs on its own.
const wp = await ctx.newPage();
const webErrors = [];
wp.on('pageerror', (e) => webErrors.push(e.message));
await wp.setViewportSize({ width: 960, height: 540 });
await wp.setContent(html);
await wp.waitForTimeout(400);
const w0 = await wp.locator('#game').evaluate((c) => c.toDataURL().length);
await wp.keyboard.down('ArrowRight');
await wp.waitForTimeout(800);
await wp.keyboard.up('ArrowRight');
const w1 = await wp.locator('#game').evaluate((c) => c.toDataURL().length);
if (webErrors.length) fail(`web export errors: ${webErrors.join('; ')}`);
if (w0 === w1) fail('web export did not respond to input');
await wp.screenshot({ path: `${shots}/game-web-export.png` });
await wp.close();
step('exported web game runs standalone and responds to the keyboard');

// Versions: restore the first version.
await page.getByRole('button', { name: 'Versions' }).click();
await page.locator('.modal').getByRole('button', { name: 'Restore' }).last().click();
await page.getByText(/Restored version 1/).waitFor();
g = await game();
if (g.current.source.levels.length !== 2 || g.current.source.roblox.scripts.length) fail('restore did not bring back version 1');
step('restored version 1');

// Phone layout.
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole('tab', { name: /Levels/ }).click();
await page.getByTestId('level-canvas').waitFor();
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (overflow > 2) fail(`phone layout scrolls sideways by ${overflow}px`);
await page.screenshot({ path: `${shots}/game-phone.png` });
step('phone layout');

if (errors.length) fail(`browser errors:\n${errors.join('\n')}`);
await browser.close();
console.log('Game Studio e2e passed');
