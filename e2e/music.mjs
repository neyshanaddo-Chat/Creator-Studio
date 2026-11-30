// Music Studio browser check: node e2e/music.mjs <baseUrl> <shotDir>
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] ?? 'http://localhost:4300';
const shots = process.argv[3] ?? '/tmp';
const errors = [];
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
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
const download = async (fn) => { const dl = page.waitForEvent('download', { timeout: 60000 }); await fn(); const d = await dl; return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) }; };
const rms = (buf) => { // 16-bit PCM WAV: RMS of the data chunk
  const data = buf.indexOf('data', 12); let sum = 0; let n = 0;
  for (let i = data + 8; i + 1 < buf.length; i += 2) { const v = buf.readInt16LE(i) / 32768; sum += v * v; n++; }
  return Math.sqrt(sum / n);
};

await page.goto(base);
await page.getByRole('button', { name: /Create an account/ }).click();
await page.getByLabel('Name').fill('Music Tester');
await page.getByLabel('Email').fill(`music${Date.now()}@test.dev`);
await page.getByLabel('Password').fill('password123');
await page.getByRole('button', { name: 'Create account' }).click();
await page.getByRole('heading', { name: /Good to see you/ }).waitFor();
const project = await api('POST', '/projects', { name: 'Night Runner', workspaces: ['music'] });
await page.evaluate((id) => localStorage.setItem('cs.project', id), project.id);

// A real one-second 440 Hz WAV in the library, to use as an audio track.
const toneId = await page.evaluate(async (pid) => {
  const sr = 44100; const n = sr; const b = new ArrayBuffer(44 + n * 2); const v = new DataView(b);
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 440 * i) / sr) * 12000, true);
  const r = await fetch(`/api/assets/upload?projectId=${pid}&name=Tone&type=audio`, { method: 'POST', headers: { 'X-CS-Client': '1', 'Content-Type': 'application/octet-stream', 'X-Filename': 'tone.wav' }, body: b });
  return (await r.json()).asset?.id;
}, project.id);
if (!toneId) throw new Error('Tone upload failed');

await page.goto(`${base}/studio/music`);
await page.getByRole('heading', { name: 'Music Studio', exact: true }).waitFor();
await page.getByText('No songs yet').waitFor();
await page.getByRole('button', { name: 'New song' }).first().click();
await page.getByPlaceholder('Night Drive').fill('Night Drive');
await page.locator('.modal select').first().selectOption('house');
await page.getByRole('button', { name: 'Create song' }).click();
await page.locator('[data-testid="arrangement"]').waitFor();
const names = await page.locator('.arr-row:not(.arr-head) .arr-name').allInnerTexts();
if (!['Drums', 'Bass', 'Chords', 'Lead melody'].every((t) => names.some((n) => n.includes(t)))) throw new Error(`Composed tracks missing: ${names}`);
const secs = await page.locator('.arr-sec').allInnerTexts();
if (!secs.includes('Chorus') || !secs.includes('Intro')) throw new Error(`Sections missing: ${secs}`);
step(`house song composed: ${names.length} tracks, sections ${secs.join(', ')}`);

// Transport: play, the position moves, stop.
await page.getByRole('button', { name: 'Play' }).click();
await page.waitForTimeout(1500);
const posText = await page.locator('[data-testid="position"]').innerText();
if (/^1\.1 · 0:00/.test(posText)) throw new Error(`Playback did not advance: ${posText}`);
await page.getByRole('button', { name: 'Stop' }).click();
step(`playback advanced to ${posText.split(' ·')[0]} and stopped`);

// Piano roll: select the lead, add a note, undo it.
await page.locator('.arr-name', { hasText: 'Lead melody' }).click();
await page.locator('.roll').waitFor();
const onCount = () => page.locator('.roll-cell.on').count();
const before = await onCount();
const empty = page.locator('.roll-cell:not(.on)').nth(5);
await empty.click();
const after = await onCount();
if (after <= before) throw new Error('Clicking the piano roll did not add a note');
await page.locator('body').click({ position: { x: 2, y: 2 } });
await page.keyboard.press('Control+z');
if ((await onCount()) !== before) throw new Error('Undo did not remove the note');
await empty.click();
step('note added in the piano roll, undone, and added again');

// New pattern from the generator keeps the old one.
const patsBefore = await page.getByLabel('Pattern', { exact: true }).locator('option').count();
await page.getByRole('button', { name: /New melody pattern/ }).click();
if ((await page.getByLabel('Pattern', { exact: true }).locator('option').count()) !== patsBefore + 1) throw new Error('Pattern generator did not add a pattern');
step('generated a new melody pattern alongside the existing ones');

// Section automation: drop the drums in the chorus.
await page.locator('.arr-sec', { hasText: 'Chorus' }).first().click();
await page.getByLabel('Drums level in Chorus').fill('0.5');
await page.getByText('Drums: 50%').waitFor();
step('section volume automation set (drums at 50% in the chorus)');

// Audio track from the library.
await page.getByRole('button', { name: 'Audio from library' }).click();
await page.locator('.modal').getByText('Tone').first().click();
await page.locator('.arr-clip', { hasText: 'Tone' }).waitFor();
step('library WAV added as an audio track');

await page.getByRole('button', { name: 'Save version' }).click();
await page.getByPlaceholder('Darker chorus, slower tempo').fill('Quieter chorus drums');
await page.locator('.modal').getByRole('button', { name: 'Save version' }).click();
await page.getByText('Saved as version 2').waitFor();
step('saved as version 2');

// Generate a complete track with the test double.
await page.getByRole('button', { name: 'Generate', exact: true }).click();
await page.getByLabel('Generation brief').fill('Warm rolling bassline');
await page.getByRole('button', { name: 'Generate track' }).click();
await page.getByText('Audio generated and added as a new audio track').waitFor({ timeout: 20000 });
await page.locator('.arr-clip', { hasText: 'Generated track' }).waitFor();
step('complete track generated (test double) and added as an audio track, version 3');
await page.screenshot({ path: `${shots}/40-music-editor.png` });

// Exports.
await page.getByRole('button', { name: 'Export', exact: true }).click();
const cards = page.locator('.music-side .card');
const wavDl = await download(() => cards.filter({ hasText: 'WAV mixdown' }).getByRole('button').click());
if (wavDl.bytes.toString('ascii', 0, 4) !== 'RIFF' || wavDl.bytes.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Mixdown is not a WAV');
const level = rms(wavDl.bytes);
if (!(level > 0.005)) throw new Error(`Mixdown is silent (rms ${level})`);
step(`WAV mixdown rendered: ${wavDl.name}, ${(wavDl.bytes.length / 1e6).toFixed(1)} MB, rms ${level.toFixed(3)}`);
const lib = await api('GET', `/assets?projectId=${project.id}&type=music`);
if (!lib.items.some((a) => a.name === 'Night Drive (mix)')) throw new Error('Mixdown not in the library');
step('mixdown saved to the asset library as "Night Drive (mix)"');

const stems = await download(() => cards.filter({ hasText: 'Stems' }).getByRole('button').click());
const entries = (stems.bytes.toString('latin1').match(/PK\x01\x02/g) ?? []).length;
if (stems.bytes.toString('ascii', 0, 2) !== 'PK' || entries < 5) throw new Error(`Stems ZIP has ${entries} entries`);
step(`stems ZIP rendered: ${entries} WAV files`);

const mid = await download(() => cards.filter({ hasText: 'MIDI' }).getByRole('button').click());
if (mid.bytes.toString('ascii', 0, 4) !== 'MThd') throw new Error('MIDI header missing');
step(`MIDI exported: ${mid.name}`);

// Version history: restore version 1 (no audio tracks).
await page.getByRole('button', { name: 'Versions' }).click();
const rows = page.locator('.modal .row', { hasText: 'v1' });
await rows.getByRole('button', { name: 'Restore' }).click();
await page.getByText('Restored version 1').waitFor();
if (await page.locator('.arr-clip').count()) throw new Error('Restore kept the audio tracks');
step('restored version 1');

await page.goto(`${base}/studio/music`);
await page.getByText('Mixdown in library').waitFor();
await page.screenshot({ path: `${shots}/41-music-list.png` });
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole('link', { name: /Night Drive/ }).click();
await page.locator('[data-testid="arrangement"]').waitFor();
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (overflow > 1) throw new Error(`Phone layout scrolls sideways by ${overflow}px`);
await page.screenshot({ path: `${shots}/42-music-phone.png`, fullPage: true });
step('phone layout has no sideways scroll');

await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('Music Studio browser check passed');
