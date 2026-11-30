import { mkdir, writeFile, readFile, stat, unlink } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';

/**
 * Storage driver interface: put(key, buffer), get(key), stream(key, { start, end }?), exists(key), remove(key).
 * LocalDiskStorage writes under a root folder. An S3/R2 driver can implement the same methods.
 */
export class LocalDiskStorage {
  constructor(root) { this.root = resolve(root); }

  pathFor(key) {
    if (!/^[a-z0-9/_.-]+$/i.test(key) || key.includes('..')) throw new Error('Invalid storage key');
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw new Error('Invalid storage key');
    return p;
  }
  async put(key, buffer) {
    const p = this.pathFor(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, buffer);
  }
  async get(key) { return readFile(this.pathFor(key)); }
  stream(key, range) { return createReadStream(this.pathFor(key), range); }
  async exists(key) { try { await stat(this.pathFor(key)); return true; } catch { return false; } }
  async remove(key) { try { await unlink(this.pathFor(key)); } catch { /* already gone */ } }
}

export const storageKeyFor = (ownerId, sha256, ext) => join(ownerId, sha256.slice(0, 2), `${sha256}${ext ? '.' + ext : ''}`).split(sep).join('/');
