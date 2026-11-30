import { newId, now, parseJson, notFound, badRequest } from '../lib/util.js';
import { tx } from '../db/db.js';
import { WORKSPACES } from '../catalog/workspaces.js';

export const PROJECT_CATEGORIES = ['general', 'character-franchise', 'business-brand', 'game-concept', 'music-release', 'campaign', 'website', 'app', 'film'];
const WORKSPACE_IDS = WORKSPACES.map((w) => w.id);

export function projectOut(r) {
  return r && {
    id: r.id, ownerId: r.owner_id, name: r.name, description: r.description, category: r.category,
    workspaces: parseJson(r.workspaces, []), brief: parseJson(r.brief, {}), styleRefs: parseJson(r.style_refs, []),
    status: r.status, favorite: !!r.favorite, duplicatedFrom: r.duplicated_from,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

export function projectService(db, { versions }) {
  const snapshot = (p) => ({ name: p.name, description: p.description, category: p.category, workspaces: p.workspaces, brief: p.brief, styleRefs: p.styleRefs, status: p.status });
  const checkWorkspaces = (ws) => {
    const bad = ws.filter((w) => !WORKSPACE_IDS.includes(w));
    if (bad.length) throw badRequest(`Unknown workspace: ${bad.join(', ')}`);
  };

  const svc = {
    /** Ownership check used by every service that touches project data. */
    require(ownerId, id) {
      const r = db.prepare('SELECT * FROM projects WHERE id = ? AND owner_id = ? AND deleted_at IS NULL').get(id, ownerId);
      if (!r) throw notFound('Project');
      return projectOut(r);
    },
    list(ownerId, { status = 'active', limit = 50, offset = 0, q } = {}) {
      const params = [ownerId, status];
      let sql = 'SELECT * FROM projects WHERE owner_id = ? AND status = ? AND deleted_at IS NULL';
      if (q) { sql += ' AND (name LIKE ? OR description LIKE ?)'; params.push(`%${q}%`, `%${q}%`); }
      const total = db.prepare(sql.replace('SELECT *', 'SELECT COUNT(*) AS n')).get(...params).n;
      sql += ' ORDER BY updated_at DESC LIMIT ? OFFSET ?';
      return { items: db.prepare(sql).all(...params, limit, offset).map(projectOut), total };
    },
    create(ownerId, input) {
      const ws = input.workspaces ?? [];
      checkWorkspaces(ws);
      if (input.category && !PROJECT_CATEGORIES.includes(input.category)) throw badRequest('Unknown project category.');
      const id = newId('prj');
      const ts = now();
      return tx(db, () => {
        db.prepare('INSERT INTO projects (id, owner_id, name, description, category, workspaces, brief, style_refs, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, ownerId, input.name, input.description ?? '', input.category ?? 'general', JSON.stringify(ws), JSON.stringify(input.brief ?? {}), JSON.stringify(input.styleRefs ?? []), ts, ts);
        const p = svc.require(ownerId, id);
        versions.record(ownerId, 'project', id, snapshot(p), { changes: 'Created project' });
        return p;
      });
    },
    update(ownerId, id, patch, changes = 'Updated project') {
      const cur = svc.require(ownerId, id);
      if (patch.workspaces) checkWorkspaces(patch.workspaces);
      if (patch.category && !PROJECT_CATEGORIES.includes(patch.category)) throw badRequest('Unknown project category.');
      const next = { ...cur, ...patch, brief: patch.brief ? { ...cur.brief, ...patch.brief } : cur.brief };
      return tx(db, () => {
        db.prepare('UPDATE projects SET name = ?, description = ?, category = ?, workspaces = ?, brief = ?, style_refs = ?, status = ?, favorite = ?, updated_at = ? WHERE id = ?')
          .run(next.name, next.description, next.category, JSON.stringify(next.workspaces), JSON.stringify(next.brief), JSON.stringify(next.styleRefs), next.status, next.favorite ? 1 : 0, now(), id);
        const p = svc.require(ownerId, id);
        const structural = ['name', 'description', 'category', 'workspaces', 'brief', 'styleRefs', 'status'].some((k) => k in patch);
        if (structural) versions.record(ownerId, 'project', id, snapshot(p), { changes });
        return p;
      });
    },
    /** Adds a workspace to the project when work is created in it. */
    touchWorkspace(ownerId, id, workspace) {
      const p = svc.require(ownerId, id);
      if (!p.workspaces.includes(workspace)) {
        db.prepare('UPDATE projects SET workspaces = ?, updated_at = ? WHERE id = ?').run(JSON.stringify([...p.workspaces, workspace]), now(), id);
      } else {
        db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now(), id);
      }
    },
    restore(ownerId, id, versionNumber) {
      const v = versions.get(ownerId, 'project', id, versionNumber);
      const p = svc.update(ownerId, id, v.snapshot, `Restored version ${versionNumber}`);
      return p;
    },
    softDelete(ownerId, id) {
      svc.require(ownerId, id);
      db.prepare('UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), id);
    },
    /**
     * Duplicates a project with its characters and brands. Assets are linked, not copied:
     * the new project gets new asset records that point to the same stored files.
     */
    duplicate(ownerId, id, { assets: assetSvc, identities }) {
      const src = svc.require(ownerId, id);
      return tx(db, () => {
        const copy = svc.create(ownerId, { ...src, name: `${src.name} (copy)` });
        db.prepare('UPDATE projects SET duplicated_from = ? WHERE id = ?').run(id, copy.id);
        const assetMap = assetSvc.duplicateAllForProject(ownerId, id, copy.id);
        identities.duplicateAllForProject(ownerId, id, copy.id, assetMap);
        return svc.require(ownerId, copy.id);
      });
    },
  };
  return svc;
}
