// E2E harness: real app + test-double provider (never used outside tests).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/src/app.js';
import { testProvider } from '../server/test/helpers.js';

const withDouble = process.env.E2E_PROVIDER === '1';
const { app } = createApp({
  env: { NODE_ENV: 'test', ...(withDouble ? { TEST_PROVIDER_KEY: '1' } : {}) },
  dataDir: mkdtempSync(join(tmpdir(), 'cs-e2e-')),
  providers: withDouble ? [testProvider({ delay: 600 })] : undefined,
  log: (l, m, e) => l === 'error' && console.error(m, e),
});
app.listen(Number(process.env.PORT || 4300), () => console.log('e2e server ready'));
