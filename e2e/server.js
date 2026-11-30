// E2E harness: real app + test-double provider (never used outside tests).
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/src/app.js';
import { testProvider } from '../server/test/helpers.js';

const withDouble = process.env.E2E_PROVIDER === '1';
// The double answers website page requests with a fixed, valid page so the editor flow can be exercised.
const PAGE = JSON.stringify({
  name: 'Menu', title: 'Menu · Ferment Lab', description: 'Our sauces.',
  sections: [
    { type: 'nav', variant: 'simple', data: { brand: 'Ferment Lab', links: [{ label: 'Home', href: 'index' }] } },
    { type: 'hero', variant: 'centered', data: { heading: 'Generated menu page', subheading: 'Written by the test double.' } },
    { type: 'faq', variant: 'list', data: { heading: 'Questions', items: [{ question: 'Is it spicy?', answer: 'Some of it.' }] } },
    { type: 'footer', variant: 'simple', data: { text: '© Ferment Lab' } },
  ],
});
// App Design screen answer.
const SCREEN = JSON.stringify({
  name: 'Checkout', background: 'background',
  elements: [
    { type: 'navbar', x: 0, y: 44, w: 390, h: 56, constraint: { h: 'stretch', v: 'top' }, props: { title: 'Checkout', leading: 'back' } },
    { type: 'heading', x: 16, y: 120, w: 358, h: 36, props: { text: 'Generated checkout' } },
    { type: 'button', name: 'Pay', x: 16, y: 760, w: 358, h: 52, constraint: { h: 'stretch', v: 'bottom' }, props: { label: 'Pay now' } },
  ],
});
// Video storyboard answer.
const STORYBOARD = JSON.stringify({ scenes: [
  { title: 'Sunrise', description: 'Golden light over a quiet harbour', shot: 'wide', camera: 'crane', duration: 2, voiceover: 'Every morning starts here.' },
  { title: 'Market', description: 'Hands passing a crate of oranges', shot: 'close-up', camera: 'handheld', duration: 2, voiceover: '' },
  { title: 'Logo', description: 'Brand logo on a warm background', shot: 'medium', camera: 'static', duration: 2, voiceover: '' },
] });
// Marketing plan and copy answers.
const PLAN = JSON.stringify({ deliverables: [
  { format: 'instagram-post', name: 'Aurora reveal', day: 1, headline: 'Meet Aurora', body: 'The lamp that follows daylight.', cta: 'Shop now', caption: 'Light that moves with your day.', hashtags: ['aurora', 'design'] },
  { format: 'banner-mrec', name: 'Aurora display ad', day: 2, headline: 'Aurora is here', cta: 'Shop' },
  { format: 'email', name: 'Aurora email', day: 1, headline: 'Aurora has landed', body: 'Hello, our new lamp is here.' },
] });
const COPY = (req) => JSON.stringify({ deliverables: [...req.prompt.matchAll(/- id (\S+):/g)].map((m, i) => ({ id: m[1], headline: `Generated headline ${i + 1}`, body: 'Generated supporting line.', cta: 'Shop now', caption: 'Generated caption', hashtags: ['launch'] })) });
const CLIP = readFileSync(new URL('./fixtures/clip.mp4', import.meta.url));
const text = (req) => (/^Plan a coordinated marketing/.test(req.prompt) ? PLAN : /^Write marketing copy/.test(req.prompt) ? COPY(req) : /one web page as JSON/.test(req.prompt) ? PAGE : /screen as JSON/.test(req.prompt) ? SCREEN : /shot-by-shot storyboard/.test(req.prompt) ? STORYBOARD : 'A drafted backstory.');
const { app } = createApp({
  env: { NODE_ENV: 'test', ...(withDouble ? { TEST_PROVIDER_KEY: '1' } : {}) },
  dataDir: mkdtempSync(join(tmpdir(), 'cs-e2e-')),
  providers: withDouble ? [testProvider({ delay: 600, text, video: CLIP })] : undefined,
  log: (l, m, e) => l === 'error' && console.error(m, e),
});
app.listen(Number(process.env.PORT || 4300), () => console.log('e2e server ready'));
