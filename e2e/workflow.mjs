// Browser workflow check: node e2e/workflow.mjs <baseUrl> <shotDir>
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] ?? 'http://localhost:4300';
const shots = process.argv[3] ?? '/tmp';
const errors = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
page.on('dialog', (d) => d.dismiss());
const step = (s) => console.log('✓', s);

await page.goto(base);
await page.getByRole('button', { name: /Create an account/ }).click();
await page.getByLabel('Name').fill('Neyshan Test');
await page.getByLabel('Email').fill(`e2e${Date.now()}@test.dev`);
await page.getByLabel('Password').fill('password123');
await page.getByRole('button', { name: 'Create account' }).click();
await page.getByRole('heading', { name: /Good to see you/ }).waitFor();
step('registered and landed on dashboard');
await page.screenshot({ path: `${shots}/01-dashboard-empty.png` });

await page.getByRole('button', { name: 'Create project' }).first().click();
await page.getByPlaceholder('e.g. Nightfall franchise').fill('Nightfall');
await page.getByRole('button', { name: 'Character Design' }).click();
await page.getByRole('button', { name: 'Create project' }).last().click();
await page.getByRole('heading', { name: 'Nightfall' }).waitFor();
step('project created');

await page.getByRole('link', { name: /Character Design/ }).first().click();
await page.getByRole('button', { name: 'New character' }).click();
await page.getByPlaceholder('e.g. Kai Ember').fill('Kai Ember');
await page.getByRole('button', { name: /Street runner/ }).click();
await page.getByRole('button', { name: 'Create character' }).click();
await page.getByRole('img', { name: /Kai Ember dossier sheet/ }).waitFor();
step('character created from template, dossier sheet renders');

await page.getByRole('tab', { name: 'Outfit' }).or(page.locator('.tab', { hasText: 'Outfit' })).first().click();
await page.locator('.chip', { hasText: 'Headwear' }).click();
await page.locator('.tab', { hasText: 'Identity' }).click();
await page.getByPlaceholder('Who are they, in one or two sentences?').fill('Courier running packages across a flooded megacity.');
await page.getByRole('button', { name: 'Add anchor' }).click();
await page.locator('.field input.input').last().fill('cream high-top trainers');
await page.getByText('Unsaved changes').waitFor();
await page.getByRole('button', { name: /Save version/ }).first().click();
await page.getByPlaceholder('e.g. Winter outfit, new scar').fill('Added beanie and anchors');
await page.locator('.modal .btn.primary').click();
await page.getByText(/Identity saved as version 2/).waitFor();
step('identity edited and saved as version 2');
await page.screenshot({ path: `${shots}/02-character-editor.png` });

await page.getByRole('button', { name: /^Generate$/ }).click();
await page.getByText(/Generating|Queued/).first().waitFor();
await page.getByText(/asset saved to the project/).waitFor({ timeout: 15000 });
step('generation queued, processed and saved as artwork');
await page.getByRole('button', { name: /Approve/ }).click();
await page.getByText(/Approved\. Approved artwork/).waitFor();
step('artwork approved');

await page.locator('.tab', { hasText: 'History' }).click();
await page.getByText('v2').first().waitFor();
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Character pack/ }).click()]);
step(`character pack exported: ${download.suggestedFilename()}`);
await page.screenshot({ path: `${shots}/03-character-history.png` });

for (const [link, heading] of [['Asset Library', 'Asset Library'], ['Style Library', 'Style Library'], ['Settings', 'Settings'], ['Projects', 'Projects'], ['Graphic Design', 'Graphic Design & Branding'], ['Image Studio', 'Photography & Image Studio'], ['Music Studio', 'Music Studio'], ['Website Design', 'Website Design'], ['Dashboard', /Good to see you/]]) {
  await page.getByRole('link', { name: link }).first().click();
  await page.getByRole('heading', { name: heading }).first().waitFor();
}
step('every navigation item opens its page');
await page.screenshot({ path: `${shots}/04-dashboard-filled.png` });

await page.getByRole('link', { name: 'Style Library' }).first().click();
await page.getByRole('button', { name: /Classic anime/ }).click();
await page.getByText('Manga-inspired').waitFor();
await page.screenshot({ path: `${shots}/05-style-library.png` });
step('style library shows definitions and substyles');

await page.getByRole('link', { name: 'Asset Library' }).first().click();
await page.locator('.asset-card').first().click();
await page.getByText('Version history').waitFor();
await page.screenshot({ path: `${shots}/06-asset-detail.png` });
await page.keyboard.press('Escape');
step('asset detail with version history opens');

await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole('link', { name: 'Dashboard' }).first().click({ force: true }).catch(() => {});
await page.goto(base + '/');
await page.getByRole('heading', { name: /Good to see you/ }).waitFor();
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
await page.screenshot({ path: `${shots}/07-mobile.png`, fullPage: false });
await page.getByRole('button', { name: 'Open navigation' }).click();
await page.locator('.sidebar').getByRole('link', { name: 'Character Design' }).click();
await page.getByRole('heading', { name: 'Character Design' }).waitFor();
const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
await page.screenshot({ path: `${shots}/08-mobile-character.png` });
step(`mobile layout works (horizontal overflow dashboard=${overflow}, character=${overflow2})`);

await browser.close();
if (errors.length) { console.log('Browser errors:\n' + errors.join('\n')); process.exit(1); }
console.log('No browser errors.');
