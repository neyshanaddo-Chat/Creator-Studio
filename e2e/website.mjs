// Website Design browser check: node e2e/website.mjs <baseUrl> <shotDir>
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
await page.getByLabel('Name').fill('Web Tester');
await page.getByLabel('Email').fill(`web${Date.now()}@test.dev`);
await page.getByLabel('Password').fill('password123');
await page.getByRole('button', { name: 'Create account' }).click();
await page.getByRole('heading', { name: /Good to see you/ }).waitFor();
const project = await api('POST', '/projects', { name: 'Ferment Lab', workspaces: ['website'] });
await api('POST', '/brands', { projectId: project.id, name: 'Ferment', colors: { primary: '#2b193d', secondary: '#6c4f70', accent: '#e4572e', neutral: '#f5efe6' }, typography: { headingGoogle: 'Bebas Neue', bodyGoogle: 'Space Grotesk' } });
await page.evaluate((id) => localStorage.setItem('cs.project', id), project.id);

await page.goto(`${base}/studio/website`);
await page.getByRole('heading', { name: 'Website Design' }).waitFor();
await page.getByText('No websites yet').waitFor();
await page.getByRole('button', { name: 'New website' }).first().click();
await page.getByPlaceholder('Ferment Lab').fill('Ferment Lab');
await page.locator('.modal .section-pick', { hasText: 'Landing page' }).click();
await page.getByRole('button', { name: 'Create website' }).click();
const frame = page.frameLocator('iframe[title="Home preview"]');
await frame.locator('h1').waitFor();
// The preview frame cannot run scripts, so inspect it from the parent page.
const inFrame = (title, fn) => page.locator(`iframe[title="${title}"]`).evaluate((el, src) => (0, eval)(src)(el.contentDocument, el.contentWindow), fn.toString());
const accent = await inFrame('Home preview', (d, w) => w.getComputedStyle(d.documentElement).getPropertyValue('--accent').trim());
if (accent !== '#e4572e') throw new Error(`Brand accent not applied: ${accent}`);
if ((await frame.locator('.nav-brand').textContent()).trim() !== 'Ferment Lab') throw new Error('Site name not applied to navigation');
step('website created from a template with the brand and name applied');

// Click a section in the preview to select it, then edit its heading.
// The preview re-renders after edits; retry the click until the section is selected.
for (let i = 0; i < 10 && !(await page.locator('.panel-title', { hasText: 'Hero' }).count()); i++) {
  await frame.locator('section.hero h1').click();
  await page.waitForTimeout(300);
}
await page.locator('.panel-title', { hasText: 'Hero' }).waitFor();
await page.getByLabel('Heading', { exact: true }).fill('Slow-fermented hot sauce');
await frame.locator('h1', { hasText: 'Slow-fermented hot sauce' }).waitFor();
step('clicking the preview selects a section; edits show live');

// Switch the hero to the image-background layout with an uploaded image.
await page.locator('.chip', { hasText: 'split' }).click();
const png = readFileSync(new URL('./fixture.png', import.meta.url));
const up = await page.evaluate(async ([pid, bytes]) => {
  const r = await fetch(`/api/assets/upload?projectId=${pid}&name=Bottle&type=image`, { method: 'POST', headers: { 'X-CS-Client': '1', 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(bytes) });
  return r.json();
}, [project.id, [...png]]);
await page.getByRole('button', { name: 'Choose' }).first().click();
await page.locator('.modal .asset-card').first().click();
await frame.locator(`img[src="/api/assets/${up.asset.id}/file"]`).waitFor();
step('image placed from the asset library');

// Add, reorder and hide sections.
await page.getByRole('button', { name: 'Done' }).click();
const countBefore = await page.locator('[aria-label="Sections"] .layer-row').count();
await page.getByRole('button', { name: 'Add', exact: true }).click();
await page.locator('.modal .section-pick', { hasText: 'Gallery' }).click();
if ((await page.locator('[aria-label="Sections"] .layer-row').count()) !== countBefore + 1) throw new Error('Section was not added');
await page.getByRole('button', { name: 'Move section up' }).nth(countBefore - 1).click();
await page.getByRole('button', { name: 'Hide section' }).first().click();
await frame.locator('header.nav').waitFor({ state: 'detached', timeout: 3000 });
await page.getByRole('button', { name: 'Show section' }).first().click();
await page.keyboard.press('Escape');
step('sections added, reordered and hidden');

// Responsive preview.
for (const [device, width] of [['Mobile', 375], ['Tablet', 768], ['Desktop', 1280]]) {
  await page.getByRole('button', { name: device, exact: true }).click();
  const w = await page.locator('iframe[title="Home preview"]').evaluate((el) => el.offsetWidth);
  if (w !== width) throw new Error(`${device} preview is ${w}px, expected ${width}`);
  if (device === 'Mobile') {
    await page.waitForTimeout(200);
    const overflow = await inFrame('Home preview', (d) => d.documentElement.scrollWidth - d.documentElement.clientWidth);
    if (overflow > 1) throw new Error(`Page overflows horizontally on mobile by ${overflow}px`);
    await page.screenshot({ path: `${shots}/21-website-mobile-preview.png` });
  }
}
step('desktop, tablet and mobile previews at the right widths; no overflow on mobile');

// Theme: dark mode, then code view with custom CSS.
await page.locator('.design-stage, .site-stage').first().click({ position: { x: 2, y: 2 } }).catch(() => {});
await page.getByRole('button', { name: 'Done' }).click().catch(() => {});
await page.locator('.tab', { hasText: 'Theme' }).click();
await page.locator('.chip', { hasText: 'dark' }).click();
await page.getByRole('button', { name: 'Code', exact: true }).click();
await page.getByLabel('Custom CSS').fill('.hero h1 { color: rgb(1, 2, 3); }');
await page.getByLabel('Generated HTML').waitFor();
await page.getByRole('button', { name: 'Preview', exact: true }).click();
await page.waitForTimeout(300);
const h1Colour = await inFrame('Home preview', (d, w) => w.getComputedStyle(d.querySelector('section.hero h1')).color);
if (h1Colour !== 'rgb(1, 2, 3)') throw new Error(`Custom CSS not applied: ${h1Colour}`);
step('theme mode and custom CSS applied; generated code visible');

// Save a version.
await page.getByRole('button', { name: 'Save version' }).click();
await page.getByPlaceholder(/New pricing section/).fill('Dark theme and gallery');
await page.locator('.modal .btn.primary').click();
await page.getByText(/Saved as version 2/).waitFor();
step('saved as version 2');
await page.screenshot({ path: `${shots}/20-website-editor.png` });

// Generate a new page with the test double.
await page.getByLabel('Page brief').fill('A menu page listing our three sauces with a short FAQ.');
await page.getByRole('button', { name: 'Generate page' }).click();
await page.getByText(/Page generated and saved as a new version/).waitFor({ timeout: 15000 });
await page.frameLocator('iframe[title="Menu preview"]').locator('h1', { hasText: 'Generated menu page' }).waitFor();
step('page generated from a brief, saved as version 3 and opened');

// Export static site and React project, check the archives.
await page.getByRole('button', { name: 'Done' }).click().catch(() => {});

await page.locator('.tab', { hasText: 'Export' }).click();
for (const [label, mustHave] of [['Static site', ['index.html', 'menu.html', 'styles.css', 'DESIGN.md']], ['React project', ['package.json', 'src/App.jsx', 'src/pages/Menu.jsx']]]) {
  const dl = page.waitForEvent('download');
  await page.locator('.card .card', { hasText: label }).getByRole('button', { name: 'Download' }).click();
  const d = await dl;
  const bytes = readFileSync(await d.path()).toString('latin1');
  for (const f of mustHave) if (!bytes.includes(f)) throw new Error(`${label} export missing ${f}`);
  step(`${label} export downloaded (${d.suggestedFilename()})`);
}

// Restore version 2: the generated page goes away.
await page.getByRole('button', { name: 'Versions' }).click();
await page.locator('.modal .row', { hasText: 'v2' }).getByRole('button', { name: 'Restore' }).click();
await page.getByText(/Restored version 2/).waitFor();
if (await page.locator('.page-select option', { hasText: 'Menu' }).count()) throw new Error('Restore did not remove the generated page');
step('version 2 restored');

// List shows a live thumbnail; phone layout has no overflow.
await page.getByRole('link', { name: 'Websites' }).click();
await page.locator('.site-thumb iframe').first().waitFor();
await page.setViewportSize({ width: 390, height: 844 });
await page.locator('.design-card a').first().click();
await page.locator('iframe[title="Home preview"]').waitFor();
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (overflow > 1) throw new Error(`Horizontal overflow on phone: ${overflow}px`);
await page.waitForTimeout(500);
await page.screenshot({ path: `${shots}/22-website-phone.png` });
step('list thumbnail renders; editor fits a phone screen');

await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('Website workflow passed with no browser errors.');
