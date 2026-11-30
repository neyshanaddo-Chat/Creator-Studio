// Graphic Design browser check: node e2e/design.mjs <baseUrl> <shotDir>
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
const api = (method, path, body) => page.evaluate(async ([m, p, b]) => {
  const r = await fetch(`/api${p}`, { method: m, headers: { 'X-CS-Client': '1', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return r.json();
}, [method, path, body]);

await page.goto(base);
await page.getByRole('button', { name: /Create an account/ }).click();
await page.getByLabel('Name').fill('Design Tester');
await page.getByLabel('Email').fill(`design${Date.now()}@test.dev`);
await page.getByLabel('Password').fill('password123');
await page.getByRole('button', { name: 'Create account' }).click();
await page.getByRole('heading', { name: /Good to see you/ }).waitFor();

// Project and brand through the API (covered by the main workflow), then open the workspace.
const project = await api('POST', '/projects', { name: 'Spring launch', workspaces: ['graphic'] });
await api('POST', '/brands', { projectId: project.id, name: 'Bloom', colors: { primary: '#1b2a41', secondary: '#4f6d7a', accent: '#f26b38', neutral: '#f7f3e9' }, typography: { headingGoogle: 'Bebas Neue', heading: '"Bebas Neue", sans-serif', bodyGoogle: 'Space Grotesk', body: '"Space Grotesk", sans-serif' } });
await page.evaluate((id) => localStorage.setItem('cs.project', id), project.id);
await page.goto(`${base}/studio/graphic`);
await page.getByRole('heading', { name: 'Graphic Design & Branding' }).waitFor();
await page.getByText('No designs yet').waitFor();
step('graphic design workspace opens with an empty designs list');

await page.getByRole('button', { name: 'New design' }).first().click();
await page.getByPlaceholder('Spring launch poster').fill('Launch poster');
await page.locator('.modal select').first().selectOption('portrait');
await page.locator('.modal .chip', { hasText: 'Announcement' }).click();
await page.getByRole('button', { name: 'Create design' }).click();
await page.getByRole('img', { name: /Launch poster canvas/ }).waitFor();
await page.locator('.layer-row').nth(3).waitFor();
step('design created from a layout with the brand applied');
const canvas = page.locator('.design-canvas');
const bg = await canvas.locator('rect').first().getAttribute('fill');
if (bg !== '#1b2a41') throw new Error(`Expected brand primary background, got ${bg}`);

// Select the headline by clicking it on the canvas, edit its text.
await page.locator('.layer-row', { hasText: 'Headline' }).click();
await page.locator('textarea').fill('Bloom spring drop');
await page.waitForTimeout(150);
const headlineText = await canvas.locator('text').filter({ hasText: 'Bloom' }).first().textContent();
if (!/Bloom/.test(headlineText)) throw new Error('Headline did not update on the canvas');
step('text edited and rendered on the canvas');

// Add a rectangle, drag it, then undo and redo the move.
await page.getByRole('button', { name: 'Rectangle' }).click();
const xField = page.getByLabel('X', { exact: true });
const x0 = +(await xField.inputValue());
const box = await canvas.locator('.hit').last().boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { steps: 8 });
await page.mouse.up();
const x1 = +(await xField.inputValue());
if (!(x1 > x0)) throw new Error(`Drag did not move the layer (${x0} -> ${x1})`);
await page.locator('.design-stage').click({ position: { x: 5, y: 5 } });
await page.keyboard.press('Control+z');
await page.locator('.layer-row', { hasText: 'Rectangle' }).click();
if (+(await xField.inputValue()) !== x0) throw new Error('Undo did not restore the position');
await page.locator('.design-stage').click({ position: { x: 5, y: 5 } });
await page.keyboard.press('Control+Shift+z');
await page.locator('.layer-row', { hasText: 'Rectangle' }).click();
if (+(await xField.inputValue()) !== x1) throw new Error('Redo did not reapply the move');
step('layer dragged on the canvas, undo and redo work');

// Align, reorder, recolour with a brand swatch, lock.
await page.getByRole('button', { name: 'Align hcenter' }).click();
await page.getByRole('button', { name: 'Send to back' }).click();
if (!(await page.locator('.layer-row').last().textContent()).includes('Rectangle')) throw new Error('Send to back did not reorder layers');
await page.getByRole('button', { name: 'Brand secondary' }).first().click();
await page.getByText('Linked to brand secondary').first().waitFor();
step('align, reorder and brand colour applied');

// Place an uploaded image with a circle mask.
await page.locator('.design-stage').click({ position: { x: 5, y: 5 } });
const png = readFileSync(new URL('./fixture.png', import.meta.url));
await page.locator('input[type=file]').first().setInputFiles({ name: 'flower.png', mimeType: 'image/png', buffer: png });
await page.locator('.layer-row', { hasText: 'flower' }).waitFor();
await page.locator('.chip', { hasText: 'Circle' }).click();
if (!(await canvas.locator('clipPath ellipse').count())) throw new Error('Circle mask not rendered');
step('image uploaded, placed and masked');
await page.screenshot({ path: `${shots}/10-design-editor.png` });

// Save a version, then export PNG, PDF and SVG.
await page.getByRole('button', { name: 'Save version' }).click();
await page.getByPlaceholder(/Swapped hero image/).fill('First full layout');
await page.locator('.modal .btn.primary').click();
await page.getByText(/Saved as version 2/).waitFor({ timeout: 15000 });
step('saved as version 2 with a preview');
await page.locator('.design-stage').click({ position: { x: 5, y: 5 } });
for (const fmt of ['PNG', 'PDF', 'SVG']) {
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: fmt, exact: true }).click();
  const d = await dl;
  const path = await d.path();
  const head = readFileSync(path).subarray(0, 8);
  const ok = fmt === 'PNG' ? head[1] === 0x50 : fmt === 'PDF' ? head.toString().startsWith('%PDF') : head.toString().startsWith('<svg');
  if (!ok) throw new Error(`${fmt} export has the wrong content`);
  step(`${fmt} export downloaded (${d.suggestedFilename()})`);
}

// Versions: restore version 1.
await page.getByRole('button', { name: 'Versions' }).click();
await page.locator('.modal').getByRole('button', { name: 'Restore' }).last().click();
await page.getByText(/Restored version 1 as version/).waitFor();
if ((await canvas.locator('text').filter({ hasText: 'Bloom spring drop' }).count())) throw new Error('Restore did not bring back version 1');
step('version 1 restored as a new version');

// Back to the list: the design shows its preview and lives in the asset library.
await page.getByRole('link', { name: 'Designs' }).click();
await page.locator('.design-card img').first().waitFor();
await page.goto(`${base}/assets`);
await page.getByText('Launch poster').first().waitFor();
step('design listed with a preview and in the asset library');

// Phone width: editor stacks with no horizontal page overflow.
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${base}/studio/graphic`);
await page.locator('.design-card a').first().click();
await page.getByRole('img', { name: /Launch poster canvas/ }).waitFor();
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (overflow > 1) throw new Error(`Horizontal overflow on mobile: ${overflow}px`);
await page.screenshot({ path: `${shots}/11-design-mobile.png`, fullPage: false });
step('mobile layout has no horizontal overflow');

await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('Design workflow passed with no browser errors.');
