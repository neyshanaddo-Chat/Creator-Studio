// Image Studio browser check: node e2e/photo.mjs <baseUrl> <shotDir>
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
/** RGBA of the stage canvas at a point given as fractions of its size. */
const pixel = (fx, fy) => page.evaluate(([fx, fy]) => {
  const c = document.querySelector('[data-testid="photo-canvas"]');
  return [...c.getContext('2d').getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data];
}, [fx, fy]);
const canvasSize = () => page.evaluate(() => { const c = document.querySelector('[data-testid="photo-canvas"]'); return [c.width, c.height]; });
const settle = () => page.waitForTimeout(350);
const overlayBox = async () => page.locator('[data-testid="photo-overlay"]').boundingBox();
const drag = async (from, to, steps = 12) => {
  const b = await overlayBox();
  await page.mouse.move(b.x + b.width * from[0], b.y + b.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * to[0], b.y + b.height * to[1], { steps });
  await page.mouse.up();
  await settle();
};

await page.goto(base);
await page.getByRole('button', { name: /Create an account/ }).click();
await page.getByLabel('Name').fill('Photo Tester');
await page.getByLabel('Email').fill(`photo${Date.now()}@test.dev`);
await page.getByLabel('Password').fill('password123');
await page.getByRole('button', { name: 'Create account' }).click();
await page.getByRole('heading', { name: /Good to see you/ }).waitFor();
const project = await api('POST', '/projects', { name: 'Coastline', workspaces: ['image'] });
await page.evaluate((id) => localStorage.setItem('cs.project', id), project.id);

// An 800×600 photo: red left half, blue right half.
const photo = await page.evaluate(async (pid) => {
  const c = new OffscreenCanvas(800, 600); const g = c.getContext('2d');
  g.fillStyle = '#e03030'; g.fillRect(0, 0, 400, 600); g.fillStyle = '#3050e0'; g.fillRect(400, 0, 400, 600);
  const blob = await c.convertToBlob({ type: 'image/png' });
  const r = await fetch(`/api/assets/upload?projectId=${pid}&name=Coast&type=image`, { method: 'POST', headers: { 'X-CS-Client': '1', 'Content-Type': 'image/png' }, body: blob });
  return (await r.json()).asset;
}, project.id);

await page.goto(`${base}/studio/image`);
await page.getByRole('heading', { name: 'Photography & Image Studio' }).waitFor();
await page.getByText('No photo edits yet').waitFor();
await page.getByRole('button', { name: 'New edit' }).first().click();
await page.getByRole('button', { name: 'Choose a photo' }).click();
await page.locator('.modal').last().getByText('Coast').first().click();
await page.getByRole('button', { name: 'Create edit' }).click();
await page.waitForURL(/\/studio\/image\/[\w-]+$/);
const editId = page.url().split('/').pop();
await page.locator('[data-testid="photo-canvas"]').waitFor();
await settle();
if ((await page.getByLabel('Edit name').inputValue()) !== 'Coast (edit)') fail('edit was not named after the photo');
await page.getByText('800×600 canvas · output 800×600').waitFor();
let px = await pixel(0.25, 0.5);
if (!(px[0] > 200 && px[2] < 80)) fail(`photo not drawn: ${px}`);
step('edit opened from a library photo and drawn on the stage');

// Colour: black and white look, then a manual exposure change.
await page.getByRole('tab', { name: 'Colour' }).click();
await page.getByRole('button', { name: 'Black and white' }).click();
await settle();
px = await pixel(0.25, 0.5);
if (Math.abs(px[0] - px[1]) > 3 || Math.abs(px[1] - px[2]) > 3) fail(`black and white look not applied: ${px}`);
await page.getByRole('button', { name: 'Original' }).click();
await settle();
px = await pixel(0.25, 0.5);
if (!(px[0] > 200 && px[2] < 80)) fail(`original look did not restore colour: ${px}`);
await page.getByRole('button', { name: 'Golden hour' }).click();
await settle();
const warm = await pixel(0.75, 0.5);
if (!(warm[0] > 0x30 + 8)) fail(`golden hour did not warm the blue half: ${warm}`);
step('looks and colour grading render live');

// Layers: a text layer above the photo.
await page.getByRole('tab', { name: 'Layers' }).click();
await page.getByRole('button', { name: 'Text', exact: true }).click();
await page.getByLabel('Layer text').fill('Summer');
if ((await page.locator('.ph-layer').count()) !== 2) fail('text layer was not added');
await page.screenshot({ path: `${shots}/60-photo-editor.png` });
step('text layer added');

// Mask: erase a band across the middle of the photo with the brush; the erased area turns transparent.
await page.locator('.ph-layer', { hasText: 'Coast' }).click();
await page.getByRole('button', { name: /Mask brush/ }).click();
await page.getByRole('button', { name: 'Erase (hide)' }).click();
await drag([0.1, 0.3], [0.9, 0.3], 20);
px = await pixel(0.5, 0.3);
if (px[3] > 20) fail(`brush did not erase: ${px}`);
const kept = await pixel(0.5, 0.8);
if (kept[3] < 250) fail(`brush erased too much: ${kept}`);
await page.keyboard.press('Control+z');
await settle();
if ((await pixel(0.5, 0.3))[3] < 250) fail('undo did not bring the erased area back');
await page.keyboard.press('Control+Shift+z');
await settle();
if ((await pixel(0.5, 0.3))[3] > 20) fail('redo did not erase again');
step('mask brush erases non-destructively, with undo and redo');

// Mask shape: reveal-only ellipse on the text layer keeps the layer; a gradient fades the photo.
await page.getByRole('button', { name: /Mask gradient/ }).click();
await drag([0.5, 0.6], [0.5, 1.0]);
const top = await pixel(0.5, 0.62), bottom = await pixel(0.5, 0.98);
if (!(top[3] > 200 && bottom[3] < 60)) fail(`gradient mask did not fade: ${top} → ${bottom}`);
step('gradient mask fades the photo out');

// Blend mode and opacity on the photo.
await page.getByRole('tab', { name: 'Layers' }).click();
await page.getByLabel('Blend mode').selectOption('multiply');
await page.getByLabel('Opacity').fill('80');
await settle();

// Move the text layer by dragging it on the canvas.
await page.getByRole('button', { name: 'Move', exact: true }).click();
const before = (await api('GET', `/photos/${editId}`)).currentVersion;
await page.locator('.ph-layer', { hasText: 'Summer' }).click();
await drag([0.5, 0.82], [0.5, 0.42]);
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.getByText(/Saved as version/).first().waitFor();
let saved = (await api('GET', `/photos/${editId}`)).current.source;
const text = saved.layers.find((l) => l.type === 'text');
const coast = saved.layers.find((l) => l.type === 'image');
if (!(text.y < 600 * 0.5)) fail(`text layer did not move up: y=${text.y}`);
if (coast.blend !== 'multiply' || coast.opacity !== 0.8 || !coast.mask.enabled || coast.mask.strokes.length !== 1 || !coast.mask.gradient) fail(`photo layer settings not saved: ${JSON.stringify({ blend: coast.blend, opacity: coast.opacity, mask: coast.mask })}`);
if ((await api('GET', `/assets/${photo.id}`)).currentVersion !== 1) fail('the original photo was changed');
step(`saved version ${before + 1}: moved text, blend, opacity and mask; original untouched`);

// Crop: square ratio, then a quarter turn. Output size follows.
await page.getByRole('tab', { name: 'Crop' }).click();
await page.getByRole('button', { name: 'Square 1:1' }).click();
await page.getByText('output 600×600').waitFor();
await page.getByRole('button', { name: '↻ Rotate right' }).click();
await drag([0.5, 0.5], [0.4, 0.5]);
saved = null;
await page.getByRole('button', { name: 'Show result' }).click();
await settle();
const [rw, rh] = await canvasSize();
if (rw !== rh) fail(`result is not square: ${rw}×${rh}`);
await page.screenshot({ path: `${shots}/61-photo-result.png` });
await page.getByRole('button', { name: 'Back to editing' }).click();
step('square crop with rotation and crop drag');

// AI edit of the photo: result lands as a new layer above it.
await page.getByRole('tab', { name: 'Layers' }).click();
await page.locator('.ph-layer', { hasText: 'Coast' }).first().click();
await page.getByRole('tab', { name: 'AI' }).click();
await page.getByRole('button', { name: 'Edit selected photo' }).click();
await page.getByLabel('AI prompt').fill('make the sky a sunset');
await page.getByRole('button', { name: 'Edit with AI' }).click();
await page.getByText(/AI edit added as a new layer/).waitFor({ timeout: 20000 });
await page.getByRole('tab', { name: 'Layers' }).click();
if ((await page.locator('.ph-layer').count()) !== 3) fail('AI edit layer missing');
await page.locator('.ph-layer', { hasText: 'AI edit: make the sky a sunset' }).waitFor();
step('AI edit added as a maskable layer');

// Export PNG and JPEG: both become versions of one "(edited)" image in the library.
await page.getByRole('tab', { name: 'Export' }).click();
const png = await download(() => page.getByRole('button', { name: 'Export PNG' }).click());
if (png.bytes.readUInt32BE(0) !== 0x89504e47) fail('not a PNG');
const [pw, ph] = [png.bytes.readUInt32BE(16), png.bytes.readUInt32BE(20)];
if (pw !== 600 || ph !== 600) fail(`PNG is ${pw}×${ph}, expected 600×600`);
await page.getByLabel('Format').selectOption('jpeg');
const jpg = await download(() => page.getByRole('button', { name: 'Export JPEG' }).click());
if (jpg.bytes[0] !== 0xff || jpg.bytes[1] !== 0xd8) fail('not a JPEG');
const edited = (await api('GET', `/assets?projectId=${project.id}&q=edited`)).items.find((a) => a.name === 'Coast (edited)');
if (!edited || edited.currentVersion !== 2 || edited.current.file.mime !== 'image/jpeg') fail(`edited image not in the library: ${JSON.stringify(edited && { v: edited.currentVersion })}`);
const json = await download(() => page.getByRole('button', { name: 'Editable JSON' }).click());
if (JSON.parse(json.bytes.toString()).format !== 'creative-studio.photo') fail('JSON export');
step(`exported ${png.name} (600×600), ${jpg.name} and ${json.name}; library has "Coast (edited)" v2`);

// Restore version 1: one layer again.
await page.getByRole('button', { name: 'Versions' }).click();
await page.locator('.modal .row', { hasText: 'v1' }).getByRole('button', { name: 'Restore' }).click();
await page.getByText('Restored version 1').waitFor();
await page.getByRole('tab', { name: 'Layers' }).click();
if ((await page.locator('.ph-layer').count()) !== 1) fail('restore did not bring back one layer');
step('restored version 1');

// Blank canvas composite from a preset, and the Generate tab still works.
await page.goto(`${base}/studio/image`);
await page.getByText('Export in library').waitFor();
await page.getByRole('button', { name: 'New edit' }).first().click();
await page.getByRole('button', { name: /Story 9:16/ }).click();
await page.getByRole('button', { name: 'Create edit' }).click();
await page.getByText('1080×1920 canvas').waitFor();
await settle();
const bg = await pixel(0.5, 0.5);
if (bg[0] < 250 || bg[3] < 250) fail(`blank canvas background missing: ${bg}`);
step('blank story canvas');
await page.goto(`${base}/studio/image`);
await page.getByRole('tab', { name: 'Generate' }).click();
await page.getByText('Describe the image').waitFor();

// Phone layout.
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${base}/studio/image/${editId}`);
await page.locator('[data-testid="photo-canvas"]').waitFor();
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (overflow > 1) fail(`Phone layout scrolls sideways by ${overflow}px`);
await page.screenshot({ path: `${shots}/62-photo-phone.png`, fullPage: true });
step('phone layout has no sideways scroll');

await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('Image Studio browser check passed');
