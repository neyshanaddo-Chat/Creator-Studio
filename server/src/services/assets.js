import { createHash } from 'node:crypto';
import { newId, now, parseJson, notFound, badRequest } from '../lib/util.js';
import { tx } from '../db/db.js';
import { detectFileType, ASSET_TYPES } from '../lib/filetypes.js';
import { storageKeyFor } from '../lib/storage.js';
import { WORKSPACE_IDS } from '../catalog/workspaces.js';

const fileOut = (f) => f && { id: f.id, mime: f.mime, size: f.size, sha256: f.sha256, originalName: f.original_name };
const versionOut = (v, files) => v && {
  id: v.id, versionNumber: v.version_number, changes: v.changes, parentVersion: v.parent_version,
  generationId: v.generation_id, isVariation: !!v.is_variation, createdAt: v.created_at,
  file: fileOut(files(v.file_id)), preview: fileOut(files(v.preview_file_id)), source: parseJson(v.source, null),
};

export function assetService(db, { storage, projects }) {
  const fileById = (id) => (id ? db.prepare('SELECT * FROM files WHERE id = ?').get(id) : null);
  const assetRow = (ownerId, id) => {
    const a = db.prepare('SELECT * FROM assets WHERE id = ? AND owner_id = ? AND deleted_at IS NULL').get(id, ownerId);
    if (!a) throw notFound('Asset');
    return a;
  };
  const currentVersionRow = (a) => db.prepare('SELECT * FROM asset_versions WHERE asset_id = ? AND version_number = ?').get(a.id, a.current_version);
  const assetOut = (a, { withVersions = false } = {}) => {
    const cur = currentVersionRow(a);
    const out = {
      id: a.id, ownerId: a.owner_id, projectId: a.project_id, type: a.type, name: a.name, workspace: a.workspace,
      tags: parseJson(a.tags, []), metadata: parseJson(a.metadata, {}), currentVersion: a.current_version,
      favorite: !!a.favorite, approved: !!a.approved, duplicatedFrom: a.duplicated_from,
      createdAt: a.created_at, updatedAt: a.updated_at,
      current: versionOut(cur, fileById),
      fileUrl: cur?.file_id ? `/api/assets/${a.id}/file?v=${a.current_version}` : null,
      previewUrl: cur?.preview_file_id ? `/api/assets/${a.id}/file?v=${a.current_version}&preview=1` : (cur?.file_id && fileById(cur.file_id)?.mime.startsWith('image/') ? `/api/assets/${a.id}/file?v=${a.current_version}` : null),
    };
    if (withVersions) {
      out.versions = db.prepare('SELECT * FROM asset_versions WHERE asset_id = ? ORDER BY version_number DESC').all(a.id).map((v) => versionOut(v, fileById));
    }
    return out;
  };
  const checkType = (type) => { if (!ASSET_TYPES.includes(type)) throw badRequest(`Unknown asset type "${type}".`); };
  const checkWorkspace = (ws) => { if (ws !== 'library' && !WORKSPACE_IDS.includes(ws)) throw badRequest(`Unknown workspace "${ws}".`); };

  const svc = {
    /** Validates and stores a binary file. Identical content for the same owner is stored once. */
    async storeFile(ownerId, buffer, originalName = '') {
      const type = detectFileType(buffer);
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      const existing = db.prepare('SELECT * FROM files WHERE owner_id = ? AND sha256 = ?').get(ownerId, sha256);
      if (existing) return { file: existing, duplicate: true };
      const key = storageKeyFor(ownerId, sha256, type.ext);
      try {
        await storage.put(key, buffer);
      } catch (err) {
        throw Object.assign(badRequest('The file could not be saved to storage. Try again.'), { status: 503, code: 'storage_error', cause: err });
      }
      const id = newId('fil');
      db.prepare('INSERT INTO files (id, owner_id, storage_key, mime, size, sha256, original_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, ownerId, key, type.mime, buffer.length, sha256, String(originalName).slice(0, 200), now());
      return { file: fileById(id), duplicate: false, kind: type.kind };
    },

    async create(ownerId, input) {
      const { projectId = null, type, name, workspace = 'library', tags = [], metadata = {}, buffer, originalName, preview, source, changes = 'Original', generationId = null } = input;
      checkType(type);
      checkWorkspace(workspace);
      if (projectId) projects.require(ownerId, projectId);
      if (!buffer && source === undefined) throw badRequest('An asset needs a file or structured source data.');
      const stored = buffer ? await svc.storeFile(ownerId, buffer, originalName) : null;
      const prev = preview ? await svc.storeFile(ownerId, preview, 'preview') : null;
      if (prev && !prev.file.mime.startsWith('image/')) throw badRequest('Previews must be images.');
      const id = newId('ast');
      const ts = now();
      tx(db, () => {
        db.prepare('INSERT INTO assets (id, owner_id, project_id, type, name, workspace, tags, metadata, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)')
          .run(id, ownerId, projectId, type, name, workspace, JSON.stringify(tags), JSON.stringify(metadata), ts, ts);
        db.prepare('INSERT INTO asset_versions (id, asset_id, version_number, file_id, preview_file_id, source, changes, generation_id, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)')
          .run(newId('av'), id, stored?.file.id ?? null, prev?.file.id ?? null, source === undefined ? null : JSON.stringify(source), changes, generationId, ts);
        if (projectId && workspace !== 'library') projects.touchWorkspace(ownerId, projectId, workspace);
      });
      return { asset: svc.get(ownerId, id), duplicateFile: !!stored?.duplicate };
    },

    /** Adds a new version. Earlier versions, including the original, stay untouched. */
    async addVersion(ownerId, assetId, { buffer, originalName, preview, source, changes = 'Edited', isVariation = false, generationId = null, fromVersion } = {}) {
      const a = assetRow(ownerId, assetId);
      if (!buffer && source === undefined && !fromVersion) throw badRequest('A new version needs a file or source data.');
      const base = fromVersion ? db.prepare('SELECT * FROM asset_versions WHERE asset_id = ? AND version_number = ?').get(a.id, fromVersion) : currentVersionRow(a);
      if (fromVersion && !base) throw notFound('Version');
      const stored = buffer ? await svc.storeFile(ownerId, buffer, originalName) : null;
      const prev = preview ? await svc.storeFile(ownerId, preview, 'preview') : null;
      return tx(db, () => {
        const n = db.prepare('SELECT MAX(version_number) AS n FROM asset_versions WHERE asset_id = ?').get(a.id).n + 1;
        db.prepare('INSERT INTO asset_versions (id, asset_id, version_number, file_id, preview_file_id, source, changes, parent_version, generation_id, is_variation, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(newId('av'), a.id, n,
            stored ? stored.file.id : base?.file_id ?? null,
            prev ? prev.file.id : (stored ? null : base?.preview_file_id ?? null),
            source !== undefined ? JSON.stringify(source) : base?.source ?? null,
            changes, base?.version_number ?? null, generationId, isVariation ? 1 : 0, now());
        db.prepare('UPDATE assets SET current_version = ?, updated_at = ? WHERE id = ?').run(n, now(), a.id);
        return svc.get(ownerId, a.id);
      });
    },

    /** Restoring creates a new version that copies the chosen one, so history stays linear and complete. */
    restore(ownerId, assetId, versionNumber) {
      return svc.addVersion(ownerId, assetId, { fromVersion: versionNumber, changes: `Restored version ${versionNumber}` });
    },

    get(ownerId, id) { return assetOut(assetRow(ownerId, id), { withVersions: true }); },

    list(ownerId, { projectId, type, workspace, tag, favorite, approved, q, limit = 48, offset = 0 } = {}) {
      let sql = 'FROM assets WHERE owner_id = ? AND deleted_at IS NULL';
      const p = [ownerId];
      if (projectId) { sql += ' AND project_id = ?'; p.push(projectId); }
      if (type) { sql += ' AND type IN (' + type.split(',').map(() => '?').join(',') + ')'; p.push(...type.split(',')); }
      if (workspace) { sql += ' AND workspace = ?'; p.push(workspace); }
      if (tag) { sql += ' AND EXISTS (SELECT 1 FROM json_each(assets.tags) WHERE value = ?)'; p.push(tag); }
      if (favorite) { sql += ' AND favorite = 1'; }
      if (approved) { sql += ' AND approved = 1'; }
      if (q) { sql += ' AND name LIKE ?'; p.push(`%${q}%`); }
      const total = db.prepare('SELECT COUNT(*) AS n ' + sql).get(...p).n;
      const items = db.prepare('SELECT * ' + sql + ' ORDER BY updated_at DESC LIMIT ? OFFSET ?').all(...p, Math.min(limit, 200), offset).map((a) => assetOut(a));
      return { items, total, limit, offset };
    },

    update(ownerId, id, patch) {
      const a = assetRow(ownerId, id);
      if (patch.type) checkType(patch.type);
      if (patch.projectId) projects.require(ownerId, patch.projectId);
      const meta = patch.metadata ? { ...parseJson(a.metadata, {}), ...patch.metadata } : parseJson(a.metadata, {});
      db.prepare('UPDATE assets SET name = ?, type = ?, tags = ?, metadata = ?, favorite = ?, approved = ?, project_id = ?, updated_at = ? WHERE id = ?').run(
        patch.name ?? a.name, patch.type ?? a.type, JSON.stringify(patch.tags ?? parseJson(a.tags, [])), JSON.stringify(meta),
        patch.favorite === undefined ? a.favorite : patch.favorite ? 1 : 0,
        patch.approved === undefined ? a.approved : patch.approved ? 1 : 0,
        patch.projectId === undefined ? a.project_id : patch.projectId, now(), id);
      return svc.get(ownerId, id);
    },

    /** Duplicates the current version into a new asset. Files are shared, never copied on disk. */
    duplicate(ownerId, id, { projectId, name } = {}) {
      const a = assetRow(ownerId, id);
      const cur = currentVersionRow(a);
      if (projectId) projects.require(ownerId, projectId);
      const newIdv = newId('ast');
      const ts = now();
      tx(db, () => {
        db.prepare('INSERT INTO assets (id, owner_id, project_id, type, name, workspace, tags, metadata, current_version, duplicated_from, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)')
          .run(newIdv, ownerId, projectId === undefined ? a.project_id : projectId, a.type, name ?? `${a.name} (copy)`, a.workspace, a.tags, a.metadata, a.id, ts, ts);
        db.prepare('INSERT INTO asset_versions (id, asset_id, version_number, file_id, preview_file_id, source, changes, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?)')
          .run(newId('av'), newIdv, cur?.file_id ?? null, cur?.preview_file_id ?? null, cur?.source ?? null, `Duplicated from ${a.name} v${a.current_version}`, ts);
      });
      return svc.get(ownerId, newIdv);
    },

    duplicateAllForProject(ownerId, fromProjectId, toProjectId) {
      const map = {};
      for (const a of db.prepare('SELECT id FROM assets WHERE owner_id = ? AND project_id = ? AND deleted_at IS NULL').all(ownerId, fromProjectId)) {
        map[a.id] = svc.duplicate(ownerId, a.id, { projectId: toProjectId, name: undefined }).id;
        db.prepare("UPDATE assets SET name = replace(name, ' (copy)', '') WHERE id = ?").run(map[a.id]);
      }
      return map;
    },

    softDelete(ownerId, id) {
      assetRow(ownerId, id);
      db.prepare('UPDATE assets SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), id);
    },

    /** Resolves a stored file for an asset version after checking ownership. */
    fileFor(ownerId, id, versionNumber, { preview = false } = {}) {
      const a = assetRow(ownerId, id);
      const v = db.prepare('SELECT * FROM asset_versions WHERE asset_id = ? AND version_number = ?').get(a.id, versionNumber || a.current_version);
      if (!v) throw notFound('Version');
      const f = fileById(preview ? (v.preview_file_id ?? v.file_id) : v.file_id);
      if (!f) throw notFound('File');
      return { file: f, asset: a, version: v };
    },

    async readCurrentBuffer(ownerId, id) {
      const { file } = svc.fileFor(ownerId, id);
      return { buffer: await storage.get(file.storage_key), mime: file.mime };
    },

    compare(ownerId, id, a, b) {
      const asset = svc.get(ownerId, id);
      const va = asset.versions.find((v) => v.versionNumber === a);
      const vb = asset.versions.find((v) => v.versionNumber === b);
      if (!va || !vb) throw notFound('Version');
      return {
        asset: { id: asset.id, name: asset.name },
        from: { ...va, url: va.file ? `/api/assets/${id}/file?v=${a}` : null },
        to: { ...vb, url: vb.file ? `/api/assets/${id}/file?v=${b}` : null },
        sameFile: va.file?.sha256 === vb.file?.sha256,
        sourceChanged: JSON.stringify(va.source) !== JSON.stringify(vb.source),
      };
    },
  };
  return svc;
}
