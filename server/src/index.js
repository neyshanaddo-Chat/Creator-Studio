import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp, defaultLog } from './app.js';

// Load .env from the repository root or server folder (no dependency needed).
for (const p of [resolve('.env'), resolve('../.env')]) {
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  break;
}

const { app, services } = createApp();
const port = Number(process.env.PORT) || 4000;
const server = app.listen(port, () => {
  const ready = services.registry.profiles().filter((p) => p.configured).map((p) => p.name);
  defaultLog('info', `Creative Studio API on http://localhost:${port}`);
  defaultLog('info', ready.length ? `AI providers connected: ${ready.join(', ')}` : 'No AI provider keys set. Generation will report what is needed (see .env.example).');
});

const shutdown = () => { services.generations.shutdown(); server.close(() => { services.db.close(); process.exit(0); }); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
