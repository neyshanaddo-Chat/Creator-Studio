// Video Studio browser check: node e2e/video.mjs <baseUrl> <shotDir>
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
page.on('console', (m) => m.type() === 'error' && !/fonts\.(googleapis|gstatic)|status of 416/.test(m.text()) && errors.push(`console: ${m.text()}`));
page.on('dialog', (d) => d.accept());
const step = (s) => console.log('✓', s);
const api = (method, path, body) => page.evaluate(async ([m, p, b]) => {
  const r = await fetch(`/api${p}`, { method: m, headers: { 'X-CS-Client': '1', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return r.json();
}, [method, path, body]);
const download = async (fn, timeout = 120000) => { const dl = page.waitForEvent('download', { timeout }); await fn(); const d = await dl; return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) }; };
const upload = (pid, name, type, b64, mime) => page.evaluate(async ([p, n, t, data, m]) => {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const r = await fetch(`/api/assets/upload?projectId=${p}&name=${encodeURIComponent(n)}&type=${t}`, { method: 'POST', headers: { 'X-CS-Client': '1', 'Content-Type': m }, body: bytes });
  return (await r.json()).asset;
}, [pid, name, type, b64, mime]);
/** Probes a stored video in the page: duration, size, and how much of the frame at `at` seconds is lit (2.2 s is the photo scene). */
const probe = (assetId, at = 2.2) => page.evaluate(async ([id, at]) => {
  const a = await (await fetch(`/api/assets/${id}`, { headers: { 'X-CS-Client': '1' } })).json();
  const v = document.createElement('video');
  v.muted = true; v.src = `/api/assets/${id}/file?v=${a.currentVersion}`;
  const meta = await new Promise((r) => { v.onloadedmetadata = () => r({ duration: v.duration, w: v.videoWidth, h: v.videoHeight }); v.onerror = () => r({ error: v.error?.code }); setTimeout(() => r({ error: 'timeout' }), 8000); });
  if (meta.error) return meta;
  v.currentTime = at;
  await new Promise((r) => { v.onseeked = r; setTimeout(r, 4000); });
  const c = document.createElement('canvas'); c.width = 32; c.height = 18;
  const g = c.getContext('2d'); g.drawImage(v, 0, 0, 32, 18);
  const d = g.getImageData(0, 0, 32, 18).data;
  let lit = 0; for (let i = 0; i < d.length; i += 4) lit += d[i] + d[i + 1] + d[i + 2] > 60 ? 1 : 0;
  return { ...meta, lit };
}, [assetId, at]);

await page.goto(base);
await page.getByRole('button', { name: /Create an account/ }).click();
await page.getByLabel('Name').fill('Video Tester');
await page.getByLabel('Email').fill(`video${Date.now()}@test.dev`);
await page.getByLabel('Password').fill('password123');
await page.getByRole('button', { name: 'Create account' }).click();
await page.getByRole('heading', { name: /Good to see you/ }).waitFor();
const project = await api('POST', '/projects', { name: 'Harbour Co', workspaces: ['video'] });
await page.evaluate((id) => localStorage.setItem('cs.project', id), project.id);

// Library media: a picture, a real video clip and a tone as music.
const picB64 = await page.evaluate(async () => {
  const c = new OffscreenCanvas(640, 360); const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 640, 360); gr.addColorStop(0, '#f6a821'); gr.addColorStop(1, '#2a6fdb'); g.fillStyle = gr; g.fillRect(0, 0, 640, 360);
  const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  return btoa(Array.from(b, (x) => String.fromCharCode(x)).join(''));
});
const pic = await upload(project.id, 'Harbour photo', 'image', picB64, 'image/png');
const tone = await page.evaluate(async (pid) => {
  const sr = 44100, n = sr * 6; const b = new ArrayBuffer(44 + n * 2); const v = new DataView(b);
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 220 * i) / sr) * 9000, true);
  const r = await fetch(`/api/assets/upload?projectId=${pid}&name=Theme%20(mix)&type=music`, { method: 'POST', headers: { 'X-CS-Client': '1', 'Content-Type': 'application/octet-stream' }, body: b });
  return (await r.json()).asset;
}, project.id);
const clipB64 = readFileSync(new URL('./fixtures/clip.mp4', import.meta.url)).toString('base64');
await upload(project.id, 'Dock footage', 'video', clipB64, 'video/mp4');
if (!pic?.id || !tone?.id) throw new Error('Library uploads failed');

await page.goto(`${base}/studio/video`);
await page.getByRole('heading', { name: 'Video Studio', exact: true }).waitFor();
await page.getByText('No videos yet').waitFor();
await page.getByRole('button', { name: 'New video' }).first().click();
await page.getByPlaceholder('Launch teaser').fill('Harbour Morning');
await page.getByPlaceholder(/30-second teaser/).fill('A calm morning brand film for a harbour market, ending on the logo');
await page.getByRole('button', { name: 'Create video' }).click();
await page.locator('[data-testid="timeline"]').waitFor();
step('video created from the blank template');

// Storyboard: draft from the brief with the text double, then frame and clip for scene 1.
await page.getByRole('tab', { name: 'Storyboard' }).click();
await page.getByRole('button', { name: 'Draft storyboard' }).click();
await page.getByText('Storyboard drafted').waitFor({ timeout: 20000 });
const scenes = page.locator('[data-testid="scene"]');
if ((await scenes.count()) !== 3) throw new Error(`Expected 3 scenes, got ${await scenes.count()}`);
if ((await page.getByLabel('Scene 1 title').inputValue()) !== 'Sunrise') throw new Error('Scene title not from storyboard');
step('storyboard drafted: 3 scenes with shots, camera moves and voiceover');
await scenes.first().getByRole('button', { name: 'Frame' }).click();
await page.getByText('Frame generated and added to the scene').waitFor({ timeout: 20000 });
await scenes.first().locator('.scene-frame img').waitFor();
await scenes.first().getByRole('button', { name: 'Clip' }).click();
await page.getByText('Clip generated and placed on the timeline').waitFor({ timeout: 20000 });
await scenes.first().locator('.scene-frame video').waitFor();
step('scene 1 frame (image provider) and clip (video provider, from the frame) generated');
// Scene 2 frame from the library.
await scenes.nth(1).getByRole('button', { name: 'Library…' }).click();
await page.locator('.modal').getByText('Harbour photo').first().click();
await scenes.nth(1).locator('.scene-frame img').waitFor();
await page.getByLabel('Scene 3 seconds').fill('2.5');
await page.screenshot({ path: `${shots}/50-video-storyboard.png` });
await page.getByLabel('Scene titles').check().catch(async () => { await page.getByText('Scene titles').click(); });
await page.getByRole('button', { name: 'Build timeline' }).click();
await page.locator('[data-testid="preview"]').waitFor();
const clipBlocks = page.locator('.tl-block.clip');
if ((await clipBlocks.count()) !== 3) throw new Error(`Timeline has ${await clipBlocks.count()} clips`);
step('timeline built from the storyboard: 3 clips with dissolves and scene titles');

// Preview draws the picture.
await page.getByLabel('Scrub').fill('2.5');
await page.waitForTimeout(800);
const lit = await page.locator('[data-testid="preview"]').evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 400) n += d[i] + d[i + 1] + d[i + 2] > 60 ? 1 : 0; return n; });
if (lit < 50) throw new Error(`Preview looks empty (${lit})`);
step('preview canvas renders the frame under the playhead');

// Text overlay with animation.
await page.getByRole('button', { name: 'Add', exact: true }).click();
await page.locator('.vid-side').getByRole('button', { name: 'Title', exact: true }).click();
await page.getByLabel('Overlay text').fill('HARBOUR MORNING');
await page.getByLabel('Animate in').selectOption('typewriter');
await page.getByLabel('Start (s)').first().fill('0.2');
if (!(await page.locator('.tl-block.text', { hasText: 'HARBOUR MORNING' }).count())) throw new Error('Text not on timeline');
step('animated title overlay added');

// Transition and colour on the second clip; library video clip appended.
await clipBlocks.nth(1).click();
await page.getByLabel('Transition in').selectOption('circle');
await page.getByLabel('Saturation').fill('1.4');
await page.getByRole('button', { name: 'Add', exact: true }).click();
await page.getByRole('button', { name: 'Image or video' }).click();
await page.locator('.modal').getByText('Dock footage').first().click();
await page.locator('.tl-block.clip', { hasText: 'Dock footage' }).waitFor();
step('circle transition, saturation and a library video clip on the picture track');

// Music with fade and ducking.
await page.getByRole('button', { name: 'Add', exact: true }).click();
await page.getByRole('button', { name: 'Music or sound from library' }).click();
await page.locator('.modal').getByText('Theme (mix)').first().click();
await page.locator('.tl-block.audio', { hasText: 'Theme' }).waitFor();
await page.getByLabel('Fade in (s)').fill('0.5');
step('music added from the library with fades');

// Timeline drag moves the text.
const tb = page.locator('.tl-block.text').first();
const box = await tb.boundingBox();
await page.mouse.move(box.x + 20, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 5 });
await page.mouse.up();
const startAfter = +(await page.getByLabel('Start (s)').first().inputValue());
if (!(startAfter > 0.6 && startAfter < 1.6)) throw new Error(`Drag did not move the text: ${startAfter}`);
await page.locator('body').click({ position: { x: 2, y: 300 } });
await page.keyboard.press('Control+z');
step(`dragged the title on the timeline to ${startAfter}s and undid it`);

// Playback advances.
await page.getByRole('button', { name: 'Go to start' }).click();
await page.getByRole('button', { name: 'Play' }).click();
await page.waitForTimeout(1500);
const time = await page.locator('[data-testid="time"]').innerText();
await page.getByRole('button', { name: 'Pause' }).click();
if (/^0:00\.0/.test(time)) throw new Error(`Playback did not advance: ${time}`);
step(`playback advanced to ${time.split(' /')[0]}`);

await page.getByRole('button', { name: 'Save version' }).click();
await page.getByPlaceholder('Tighter opening, new music').fill('Rough cut');
await page.locator('.modal').getByRole('button', { name: 'Save version' }).click();
await page.getByText(/Saved as version \d+/).waitFor();
await page.screenshot({ path: `${shots}/51-video-editor.png` });
step('saved a version');

// Exports rendered in the browser.
await page.getByRole('button', { name: 'Export', exact: true }).click();
await page.getByLabel('Export size').selectOption('720');
const mp4 = await download(() => page.getByRole('button', { name: 'Render MP4' }).click());
if (mp4.bytes.toString('ascii', 4, 8) !== 'ftyp' || !mp4.bytes.includes(Buffer.from('avc1')) || !mp4.bytes.includes(Buffer.from('moov'))) throw new Error('MP4 structure wrong');
const vid = await api('GET', (await api('GET', '/videos')).length ? `/videos?projectId=${project.id}` : '/videos');
const docNow = (await api('GET', `/videos/${vid[0].id}`));
const renderId = docNow.metadata.renderAssetId;
const pm = await probe(renderId);
const expected = docNow.metadata.seconds;
if (pm.error || Math.abs(pm.duration - expected) > 0.3 || pm.h !== 720 || pm.lit < 40) throw new Error(`MP4 does not play right: ${JSON.stringify(pm)} expected ${expected}s`);
step(`MP4 rendered: ${mp4.name}, ${pm.w}×${pm.h}, ${pm.duration.toFixed(2)}s, ${(mp4.bytes.length / 1e6).toFixed(2)} MB, plays and decodes`);

await page.getByLabel('Export size').selectOption('480');
const webm = await download(() => page.getByRole('button', { name: 'Render WEBM' }).click());
if (webm.bytes.readUInt32BE(0) !== 0x1a45dfa3) throw new Error('WebM header wrong');
const pw = await probe(renderId);
if (pw.error || pw.h !== 480 || Math.abs(pw.duration - expected) > 0.3) throw new Error(`WebM does not play right: ${JSON.stringify(pw)}`);
step(`WebM rendered: ${webm.name}, ${pw.w}×${pw.h}, ${pw.duration.toFixed(2)}s; same library asset, new version`);

await page.getByLabel('GIF width').selectOption('320');
await page.getByLabel('GIF frame rate').selectOption('8');
const gif = await download(() => page.getByRole('button', { name: 'Render GIF' }).click());
if (gif.bytes.toString('ascii', 0, 6) !== 'GIF89a') throw new Error('GIF header wrong');
const gifFrames = await page.evaluate(async (b64) => { const d = new ImageDecoder({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), type: 'image/gif' }); await d.tracks.ready; return d.tracks.selectedTrack.frameCount; }, gif.bytes.toString('base64'));
if (Math.abs(gifFrames - Math.round(expected * 8)) > 1) throw new Error(`GIF has ${gifFrames} frames`);
step(`GIF rendered: ${gif.name}, ${gifFrames} frames`);

const sb = await download(() => page.getByRole('button', { name: 'Storyboard ZIP' }).click());
if (!sb.bytes.toString('latin1').includes('storyboard.html')) throw new Error('Storyboard ZIP wrong');
const srt = await download(() => page.getByRole('button', { name: 'Captions (SRT)' }).click());
if (!/HARBOUR MORNING/.test(srt.bytes.toString())) throw new Error('SRT missing title');
step('storyboard ZIP and SRT captions exported');

const lib = await api('GET', `/assets?projectId=${project.id}&type=video`);
if (!lib.items.some((a) => a.name === 'Harbour Morning (render)')) throw new Error('Render not in the library');
step('render saved to the asset library');

// Restore version 1 (blank).
await page.getByRole('button', { name: 'Versions' }).click();
await page.locator('.modal .row', { hasText: 'v1' }).getByRole('button', { name: 'Restore' }).click();
await page.getByText('Restored version 1').waitFor();
if ((await page.locator('.tl-block.clip').count()) !== 1) throw new Error('Restore did not bring back the blank timeline');
step('restored version 1');

await page.goto(`${base}/studio/video`);
await page.getByText('Render in library').waitFor();
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole('link', { name: /Harbour Morning/ }).click();
await page.locator('[data-testid="timeline"]').waitFor();
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
if (overflow > 1) throw new Error(`Phone layout scrolls sideways by ${overflow}px`);
await page.screenshot({ path: `${shots}/52-video-phone.png`, fullPage: true });
step('phone layout has no sideways scroll');

await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('Video Studio browser check passed');
