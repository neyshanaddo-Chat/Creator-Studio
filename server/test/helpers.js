import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import { ProviderError } from '../src/providers/base.js';

// 1x1 PNG
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const PNG2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// Minimal MP3-tagged buffer (ID3 header) and a valid 0.01 s silent WAV.
export const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)]);
// Minimal MP4 header (ftyp box), enough for type detection.
export const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(12)]);
export function wav(samples = 441) {
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  return b;
}

/**
 * Test-only provider double. It is never registered by the real app; tests inject it to
 * exercise the orchestration, storage and linking path without calling an external API.
 */
export function testProvider(behaviour = {}) {
  return {
    id: 'test-double', name: 'Test double', docs: '', envKeys: ['TEST_PROVIDER_KEY'],
    models: [{ id: 'double-1', label: 'Double', tasks: ['text-to-image', 'image-edit', 'text', 'music', 'audio', 'voice', 'video'] }],
    isConfigured: (env) => !!env.TEST_PROVIDER_KEY,
    calls: [],
    async run(req, { signal } = {}) {
      this.calls.push(req);
      if (behaviour.fail) throw new ProviderError(behaviour.fail, 'Simulated provider failure', { retryable: true });
      if (behaviour.delay) await new Promise((r, rej) => { const t = setTimeout(r, behaviour.delay); signal?.addEventListener('abort', () => { clearTimeout(t); rej(new ProviderError('timeout', 'aborted')); }); });
      if (['music', 'audio', 'voice'].includes(req.task)) return { audio: [{ buffer: Buffer.concat([MP3, Buffer.from(req.prompt.slice(0, 20))]), mime: 'audio/mpeg' }], usage: { seconds: req.options?.durationSec ?? null } };
      if (req.task === 'video') return { video: [{ buffer: behaviour.video ?? MP4, mime: 'video/mp4' }], usage: { seconds: req.options?.durationSec ?? null, referenceImages: req.referenceImages.length } };
      if (req.task === 'text') return { text: typeof behaviour.text === 'function' ? behaviour.text(req) : behaviour.text ?? 'A drafted backstory.', usage: { input_tokens: 10, output_tokens: 20 }, cost: { amount: 0.0001, currency: 'USD', basis: 'test' } };
      return { images: Array.from({ length: req.count ?? 1 }, (_, i) => ({ buffer: i % 2 ? PNG2 : PNG, mime: 'image/png' })), usage: { images: req.count ?? 1 } };
    },
  };
}

export async function startServer({ env = {}, providers } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'cs-test-'));
  const { app, services } = createApp({ env: { NODE_ENV: 'test', ...env }, dataDir, providers, log: () => {}, clientDist: join(dataDir, 'no-client') });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, services, dataDir, close: () => new Promise((r) => { services.generations.shutdown(); server.close(() => { services.db.close(); r(); }); }) };
}

/** Minimal API client with a cookie jar. */
export function client(base) {
  let cookie = '';
  const call = async (method, path, body, { raw, headers = {} } = {}) => {
    const h = { 'X-CS-Client': '1', ...headers };
    if (cookie) h.Cookie = cookie;
    let payload;
    if (raw) payload = raw;
    else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + path, { method, headers: h, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') ?? '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  };
  return {
    get: (p, o) => call('GET', p, undefined, o),
    post: (p, b, o) => call('POST', p, b, o),
    patch: (p, b) => call('PATCH', p, b),
    put: (p, b) => call('PUT', p, b),
    del: (p) => call('DELETE', p),
    upload: (p, buf, o = {}) => call('POST', p, undefined, { raw: buf, headers: { 'Content-Type': 'application/octet-stream', ...(o.headers ?? {}) } }),
    rawFetch: (p, init) => fetch(base + p, init),
  };
}

export async function signedIn(base, email = `u${Math.random().toString(36).slice(2)}@test.dev`) {
  const c = client(base);
  const r = await c.post('/api/auth/register', { email, name: 'Tester', password: 'correct-horse' });
  if (r.status !== 201) throw new Error(JSON.stringify(r.data));
  return c;
}
