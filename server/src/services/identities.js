import { newId, now, parseJson, notFound, badRequest, HEX } from '../lib/util.js';
import { tx } from '../db/db.js';
import { CHARACTER_KINDS } from '../catalog/character.js';

const CHARACTER_FIELDS = ['name', 'kind', 'description', 'personality', 'history', 'appearance', 'clothing', 'equipment', 'presentation', 'style', 'palette', 'lockedFeatures'];
const BRAND_FIELDS = ['name', 'logoAssetId', 'colors', 'typography', 'visualStyle', 'graphicElements', 'guidelines'];
const ROLES = { character: ['reference', 'artwork', 'approved'], brand: ['logo', 'element', 'approved', 'reference'] };

const colMap = { lockedFeatures: 'locked_features', logoAssetId: 'logo_asset_id', visualStyle: 'visual_style', graphicElements: 'graphic_elements' };
const jsonCols = new Set(['appearance', 'clothing', 'equipment', 'presentation', 'style', 'palette', 'lockedFeatures', 'colors', 'typography', 'visualStyle', 'graphicElements']);

function rowToEntity(r, fields) {
  const out = { id: r.id, ownerId: r.owner_id, projectId: r.project_id, currentVersion: r.current_version, createdAt: r.created_at, updatedAt: r.updated_at };
  for (const f of fields) {
    const v = r[colMap[f] ?? f];
    out[f] = jsonCols.has(f) ? parseJson(v, Array.isArray(DEFAULTS[f]) ? [] : {}) : v;
  }
  return out;
}

const DEFAULTS = {
  appearance: {}, clothing: [], equipment: [], presentation: { layout: 'full-body-hero', pose: 'standing relaxed', expression: 'neutral', camera: 'eye level' },
  style: {}, palette: {}, lockedFeatures: [], colors: {}, typography: {}, visualStyle: {}, graphicElements: [],
};

function validateCharacter(input) {
  if (input.kind && !CHARACTER_KINDS.some((k) => k.id === input.kind)) throw badRequest('Unknown character type.');
  for (const k of ['clothing', 'equipment', 'lockedFeatures']) {
    if (input[k] !== undefined && !Array.isArray(input[k])) throw badRequest(`"${k}" must be a list.`);
  }
  for (const item of input.clothing ?? []) {
    if (!item || typeof item.slot !== 'string' || typeof item.item !== 'string') throw badRequest('Each garment needs a slot and an item.');
    if (item.colour && !HEX.test(item.colour)) throw badRequest(`Garment colour "${item.colour}" must be a HEX value like #1a2b3c.`);
  }
  for (const item of input.equipment ?? []) {
    if (!item || typeof item.item !== 'string') throw badRequest('Each equipment entry needs an item.');
  }
  if (JSON.stringify(input).length > 200_000) throw badRequest('Character data is too large.');
}

function validateBrand(input) {
  for (const [role, hex] of Object.entries(input.colors ?? {})) {
    if (Array.isArray(hex)) { if (hex.some((h) => !HEX.test(h))) throw badRequest(`Colours in "${role}" must be HEX values.`); }
    else if (!HEX.test(hex)) throw badRequest(`Colour "${role}" must be a HEX value like #1a2b3c.`);
  }
}

export function identityService(db, { versions, projects, assets }) {
  const make = (type) => {
    const table = type === 'character' ? 'characters' : 'brands';
    const fields = type === 'character' ? CHARACTER_FIELDS : BRAND_FIELDS;
    const validator = type === 'character' ? validateCharacter : validateBrand;
    const snapshotOf = (e) => Object.fromEntries(fields.map((f) => [f, e[f]]));

    const row = (ownerId, id) => {
      const r = db.prepare(`SELECT * FROM ${table} WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`).get(id, ownerId);
      if (!r) throw notFound(type === 'character' ? 'Character' : 'Brand');
      return r;
    };
    const linked = (ownerId, id) => {
      const links = db.prepare('SELECT asset_id, role FROM identity_assets WHERE identity_type = ? AND identity_id = ? ORDER BY created_at DESC').all(type, id);
      const out = Object.fromEntries(ROLES[type].map((r) => [r, []]));
      for (const l of links) {
        try { out[l.role].push(assets.get(ownerId, l.asset_id)); } catch { /* asset deleted */ }
      }
      return out;
    };
    const write = (id, values) => {
      const cols = fields.map((f) => colMap[f] ?? f);
      db.prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
        .run(...fields.map((f) => (jsonCols.has(f) ? JSON.stringify(values[f] ?? DEFAULTS[f]) : values[f] ?? (f === 'kind' ? 'human' : f === 'logoAssetId' ? null : ''))), now(), id);
    };

    const svc = {
      get(ownerId, id) { return { ...rowToEntity(row(ownerId, id), fields), assets: linked(ownerId, id) }; },
      list(ownerId, { projectId } = {}) {
        const rows = projectId
          ? db.prepare(`SELECT * FROM ${table} WHERE owner_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC`).all(ownerId, projectId)
          : db.prepare(`SELECT * FROM ${table} WHERE owner_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 200`).all(ownerId);
        return rows.map((r) => {
          const e = rowToEntity(r, fields);
          const cover = db.prepare(`SELECT asset_id FROM identity_assets WHERE identity_type = ? AND identity_id = ? AND role IN ('approved','artwork','logo') ORDER BY role = 'approved' DESC, created_at DESC LIMIT 1`).get(type, r.id);
          e.coverAssetId = cover?.asset_id ?? null;
          return e;
        });
      },
      create(ownerId, projectId, input) {
        projects.require(ownerId, projectId);
        validator(input);
        if (!input.name?.trim()) throw badRequest('Name is required.');
        const id = newId(type === 'character' ? 'chr' : 'brd');
        const ts = now();
        return tx(db, () => {
          db.prepare(`INSERT INTO ${table} (id, owner_id, project_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`).run(id, ownerId, projectId, input.name.trim(), ts, ts);
          write(id, { ...DEFAULTS, ...input, name: input.name.trim() });
          const e = svc.get(ownerId, id);
          const v = versions.record(ownerId, type, id, snapshotOf(e), { changes: 'Created' });
          db.prepare(`UPDATE ${table} SET current_version = ? WHERE id = ?`).run(v.versionNumber, id);
          projects.touchWorkspace(ownerId, projectId, type === 'character' ? 'character' : 'graphic');
          return svc.get(ownerId, id);
        });
      },
      /** Saves the working state. Pass { saveVersion: true } to also snapshot it into history. */
      update(ownerId, id, patch, { saveVersion = false, changes = 'Saved changes', label = null } = {}) {
        const cur = svc.get(ownerId, id);
        validator(patch);
        const next = { ...snapshotOf(cur), ...Object.fromEntries(Object.entries(patch).filter(([k]) => fields.includes(k))) };
        if (!String(next.name ?? '').trim()) throw badRequest('Name is required.');
        if (type === 'brand' && next.logoAssetId) assets.get(ownerId, next.logoAssetId);
        return tx(db, () => {
          write(id, next);
          db.prepare(`UPDATE projects SET updated_at = ? WHERE id = ?`).run(now(), cur.projectId);
          if (saveVersion) {
            const v = versions.record(ownerId, type, id, next, { changes, label });
            db.prepare(`UPDATE ${table} SET current_version = ? WHERE id = ?`).run(v.versionNumber, id);
          }
          return svc.get(ownerId, id);
        });
      },
      restore(ownerId, id, versionNumber) {
        const v = versions.get(ownerId, type, id, versionNumber);
        return tx(db, () => {
          const e = svc.update(ownerId, id, v.snapshot, { saveVersion: true, changes: `Restored version ${versionNumber}` });
          db.prepare('UPDATE versions SET original_ref = ? WHERE entity_type = ? AND entity_id = ? AND version_number = ?').run(v.id, type, id, e.currentVersion);
          return e;
        });
      },
      /** Creates a new identity from this one, e.g. an alternate costume. Linked assets are shared. */
      duplicate(ownerId, id, { projectId, name } = {}) {
        const cur = svc.get(ownerId, id);
        return tx(db, () => {
          const copy = svc.create(ownerId, projectId ?? cur.projectId, { ...snapshotOf(cur), name: name ?? `${cur.name} (variation)` });
          for (const [role, list] of Object.entries(cur.assets)) for (const a of list) svc.linkAsset(ownerId, copy.id, a.id, role);
          return svc.get(ownerId, copy.id);
        });
      },
      linkAsset(ownerId, id, assetId, role) {
        row(ownerId, id);
        assets.get(ownerId, assetId);
        if (!ROLES[type].includes(role)) throw badRequest(`Role must be one of: ${ROLES[type].join(', ')}.`);
        db.prepare('INSERT OR IGNORE INTO identity_assets (identity_type, identity_id, asset_id, role, created_at) VALUES (?, ?, ?, ?, ?)').run(type, id, assetId, role, now());
        if (role === 'approved') assets.update(ownerId, assetId, { approved: true });
        return svc.get(ownerId, id);
      },
      unlinkAsset(ownerId, id, assetId, role) {
        row(ownerId, id);
        db.prepare('DELETE FROM identity_assets WHERE identity_type = ? AND identity_id = ? AND asset_id = ? AND role = ?').run(type, id, assetId, role);
        return svc.get(ownerId, id);
      },
      softDelete(ownerId, id) {
        row(ownerId, id);
        db.prepare(`UPDATE ${table} SET deleted_at = ? WHERE id = ?`).run(now(), id);
      },
      versions(ownerId, id) { row(ownerId, id); return versions.list(ownerId, type, id); },
      compare(ownerId, id, a, b) { row(ownerId, id); return versions.compare(ownerId, type, id, a, b); },
    };
    return svc;
  };

  const characters = make('character');
  const brands = make('brand');
  return {
    characters,
    brands,
    duplicateAllForProject(ownerId, fromProjectId, toProjectId, assetMap) {
      for (const [svc, table, type] of [[characters, 'characters', 'character'], [brands, 'brands', 'brand']]) {
        for (const r of db.prepare(`SELECT id FROM ${table} WHERE owner_id = ? AND project_id = ? AND deleted_at IS NULL`).all(ownerId, fromProjectId)) {
          const src = svc.get(ownerId, r.id);
          const patch = Object.fromEntries((type === 'character' ? CHARACTER_FIELDS : BRAND_FIELDS).map((f) => [f, src[f]]));
          if (patch.logoAssetId) patch.logoAssetId = assetMap[patch.logoAssetId] ?? null;
          const copy = svc.create(ownerId, toProjectId, patch);
          for (const [role, list] of Object.entries(src.assets)) for (const a of list) if (assetMap[a.id]) svc.linkAsset(ownerId, copy.id, assetMap[a.id], role);
        }
      }
    },
  };
}
