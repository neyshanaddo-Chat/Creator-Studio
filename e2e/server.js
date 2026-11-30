// E2E harness: real app + test-double provider (never used outside tests).
import { mkdtempSync } from 'node:fs';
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
const text = (req) => (/one web page as JSON/.test(req.prompt) ? PAGE : 'A drafted backstory.');
const { app } = createApp({
  env: { NODE_ENV: 'test', ...(withDouble ? { TEST_PROVIDER_KEY: '1' } : {}) },
  dataDir: mkdtempSync(join(tmpdir(), 'cs-e2e-')),
  providers: withDouble ? [testProvider({ delay: 600, text })] : undefined,
  log: (l, m, e) => l === 'error' && console.error(m, e),
});
app.listen(Number(process.env.PORT || 4300), () => console.log('e2e server ready'));
