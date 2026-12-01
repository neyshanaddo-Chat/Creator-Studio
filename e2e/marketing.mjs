// Marketing Studio browser check: node e2e/marketing.mjs <baseUrl> <shotDir>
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
const campaign = async () => (await api('GET', `/campaigns/${page.url().split('/').pop()}`));

await page.goto(base);
await page.getByRole('button', { name: /Create an account/ }).click();
await page.getByLabel('Name').fill('Market Tester');
await page.getByLabel('Email').fill(`market${Date.now()}@test.dev`);
await page.getByLabel('Password').fill('password123');
await page.getByRole('button', { name: 'Create account' }).click();
await page.getByRole('heading', { name: /Good to see you/ }).waitFor();
const project = await api('POST', '/projects', { name: 'Lumen', workspaces: ['marketing'] });
await page.evaluate((id) => localStorage.setItem('cs.project', id), project.id);
await api('POST', '/brands', { projectId: project.id, name: 'Lumen Lighting', colors: { primary: '#1d2a3a', secondary: '#4a5868', accent: '#f2a541', neutral: '#fbf7f0' }, visualStyle: { summary: 'Warm and calm' } });
await page.evaluate(async (pid) => {
  const c = new OffscreenCanvas(1200, 800); const g = c.getContext('2d');
  const gr = g.createRadialGradient(600, 380, 40, 600, 400, 600); gr.addColorStop(0, '#ffe3a3'); gr.addColorStop(1, '#3a2a1a'); g.fillStyle = gr; g.fillRect(0, 0, 1200, 800);
  const blob = await c.convertToBlob({ type: 'image/png' });
  await fetch(`/api/assets/upload?projectId=${pid}&name=Aurora%20photo&type=image`, { method: 'POST', headers: { 'X-CS-Client': '1', 'Content-Type': 'image/png' }, body: blob });
}, project.id);

// New campaign from the product launch template.
await page.goto(`${base}/studio/marketing`);
await page.getByRole('heading', { name: 'Marketing Studio' }).waitFor();
await page.getByText('No campaigns yet').waitFor();
await page.getByRole('button', { name: 'New campaign' }).first().click();
await page.getByPlaceholder('Spring launch').fill('Aurora launch');
await page.locator('.modal').getByLabel('Start date').fill('2026-12-01');
await page.locator('.mk-tpl', { hasText: 'Product launch' }).click();
await page.getByRole('button', { name: 'Create campaign' }).click();
await page.waitForURL(/\/studio\/marketing\/[\w-]+$/);
await page.getByLabel('Key message').waitFor();
let c = await campaign();
if (c.current.source.deliverables.length !== 11 || c.current.source.events[0]?.date !== '2026-12-08') fail('template did not schedule deliverables');
if (!c.current.source.brandId) fail('brand was not preselected');
step('campaign created from the product launch template with the brand');

// Brief and key visual.
await page.getByLabel('Key message').fill('A lamp that follows daylight');
await page.getByRole('textbox', { name: 'Offer' }).fill('20% off launch week');
await page.getByLabel('Call to action').fill('Shop now');
await page.getByRole('button', { name: 'Choose image' }).click();
await page.locator('.modal').getByText('Aurora photo').first().click();
await page.locator('.mk-kv img').waitFor();
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.getByText(/Saved as version/).first().waitFor();
await page.screenshot({ path: `${shots}/70-marketing-brief.png` });
step('brief and key visual saved');

// Plan with AI adds three drafted deliverables.
await page.getByRole('button', { name: 'Plan deliverables' }).click();
await page.getByText('Deliverables planned and scheduled').waitFor({ timeout: 20000 });
await page.getByRole('tab', { name: 'Deliverables (14)' }).click();
if ((await page.locator('[data-testid="deliverable"]').count()) !== 14) fail('plan did not add deliverables');
step('AI plan added 3 deliverables');

// Copy for the Instagram deliverables only.
await page.getByLabel('Filter by channel').selectOption('Instagram');
const igCount = await page.locator('[data-testid="deliverable"]').count();
await page.getByRole('button', { name: `Write copy (${igCount})` }).click();
await page.getByText('Copy written').waitFor({ timeout: 20000 });
c = await campaign();
const ig = c.current.source.deliverables.filter((d) => d.format.startsWith('instagram'));
if (!ig.every((d) => /^Generated headline/.test(d.copy.headline))) fail('copy not written for every Instagram deliverable');
if (c.current.source.deliverables.find((d) => d.format === 'email' && d.name === 'Launch email').copy.headline) fail('copy written outside the filter');
step(`copy written for ${igCount} Instagram deliverables`);

// Build everything: designs, a landing page and a film; previews render.
await page.getByLabel('Filter by channel').selectOption('');
await page.getByRole('button', { name: 'Build all' }).click();
await page.getByText(/Created \d+ deliverables/).waitFor({ timeout: 30000 });
c = await campaign();
const built = c.current.source.deliverables.filter((d) => d.assetId);
const kinds = await Promise.all(built.map((d) => api('GET', `/assets/${d.assetId}`).then((a) => a.type)));
if (!kinds.includes('design') || !kinds.includes('website') || !kinds.includes('video-project')) fail(`unexpected built kinds: ${kinds}`);
await page.locator('.mk-preview img').first().waitFor({ timeout: 20000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${shots}/71-marketing-deliverables.png` });
step(`built ${built.length} deliverables (${[...new Set(kinds)].join(', ')})`);

// Edit a design deliverable's copy and rebuild: same design, new version.
const card = page.locator('[data-testid="deliverable"]').filter({ has: page.locator('input[aria-label="Deliverable name"][value="Teaser"]') }).first();
await card.getByRole('button', { name: 'Edit copy' }).click();
await card.getByLabel('Headline').fill('Aurora is almost here');
await card.getByRole('button', { name: 'Rebuild' }).click();
await page.getByText('Rebuilt 1 deliverable').waitFor({ timeout: 20000 });
c = await campaign();
const teaser = c.current.source.deliverables.find((d) => d.name === 'Teaser');
const teaserDesign = await api('GET', `/designs/${teaser.assetId}`);
if (teaserDesign.currentVersion !== 2 || !teaserDesign.current.source.layers.some((l) => l.text === 'Aurora is almost here')) fail('rebuild did not version the design with the new copy');
if (!teaserDesign.current.source.layers.some((l) => l.fill === '#f2a541')) fail('brand accent not applied');
step('rebuild versioned the design with new copy and brand colours');

// Render PNGs of all designs into the library.
await page.getByRole('button', { name: 'Render PNGs' }).click();
await page.getByText(/Rendered \d+ PNGs into the asset library/).waitFor({ timeout: 60000 });
const renders = Object.values((await campaign()).metadata.renders ?? {});
if (renders.length < 5) fail(`only ${renders.length} renders recorded`);
const r0 = await api('GET', `/assets/${renders[0].assetId}`);
if (r0.type !== 'image' || r0.current.file.mime !== 'image/png') fail('render is not a PNG image asset');
step(`${renders.length} PNG renders saved to the asset library`);

// Calendar: December 2026, drag the teaser to the 3rd, add a milestone.
await page.setViewportSize({ width: 1440, height: 1400 });
await page.getByRole('tab', { name: 'Calendar' }).click();
if ((await page.getByTestId('cal-month').textContent()) !== 'December 2026') fail('calendar did not open at the campaign month');
const chip = page.locator('[data-date="2026-12-01"] [data-testid="cal-chip"]', { hasText: 'Teaser' }).first();
await chip.dragTo(page.locator('[data-date="2026-12-03"]'));
await page.locator('[data-date="2026-12-03"] [data-testid="cal-chip"]', { hasText: 'Teaser' }).waitFor();
await page.getByLabel('Milestone date').fill('2026-12-15');
await page.getByLabel('Milestone', { exact: true }).fill('Press preview');
await page.getByRole('button', { name: 'Milestone' }).click();
await page.locator('[data-date="2026-12-15"] .mk-event', { hasText: 'Press preview' }).waitFor();
const unsched = page.getByTestId('unscheduled');
await page.locator('[data-date="2026-12-08"] [data-testid="cal-chip"]', { hasText: 'Launch email' }).first().dragTo(unsched);
await unsched.getByText('Launch email').waitFor({ timeout: 5000 }).catch(async (e) => { await page.screenshot({ path: `${shots}/debug-cal.png`, fullPage: true }); throw e; });
await page.screenshot({ path: `${shots}/72-marketing-calendar.png` });
await page.setViewportSize({ width: 1440, height: 900 });
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.getByText(/Saved as version/).first().waitFor();
c = await campaign();
const src = c.current.source;
if (src.deliverables.find((d) => d.name === 'Teaser').date !== '2026-12-03') fail('drag did not reschedule');
if (src.deliverables.find((d) => d.name === 'Launch email').date !== null) fail('drag to tray did not unschedule');
if (!src.events.some((e) => e.title === 'Press preview' && e.date === '2026-12-15')) fail('milestone not saved');
step('calendar: reschedule by drag, unschedule, milestone');

// Exports: bundle ZIP and calendar.
await page.getByRole('tab', { name: 'Export' }).click();
const zip = await download(() => page.getByRole('button', { name: 'Download bundle (ZIP)' }).click());
const listing = zip.bytes.toString('latin1');
for (const want of ['aurora-launch/brief.html', 'aurora-launch/copy.csv', 'aurora-launch/calendar.ics', '-landing-page-site.zip']) if (!listing.includes(want)) fail(`bundle is missing ${want}`);
if (!/aurora-launch\/images\/\d+-teaser-instagram-post\.png/.test(listing)) fail('bundle is missing the current teaser PNG');
if (!/aurora-launch\/designs\/\d+-teaser-instagram-post\.svg/.test(listing)) fail('bundle is missing the teaser SVG');
const ics = await download(() => page.getByRole('button', { name: 'Calendar (.ics)' }).click());
const icsText = ics.bytes.toString();
if (!icsText.startsWith('BEGIN:VCALENDAR') || !/SUMMARY:Teaser · Instagram post/.test(icsText) || !/DTSTART;VALUE=DATE:20261203/.test(icsText)) fail('calendar export');
step(`exported ${zip.name} (${Math.round(zip.bytes.length / 1024)} KB) and ${ics.name}`);

// Save as a template; it is offered for the next campaign.
await page.getByRole('tab', { name: 'Brief' }).click();
await page.getByRole('button', { name: 'Save as reusable template' }).click();
await page.getByText('Saved as a reusable campaign template').waitFor();

// Open a built design in Graphic Design.
await page.getByRole('tab', { name: /Deliverables/ }).click();
await card.getByRole('link', { name: 'Open' }).click();
await page.waitForURL(/\/studio\/graphic\/design\//);
await page.getByLabel('Design name').waitFor({ timeout: 15000 });
if (!/Teaser/.test(await page.getByLabel('Design name').inputValue())) fail('wrong design opened');
step('built design opens in Graphic Design');
await page.goBack();
await page.getByLabel('Key message').waitFor();

// Restore version 1 (template only).
await page.getByRole('button', { name: 'Versions' }).click();
await page.locator('.modal .row', { hasText: 'v1' }).getByRole('button', { name: 'Restore' }).click();
await page.getByText('Restored version 1').waitFor();
await page.getByRole('tab', { name: 'Deliverables (11)' }).waitFor();
step('restored version 1');

await page.goto(`${base}/studio/marketing`);
await page.getByRole('button', { name: 'New campaign' }).first().click();
await page.locator('.mk-tpl', { hasText: 'Yours' }).waitFor();
await page.keyboard.press('Escape');
step('saved template offered for new campaigns');

// Phone layout.
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${base}/studio/marketing`);
await page.getByRole('link', { name: /Aurora launch/ }).click();
await page.getByRole('tab', { name: 'Calendar' }).click();
await page.locator('.mk-cal').waitFor();
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (overflow > 1) fail(`Phone layout scrolls sideways by ${overflow}px`);
await page.screenshot({ path: `${shots}/73-marketing-phone.png`, fullPage: true });
step('phone layout has no sideways scroll');

await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('Marketing Studio browser check passed');
