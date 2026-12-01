// App Design browser check: node e2e/appdesign.mjs <baseUrl> <shotDir>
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
page.on('dialog', (d) => (d.type() === 'prompt' ? d.accept('Routine card') : d.accept()));
const step = (s) => console.log('✓', s);
const api = (method, path, body) => page.evaluate(async ([m, p, b]) => {
  const r = await fetch(`/api${p}`, { method: m, headers: { 'X-CS-Client': '1', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return r.json();
}, [method, path, body]);
const deselect = async () => { await page.locator('body').click({ position: { x: 2, y: 300 } }).catch(() => {}); await page.keyboard.press('Escape'); };
const inFrame = (sel, fn) => page.locator(sel).first().evaluate((el, src) => (0, eval)(src)(el.contentDocument, el.contentWindow), fn.toString());

await page.goto(base);
await page.getByRole('button', { name: /Create an account/ }).click();
await page.getByLabel('Name').fill('App Tester');
await page.getByLabel('Email').fill(`app${Date.now()}@test.dev`);
await page.getByLabel('Password').fill('password123');
await page.getByRole('button', { name: 'Create account' }).click();
await page.getByRole('heading', { name: /Good to see you/ }).waitFor();
const project = await api('POST', '/projects', { name: 'Ferment Lab', workspaces: ['app'] });
await api('POST', '/brands', { projectId: project.id, name: 'Ferment', colors: { primary: '#2b193d', accent: '#e4572e', neutral: '#f5efe6' }, typography: { headingGoogle: 'Bebas Neue', bodyGoogle: 'Space Grotesk' } });
await page.evaluate((id) => localStorage.setItem('cs.project', id), project.id);

await page.goto(`${base}/studio/app`);
await page.getByRole('heading', { name: 'App Design', exact: true }).waitFor();
await page.getByText('No app designs yet').waitFor();
await page.getByRole('button', { name: 'New app design' }).first().click();
await page.getByPlaceholder('Ferment Lab app').fill('Ferment app');
await page.locator('.modal .section-pick', { hasText: 'Mobile app' }).click();
await page.getByRole('button', { name: 'Create app design' }).click();
await page.locator('[data-testid="app-canvas"]').waitFor();
const primary = await inFrame('.app-stage iframe', (d, w) => w.getComputedStyle(d.documentElement).getPropertyValue('--primary').trim());
if (primary !== '#2b193d') throw new Error(`Brand primary not applied: ${primary}`);
step('app design created from the mobile template with brand tokens');

// Select the sign-in button by clicking it on the canvas, then drag it and check the position.
const canvas = page.locator('[data-testid="app-canvas"]');
const box = await canvas.boundingBox();
const zoom = box.width / 390;
await page.mouse.click(box.x + 195 * zoom, box.y + 530 * zoom);
await page.locator('.panel-title', { hasText: 'Button' }).waitFor();
if ((await page.getByLabel('Layer name').inputValue()) !== 'Sign in button') throw new Error('Canvas click selected the wrong element');
await page.mouse.move(box.x + 195 * zoom, box.y + 530 * zoom);
await page.mouse.down();
await page.mouse.move(box.x + 195 * zoom, box.y + 590 * zoom, { steps: 6 });
await page.mouse.up();
const y = +(await page.getByLabel('Y', { exact: true }).inputValue());
if (y < 555 || y > 575) throw new Error(`Drag did not move the button: y=${y}`);
await page.keyboard.press('Control+z');
if (+(await page.getByLabel('Y', { exact: true }).inputValue()) !== 504) throw new Error('Undo did not restore the position');
await page.getByLabel('Label', { exact: true }).fill('Log in');
await page.frameLocator('.app-stage iframe').locator('button', { hasText: 'Log in' }).waitFor();
step('canvas selection, drag with snapping, undo and live prop edits');

// Accessibility check catches an icon-only button with no label and a small target.
await page.getByRole('button', { name: 'Done' }).click();
await page.locator('.chip', { hasText: /^Button$/ }).click();
await page.getByLabel('Label', { exact: true }).fill('');
await page.locator('.field', { hasText: 'Icon' }).locator('select').first().selectOption('heart');
await page.getByLabel('W', { exact: true }).fill('32');
await page.getByLabel('H', { exact: true }).fill('32');
await deselect();
await page.locator('.design-side .tab', { hasText: 'Checks' }).click();
await page.getByText('Icon-only button has no accessible label.').waitFor();
await page.getByText(/Tap target is 32×32px/).waitFor();
await page.getByText('Icon-only button has no accessible label.').click();
await page.getByLabel('Accessible name').fill('Save to favourites');
await page.getByLabel('W', { exact: true }).fill('44');
await page.getByLabel('H', { exact: true }).fill('44');
await deselect();
await page.locator('.design-side .tab', { hasText: 'Checks' }).click();
await page.getByText('No issues found on this screen.').waitFor();
step('accessibility checks find and clear a label and target-size problem');

// Reusable component from a card on Home.
await page.getByLabel('Screen', { exact: true }).selectOption({ label: 'Home' });
await page.locator('.layer-row', { hasText: 'Featured card' }).click();
await page.getByRole('button', { name: 'Make reusable component' }).click();
await page.getByText(/Created component "Routine card"/).waitFor();
await deselect();
await page.locator('.design-side .tab', { hasText: 'Components' }).click();
await page.locator('.design-side .chip', { hasText: 'Routine card' }).waitFor();
step('reusable component created and instanced');

// Save a version.
await page.getByRole('button', { name: 'Save version' }).click();
await page.getByLabel('What changed?').fill('Login copy, favourite button, card component');
await page.locator('.modal').getByRole('button', { name: 'Save version' }).click();
await page.getByText(/Saved as version 2/).waitFor();
step('saved as version 2');

// Prototype: sign in goes to Home, a card opens Detail, back returns.
await page.getByLabel('Screen', { exact: true }).selectOption({ label: 'Sign in (start)' });
await page.locator('.seg .chip', { hasText: 'Prototype' }).click();
const proto = page.frameLocator('.app-stage iframe');
await proto.locator('button', { hasText: 'Log in' }).click();
await page.locator('[data-testid="proto-screen"]', { hasText: 'Home' }).waitFor();
await page.frameLocator('.app-stage iframe').locator('.ui-card', { hasText: 'Focus playlist' }).click();
await page.locator('[data-testid="proto-screen"]', { hasText: 'Detail' }).waitFor();
await page.frameLocator('.app-stage iframe').locator('[aria-label="Back"]').click({ force: true });
await page.locator('[data-testid="proto-screen"]', { hasText: 'Home' }).waitFor();
await page.getByLabel('Device size').selectOption({ label: 'Large phone 430×932' });
const tabbarWidth = await inFrame('.app-stage iframe', (d) => d.querySelector('.el-tabbar').getBoundingClientRect().width);
if (Math.round(tabbarWidth) !== 430) throw new Error(`Tab bar did not stretch at 430px: ${tabbarWidth}`);
await page.waitForTimeout(600);
await page.screenshot({ path: `${shots}/30-app-prototype.png` });
step('clickable prototype follows links, back works, layout adapts to a larger phone');

// Flow view and journey check.
await page.locator('.seg .chip', { hasText: 'Flow' }).click();
await page.locator('[data-testid="flow-svg"] svg').waitFor();
if ((await page.locator('[data-testid="flow-svg"] rect[rx="10"]').count()) !== 4) throw new Error('Flow diagram should show 4 screens');
await page.locator('.pill.ok', { hasText: 'via Sign in button' }).waitFor();
step('user flow diagram and journey verification');

// Generate a screen with the test-double text provider.
await page.locator('.seg .chip', { hasText: 'Design' }).click();
await page.getByLabel('Screen brief').fill('A checkout screen for ordering two hot sauces.');
await page.getByRole('button', { name: 'Generate screen' }).click();
await page.getByText(/Screen generated and saved/).waitFor({ timeout: 15000 });
await page.frameLocator('.app-stage iframe').locator('h2', { hasText: 'Generated checkout' }).waitFor();
step('screen generated from a brief and saved as a new version');

// Exports.
for (const [label, mustHave] of [['Clickable prototype', ['sign-in.html', 'checkout.html', 'tokens.css', 'flow.svg', 'SPEC.md', "csGo('home.html'"]], ['React project', ['src/App.jsx', 'src/screens/SignInScreen.jsx', 'src/tokens.css']], ['Design tokens', ['"$value": "#2b193d"']]]) {
  await deselect();
  await page.locator('.design-side .tab', { hasText: 'Export' }).click();
  const dl = page.waitForEvent('download');
  await page.locator('.card .card', { has: page.locator('strong', { hasText: label }) }).getByRole('button', { name: 'Download' }).click();
  const d = await dl;
  const bytes = readFileSync(await d.path()).toString('latin1');
  for (const f of mustHave) if (!bytes.includes(f)) throw new Error(`${label} export missing ${f}`);
  step(`${label} export downloaded (${d.suggestedFilename()})`);
}

// Restore version 2: the generated screen goes away.
await page.getByRole('button', { name: 'Versions' }).click();
await page.locator('.modal .row', { hasText: 'v2' }).getByRole('button', { name: 'Restore' }).click();
await page.getByText(/Restored version 2/).waitFor();
if (await page.locator('.page-select option', { hasText: 'Checkout' }).count()) throw new Error('Restore did not remove the generated screen');
step('version 2 restored');

// List thumbnail and phone layout.
await page.getByRole('link', { name: 'App designs' }).click();
await page.locator('.site-thumb iframe').first().waitFor();
await page.screenshot({ path: `${shots}/31-app-list.png` });
await page.setViewportSize({ width: 390, height: 844 });
await page.locator('.design-card a').first().click();
await page.locator('[data-testid="app-canvas"]').waitFor();
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (overflow > 1) throw new Error(`Horizontal overflow on phone: ${overflow}px`);
step('list thumbnail renders; editor fits a phone screen');

await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('App Design workflow passed with no browser errors.');
