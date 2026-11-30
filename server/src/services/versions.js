import { newId, now, parseJson, notFound } from '../lib/util.js';

/** Snapshot-based version history for structured entities (project, character, brand). */
export function versionService(db) {
  const rowOut = (r) => r && ({
    id: r.id, entityType: r.entity_type, entityId: r.entity_id, versionNumber: r.version_number,
    snapshot: parseJson(r.snapshot, {}), changes: r.changes, originalRef: r.original_ref, label: r.label, createdAt: r.created_at,
  });

  return {
    record(ownerId, entityType, entityId, snapshot, { changes = '', originalRef = null, label = null } = {}) {
      const last = db.prepare('SELECT MAX(version_number) AS n FROM versions WHERE entity_type = ? AND entity_id = ?').get(entityType, entityId);
      const n = (last?.n ?? 0) + 1;
      const id = newId('ver');
      db.prepare('INSERT INTO versions (id, owner_id, entity_type, entity_id, version_number, snapshot, changes, original_ref, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, ownerId, entityType, entityId, n, JSON.stringify(snapshot), changes, originalRef, label, now());
      return rowOut(db.prepare('SELECT * FROM versions WHERE id = ?').get(id));
    },
    list(ownerId, entityType, entityId) {
      return db.prepare('SELECT * FROM versions WHERE owner_id = ? AND entity_type = ? AND entity_id = ? ORDER BY version_number DESC').all(ownerId, entityType, entityId).map(rowOut);
    },
    get(ownerId, entityType, entityId, versionNumber) {
      const r = db.prepare('SELECT * FROM versions WHERE owner_id = ? AND entity_type = ? AND entity_id = ? AND version_number = ?').get(ownerId, entityType, entityId, versionNumber);
      if (!r) throw notFound('Version');
      return rowOut(r);
    },
    /** Field-level diff between two versions. */
    compare(ownerId, entityType, entityId, a, b) {
      const va = this.get(ownerId, entityType, entityId, a);
      const vb = this.get(ownerId, entityType, entityId, b);
      return { from: va, to: vb, changes: diff(va.snapshot, vb.snapshot) };
    },
  };
}

/** Returns [{ path, from, to }] for every differing leaf value. */
export function diff(a, b, path = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  if (isObj(a) && isObj(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].flatMap((k) => diff(a[k], b[k], path ? `${path}.${k}` : k));
  }
  return [{ path: path || '(root)', from: a ?? null, to: b ?? null }];
}
