import { newId, now, parseJson, notFound, badRequest, HEX, AppError } from '../lib/util.js';
import { ART_STYLES, STYLE_FIELDS } from '../catalog/styles.js';
import { PALETTES } from '../catalog/design.js';
import { WORKSPACE_IDS } from '../catalog/workspaces.js';

const styleOut = (r) => r && ({
  id: r.id, ownerId: r.owner_id, parentId: r.parent_id, name: r.name, category: r.category, description: r.description,
  definition: parseJson(r.definition, {}), influences: parseJson(r.influences, []), builtIn: !r.owner_id, createdAt: r.created_at,
});
const paletteOut = (r) => r && ({
  id: r.id, ownerId: r.owner_id, name: r.name, colors: parseJson(r.colors, {}), adjustments: parseJson(r.adjustments, {}),
  finish: r.finish, builtIn: !r.owner_id,
});

/** Built-in seed data. Upserted at startup so new presets appear without a migration. */
export function seedLibrary(db) {
  const ts = now();
  const up = db.prepare(`INSERT INTO styles (id, owner_id, parent_id, name, category, description, definition, created_at, updated_at)
    VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, category = excluded.category,
    description = excluded.description, definition = excluded.definition, updated_at = excluded.updated_at`);
  for (const s of ART_STYLES) {
    up.run(s.id, null, s.name, s.category, s.description, JSON.stringify(s.definition), ts, ts);
    for (const sub of s.substyles) {
      up.run(`${s.id}--${sub.id}`, s.id, sub.name, s.category, sub.description, JSON.stringify({ ...s.definition, ...sub.overrides }), ts, ts);
    }
  }
  const upP = db.prepare(`INSERT INTO palettes (id, owner_id, name, colors, finish, created_at, updated_at) VALUES (?, NULL, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, colors = excluded.colors, finish = excluded.finish`);
  for (const p of PALETTES) upP.run(p.id, p.name, JSON.stringify(p.colors), p.finish, ts, ts);
}

function validateDefinition(def) {
  if (!def || typeof def !== 'object') throw badRequest('Style definition is required.');
  for (const [k, v] of Object.entries(def)) {
    if (k === 'useCases') { if (!Array.isArray(v)) throw badRequest('useCases must be a list.'); continue; }
    if (!STYLE_FIELDS.includes(k)) throw badRequest(`Unknown style field "${k}".`);
    if (typeof v !== 'string' || v.length > 500) throw badRequest(`Style field "${k}" must be short text.`);
  }
}

function validateColors(colors) {
  for (const role of ['primary', 'secondary', 'accent', 'neutral']) {
    if (!HEX.test(colors?.[role] ?? '')) throw badRequest(`"${role}" colour must be a HEX value like #1a2b3c.`);
  }
  for (const c of colors.extra ?? []) if (!HEX.test(c)) throw badRequest('Extra colours must be HEX values.');
}

export function libraryService(db) {
  const visible = 'owner_id IS NULL OR owner_id = ?';
  const ownStyle = (ownerId, id) => {
    const r = db.prepare('SELECT * FROM styles WHERE id = ?').get(id);
    if (!r || (r.owner_id && r.owner_id !== ownerId)) throw notFound('Style');
    return r;
  };

  const styles = {
    list(ownerId) {
      const rows = db.prepare(`SELECT * FROM styles WHERE ${visible} ORDER BY owner_id IS NOT NULL, rowid`).all(ownerId).map(styleOut);
      const top = rows.filter((s) => !s.parentId);
      return top.map((s) => ({ ...s, substyles: rows.filter((x) => x.parentId === s.id) }));
    },
    get(ownerId, id) { return styleOut(ownStyle(ownerId, id)); },
    /** Resolves a style selection (style, substyle and weighted influences) to one definition. */
    resolve(ownerId, { styleId, substyleId, influences = [] } = {}) {
      if (!styleId) return null;
      const base = styleOut(ownStyle(ownerId, substyleId || styleId));
      const mixes = influences.slice(0, 3).map((i) => ({ style: styleOut(ownStyle(ownerId, i.styleId)), weight: Math.max(0.1, Math.min(0.9, Number(i.weight) || 0.3)) }));
      const definition = { ...base.definition };
      for (const { style, weight } of mixes) {
        for (const f of STYLE_FIELDS) {
          if (style.definition[f] && style.definition[f] !== 'n/a') definition[f] = `${definition[f] ?? ''}${definition[f] ? '; ' : ''}with ${weight >= 0.5 ? 'strong' : 'subtle'} influence of ${style.definition[f]}`;
        }
      }
      return { id: base.id, name: [base.name, ...mixes.map((m) => m.style.name)].join(' + '), definition, influences: mixes.map((m) => ({ id: m.style.id, name: m.style.name, weight: m.weight })) };
    },
    create(ownerId, { name, category = 'custom', description = '', definition, influences = [], parentId = null }) {
      validateDefinition(definition);
      for (const i of influences) ownStyle(ownerId, i.styleId);
      if (parentId) ownStyle(ownerId, parentId);
      const id = newId('sty');
      const ts = now();
      db.prepare('INSERT INTO styles (id, owner_id, parent_id, name, category, description, definition, influences, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, ownerId, parentId, name, category, description, JSON.stringify(definition), JSON.stringify(influences), ts, ts);
      return styles.get(ownerId, id);
    },
    update(ownerId, id, patch) {
      const r = ownStyle(ownerId, id);
      if (!r.owner_id) throw new AppError(403, 'read_only', 'Built-in styles cannot be edited. Save a copy as a custom style instead.');
      if (patch.definition) validateDefinition(patch.definition);
      db.prepare('UPDATE styles SET name = ?, description = ?, definition = ?, influences = ?, updated_at = ? WHERE id = ?')
        .run(patch.name ?? r.name, patch.description ?? r.description, JSON.stringify(patch.definition ?? parseJson(r.definition, {})), JSON.stringify(patch.influences ?? parseJson(r.influences, [])), now(), id);
      return styles.get(ownerId, id);
    },
    remove(ownerId, id) {
      const r = ownStyle(ownerId, id);
      if (!r.owner_id) throw new AppError(403, 'read_only', 'Built-in styles cannot be deleted.');
      db.prepare('DELETE FROM styles WHERE id = ?').run(id);
    },
  };

  const palettes = {
    list(ownerId) { return db.prepare(`SELECT * FROM palettes WHERE ${visible} ORDER BY owner_id IS NOT NULL, rowid`).all(ownerId).map(paletteOut); },
    get(ownerId, id) {
      const r = db.prepare('SELECT * FROM palettes WHERE id = ?').get(id);
      if (!r || (r.owner_id && r.owner_id !== ownerId)) throw notFound('Palette');
      return paletteOut(r);
    },
    create(ownerId, { name, colors, adjustments = {}, finish = 'matte' }) {
      validateColors(colors);
      const id = newId('pal');
      db.prepare('INSERT INTO palettes (id, owner_id, name, colors, adjustments, finish, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, ownerId, name, JSON.stringify(colors), JSON.stringify(adjustments), finish, now(), now());
      return palettes.get(ownerId, id);
    },
    update(ownerId, id, patch) {
      const p = palettes.get(ownerId, id);
      if (p.builtIn) throw new AppError(403, 'read_only', 'Built-in palettes cannot be edited. Save a copy instead.');
      if (patch.colors) validateColors(patch.colors);
      db.prepare('UPDATE palettes SET name = ?, colors = ?, adjustments = ?, finish = ?, updated_at = ? WHERE id = ?')
        .run(patch.name ?? p.name, JSON.stringify(patch.colors ?? p.colors), JSON.stringify(patch.adjustments ?? p.adjustments), patch.finish ?? p.finish, now(), id);
      return palettes.get(ownerId, id);
    },
    remove(ownerId, id) {
      const p = palettes.get(ownerId, id);
      if (p.builtIn) throw new AppError(403, 'read_only', 'Built-in palettes cannot be deleted.');
      db.prepare('DELETE FROM palettes WHERE id = ?').run(id);
    },
  };

  const templates = {
    list(ownerId, { workspace } = {}) {
      const rows = workspace
        ? db.prepare(`SELECT * FROM templates WHERE (${visible}) AND workspace = ? ORDER BY created_at DESC`).all(ownerId, workspace)
        : db.prepare(`SELECT * FROM templates WHERE ${visible} ORDER BY created_at DESC LIMIT 100`).all(ownerId);
      return rows.map((r) => ({ id: r.id, workspace: r.workspace, name: r.name, description: r.description, data: parseJson(r.data, {}), builtIn: !r.owner_id, createdAt: r.created_at }));
    },
    create(ownerId, { workspace, name, description = '', data }) {
      if (!WORKSPACE_IDS.includes(workspace)) throw badRequest('Unknown workspace.');
      const id = newId('tpl');
      db.prepare('INSERT INTO templates (id, owner_id, workspace, name, description, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, ownerId, workspace, name, description, JSON.stringify(data ?? {}), now());
      return templates.list(ownerId).find((t) => t.id === id);
    },
    remove(ownerId, id) {
      const r = db.prepare('SELECT * FROM templates WHERE id = ? AND owner_id = ?').get(id, ownerId);
      if (!r) throw notFound('Template');
      db.prepare('DELETE FROM templates WHERE id = ?').run(id);
    },
  };

  return { styles, palettes, templates };
}
