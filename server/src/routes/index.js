import express from 'express';
import { validate, AppError, notFound, badRequest } from '../lib/util.js';
import { ah, rateLimit, sessionCookie, clearCookie } from '../lib/http.js';
import { MAX_UPLOAD_BYTES, ASSET_TYPES } from '../lib/filetypes.js';
import { WORKSPACES } from '../catalog/workspaces.js';
import { ART_STYLES } from '../catalog/styles.js';
import { MATERIALS, FINISHES, TYPOGRAPHY } from '../catalog/design.js';
import * as CHARACTER from '../catalog/character.js';
import { PROJECT_CATEGORIES } from '../services/projects.js';
import { compileCharacterPrompt, compileImagePrompt } from '../services/promptCompiler.js';

const int = (v, d) => (v === undefined ? d : Math.max(0, parseInt(v, 10) || 0));
const bool = (v) => v === '1' || v === 'true';

/** Builds the /api router. Each group maps 1:1 to a service so a future assistant can call the same endpoints. */
export function apiRouter(s, { secureCookies }) {
  const r = express.Router();
  const json = express.json({ limit: '2mb' });
  const raw = express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES });

  const requireUser = (req, res, next) => (req.user ? next() : next(new AppError(401, 'unauthenticated', 'Please sign in.')));
  const authLimiter = rateLimit({ windowMs: 15 * 60_000, max: 30, key: (req) => req.ip, message: 'Too many sign-in attempts. Try again in a few minutes.' });
  const genLimiter = rateLimit({ windowMs: 60_000, max: 20, message: 'Too many generation requests. Wait a minute and try again.' });
  const uploadLimiter = rateLimit({ windowMs: 60_000, max: 60 });

  // ---------- health and catalog ----------
  r.get('/health', (req, res) => res.json({ ok: true }));

  // ---------- auth ----------
  r.post('/auth/register', authLimiter, json, ah(async (req, res) => {
    const b = validate(req.body, { email: { type: 'string', required: true, max: 200 }, name: { type: 'string', required: true, min: 1, max: 80 }, password: { type: 'string', required: true, max: 200, trim: false } });
    const { user, session } = await s.auth.register(b);
    res.setHeader('Set-Cookie', sessionCookie(session.token, session.expires, secureCookies));
    res.status(201).json({ user });
  }));
  r.post('/auth/login', authLimiter, json, ah(async (req, res) => {
    const b = validate(req.body, { email: { type: 'string', required: true, max: 200 }, password: { type: 'string', required: true, max: 200, trim: false } });
    const { user, session } = await s.auth.login(b);
    res.setHeader('Set-Cookie', sessionCookie(session.token, session.expires, secureCookies));
    res.json({ user });
  }));
  r.post('/auth/logout', (req, res) => {
    s.auth.logout(req.sessionToken);
    res.setHeader('Set-Cookie', clearCookie(secureCookies));
    res.json({ ok: true });
  });
  r.get('/auth/me', (req, res) => res.json({ user: req.user ?? null }));

  r.use(requireUser);

  r.patch('/me', json, (req, res) => {
    const b = validate(req.body, { name: { type: 'string', max: 80 }, preferences: { type: 'object', maxBytes: 20000 }, settings: { type: 'object', maxBytes: 20000 } });
    res.json({ user: s.auth.updateProfile(req.user.id, b) });
  });
  r.post('/me/password', json, ah(async (req, res) => {
    const b = validate(req.body, { current: { type: 'string', required: true, trim: false }, next: { type: 'string', required: true, trim: false, max: 200 } });
    await s.auth.changePassword(req.user.id, b.current, b.next);
    res.setHeader('Set-Cookie', clearCookie(secureCookies));
    res.json({ ok: true });
  }));

  r.get('/catalog', (req, res) => res.json({
    workspaces: WORKSPACES, assetTypes: ASSET_TYPES, projectCategories: PROJECT_CATEGORIES,
    materials: MATERIALS, finishes: FINISHES, typography: TYPOGRAPHY, character: CHARACTER, styleCount: ART_STYLES.length,
  }));

  // ---------- dashboard ----------
  r.get('/dashboard', (req, res) => {
    const u = req.user.id;
    res.json({
      recentProjects: s.projects.list(u, { limit: 6 }).items,
      recentAssets: s.assets.list(u, { limit: 8 }).items,
      favouriteAssets: s.assets.list(u, { favorite: true, limit: 8 }).items,
      templates: s.library.templates.list(u).slice(0, 8),
      recentExports: s.exports.list(u, { limit: 6 }),
      generations: s.generations.list(u, { limit: 8 }).items,
      providers: s.registry.profiles().map(({ id, name, configured }) => ({ id, name, configured })),
    });
  });

  // ---------- projects ----------
  const projectSpec = {
    name: { type: 'string', min: 1, max: 120 }, description: { type: 'string', max: 4000 }, category: { type: 'string', max: 40 },
    workspaces: { type: 'array', of: 'string', max: 8 }, brief: { type: 'object', maxBytes: 50000 }, styleRefs: { type: 'array', max: 50 },
    status: { type: 'string', enum: ['active', 'archived'] }, favorite: { type: 'boolean' },
  };
  r.get('/projects', (req, res) => res.json(s.projects.list(req.user.id, { status: req.query.status || 'active', limit: Math.min(int(req.query.limit, 50), 100), offset: int(req.query.offset, 0), q: req.query.q })));
  r.post('/projects', json, (req, res) => res.status(201).json(s.projects.create(req.user.id, validate(req.body, { ...projectSpec, name: { ...projectSpec.name, required: true } }))));
  r.get('/projects/:id', (req, res) => {
    const u = req.user.id;
    const p = s.projects.require(u, req.params.id);
    res.json({
      ...p,
      characters: s.identities.characters.list(u, { projectId: p.id }),
      brands: s.identities.brands.list(u, { projectId: p.id }),
      assetCount: s.assets.list(u, { projectId: p.id, limit: 1 }).total,
      generations: s.generations.list(u, { projectId: p.id, limit: 10 }).items,
      exports: s.exports.list(u, { projectId: p.id, limit: 10 }),
    });
  });
  r.patch('/projects/:id', json, (req, res) => res.json(s.projects.update(req.user.id, req.params.id, validate(req.body, projectSpec))));
  r.delete('/projects/:id', (req, res) => { s.projects.softDelete(req.user.id, req.params.id); res.json({ ok: true }); });
  r.post('/projects/:id/duplicate', (req, res) => res.status(201).json(s.projects.duplicate(req.user.id, req.params.id, { assets: s.assets, identities: s.identities })));
  r.get('/projects/:id/versions', (req, res) => { s.projects.require(req.user.id, req.params.id); res.json(s.versions.list(req.user.id, 'project', req.params.id)); });
  r.get('/projects/:id/versions/compare', (req, res) => { s.projects.require(req.user.id, req.params.id); res.json(s.versions.compare(req.user.id, 'project', req.params.id, int(req.query.a), int(req.query.b))); });
  r.post('/projects/:id/versions/:n/restore', (req, res) => res.json(s.projects.restore(req.user.id, req.params.id, int(req.params.n))));
  r.post('/projects/:id/export', ah(async (req, res) => res.status(201).json(await s.exports.exportProject(req.user.id, req.params.id))));

  // ---------- assets ----------
  r.get('/assets', (req, res) => res.json(s.assets.list(req.user.id, {
    projectId: req.query.projectId, type: req.query.type, workspace: req.query.workspace, tag: req.query.tag,
    favorite: bool(req.query.favorite), approved: bool(req.query.approved), q: req.query.q,
    limit: int(req.query.limit, 48), offset: int(req.query.offset, 0),
  })));
  /** Upload: raw body. Metadata in query string; optional preview via a follow-up version is not needed. */
  r.post('/assets/upload', uploadLimiter, raw, ah(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('No file was received.');
    const q = req.query;
    const name = String(q.name ?? req.get('X-Filename') ?? 'Untitled').slice(0, 160);
    const tags = q.tags ? String(q.tags).split(',').map((t) => t.trim()).filter(Boolean).slice(0, 30) : [];
    const { asset, duplicateFile } = await s.assets.create(req.user.id, {
      projectId: q.projectId || null, type: q.type || 'image', name, workspace: q.workspace || 'library', tags,
      buffer: req.body, originalName: decodeURIComponent(req.get('X-Filename') ?? name), changes: 'Original upload',
    });
    res.status(201).json({ asset, duplicateFile });
  }));
  r.post('/assets', json, ah(async (req, res) => {
    const b = validate(req.body, { projectId: { type: 'string' }, type: { type: 'string', required: true }, name: { type: 'string', required: true, max: 160 }, workspace: { type: 'string' }, tags: { type: 'array', of: 'string' }, metadata: { type: 'object' }, source: { type: 'object', maxBytes: 1_000_000 } });
    res.status(201).json((await s.assets.create(req.user.id, b)).asset);
  }));
  r.get('/assets/:id', (req, res) => res.json(s.assets.get(req.user.id, req.params.id)));
  r.patch('/assets/:id', json, (req, res) => res.json(s.assets.update(req.user.id, req.params.id, validate(req.body, {
    name: { type: 'string', max: 160 }, type: { type: 'string' }, tags: { type: 'array', of: 'string', max: 30 }, metadata: { type: 'object' },
    favorite: { type: 'boolean' }, approved: { type: 'boolean' }, projectId: { type: 'string' },
  }))));
  r.delete('/assets/:id', (req, res) => { s.assets.softDelete(req.user.id, req.params.id); res.json({ ok: true }); });
  r.post('/assets/:id/duplicate', json, (req, res) => res.status(201).json(s.assets.duplicate(req.user.id, req.params.id, validate(req.body ?? {}, { projectId: { type: 'string' }, name: { type: 'string', max: 160 } }))));
  r.post('/assets/:id/versions', uploadLimiter, raw, ah(async (req, res) => {
    const isJson = req.is('application/json');
    const body = isJson ? JSON.parse(req.body.toString('utf8') || '{}') : null;
    res.status(201).json(await s.assets.addVersion(req.user.id, req.params.id, isJson
      ? { source: body.source, changes: String(body.changes ?? 'Edited').slice(0, 300), isVariation: !!body.isVariation }
      : { buffer: req.body, changes: String(req.query.changes ?? 'Edited').slice(0, 300), isVariation: bool(req.query.variation) }));
  }));
  r.post('/assets/:id/versions/:n/restore', ah(async (req, res) => res.json(await s.assets.restore(req.user.id, req.params.id, int(req.params.n)))));
  r.get('/assets/:id/compare', (req, res) => res.json(s.assets.compare(req.user.id, req.params.id, int(req.query.a), int(req.query.b))));
  r.get('/assets/:id/file', ah(async (req, res) => {
    const { file, asset } = s.assets.fileFor(req.user.id, req.params.id, int(req.query.v, 0), { preview: bool(req.query.preview) });
    res.setHeader('Content-Type', file.mime);
    res.setHeader('Accept-Ranges', 'bytes');
    // A numbered version never changes; the unversioned URL follows the current version.
    res.setHeader('Cache-Control', req.query.v ? 'private, max-age=31536000, immutable' : 'private, no-cache');
    res.setHeader('ETag', `"${file.id ?? file.storage_key}"`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox");
    if (req.fresh) return res.status(304).end();
    if (bool(req.query.download)) res.setHeader('Content-Disposition', `attachment; filename="${asset.name.replace(/[^\w.\- ]/g, '_')}"`);
    // Single byte ranges, so audio and video can seek.
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.get('Range') ?? '');
    let range;
    if (m && (m[1] || m[2])) {
      const start = m[1] ? +m[1] : Math.max(0, file.size - +m[2]);
      const end = m[1] && m[2] ? Math.min(+m[2], file.size - 1) : file.size - 1;
      if (start > end || start >= file.size) { res.setHeader('Content-Range', `bytes */${file.size}`); return res.status(416).end(); }
      range = { start, end };
      res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${file.size}`);
      res.setHeader('Content-Length', end - start + 1);
    } else res.setHeader('Content-Length', file.size);
    s.storage.stream(file.storage_key, range).on('error', () => res.destroy()).pipe(res);
  }));
  r.post('/assets/:id/export', json, ah(async (req, res) => {
    const b = validate(req.body ?? {}, { format: { type: 'string', max: 10 }, version: { type: 'number', min: 1 } });
    res.status(201).json(await s.exports.exportAsset(req.user.id, req.params.id, b));
  }));
  r.post('/assets/:id/export-upload', uploadLimiter, raw, ah(async (req, res) => {
    const format = String(req.query.format ?? '');
    if (!['png', 'jpeg', 'webp'].includes(format)) throw badRequest('Browser exports support png, jpeg and webp.');
    res.status(201).json(await s.exports.recordUpload(req.user.id, { assetId: req.params.id, format, buffer: req.body }));
  }));

  // ---------- creative identities ----------
  for (const [path, svc] of [['characters', s.identities.characters], ['brands', s.identities.brands]]) {
    r.get(`/${path}`, (req, res) => res.json(svc.list(req.user.id, { projectId: req.query.projectId })));
    r.post(`/${path}`, json, (req, res) => {
      const { projectId, ...rest } = req.body ?? {};
      if (typeof projectId !== 'string') throw badRequest('"projectId" is required.');
      res.status(201).json(svc.create(req.user.id, projectId, rest));
    });
    r.get(`/${path}/:id`, (req, res) => res.json(svc.get(req.user.id, req.params.id)));
    r.patch(`/${path}/:id`, json, (req, res) => {
      const { saveVersion, changes, label, ...patch } = req.body ?? {};
      res.json(svc.update(req.user.id, req.params.id, patch, { saveVersion: !!saveVersion, changes: String(changes ?? 'Saved version').slice(0, 300), label: label ? String(label).slice(0, 80) : null }));
    });
    r.delete(`/${path}/:id`, (req, res) => { svc.softDelete(req.user.id, req.params.id); res.json({ ok: true }); });
    r.post(`/${path}/:id/duplicate`, json, (req, res) => res.status(201).json(svc.duplicate(req.user.id, req.params.id, validate(req.body ?? {}, { name: { type: 'string', max: 120 }, projectId: { type: 'string' } }))));
    r.get(`/${path}/:id/versions`, (req, res) => res.json(svc.versions(req.user.id, req.params.id)));
    r.get(`/${path}/:id/versions/compare`, (req, res) => res.json(svc.compare(req.user.id, req.params.id, int(req.query.a), int(req.query.b))));
    r.post(`/${path}/:id/versions/:n/restore`, (req, res) => res.json(svc.restore(req.user.id, req.params.id, int(req.params.n))));
    r.post(`/${path}/:id/assets`, json, (req, res) => {
      const b = validate(req.body, { assetId: { type: 'string', required: true }, role: { type: 'string', required: true } });
      res.status(201).json(svc.linkAsset(req.user.id, req.params.id, b.assetId, b.role));
    });
    r.delete(`/${path}/:id/assets/:assetId/:role`, (req, res) => res.json(svc.unlinkAsset(req.user.id, req.params.id, req.params.assetId, req.params.role)));
  }

  r.get('/characters/:id/sheet.svg', ah(async (req, res) => {
    const svg = await s.exports.characterSheet(req.user.id, req.params.id);
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Cache-Control', 'no-store');
    res.send(svg);
  }));
  r.post('/characters/:id/export', json, ah(async (req, res) => res.status(201).json(await s.exports.exportCharacter(req.user.id, req.params.id, validate(req.body ?? {}, { format: { type: 'string', enum: ['zip', 'json', 'svg'] } })))));

  /** Preview the compiled prompt without generating (lets users see exactly what is sent). */
  r.post('/characters/:id/prompt', json, (req, res) => {
    const ch = s.identities.characters.get(req.user.id, req.params.id);
    const opts = characterGenOptions(s, req.user.id, ch, req.body ?? {});
    res.json(compileCharacterPrompt(ch, opts));
  });

  /** Generate artwork for a character: new artwork, a variation, or a style transformation. */
  r.post('/characters/:id/generate', genLimiter, json, (req, res) => {
    const u = req.user.id;
    const ch = s.identities.characters.get(u, req.params.id);
    const b = validate(req.body ?? {}, {
      providerId: { type: 'string' }, modelId: { type: 'string' }, aspect: { type: 'string', enum: ['square', 'portrait', 'landscape', 'wide', 'tall'] },
      count: { type: 'number', min: 1, max: 4 }, useReferences: { type: 'boolean' }, targetAssetId: { type: 'string' }, extra: { type: 'string', max: 1000 },
      style: { type: 'object' }, presentation: { type: 'object' },
    });
    const opts = characterGenOptions(s, u, ch, b);
    const { prompt, negativePrompt } = compileCharacterPrompt(ch, opts);
    const refs = b.useReferences === false ? [] : [...ch.assets.reference, ...ch.assets.approved].map((a) => a.id).slice(0, 8);
    const task = refs.length ? 'image-edit' : 'text-to-image';
    const g = s.generations.create(u, {
      projectId: ch.projectId, workspace: 'character', task, providerId: b.providerId, modelId: b.modelId, compiledPrompt: prompt,
      subjectType: 'character', subjectId: ch.id,
      input: { negativePrompt, aspect: b.aspect ?? 'portrait', count: b.count ?? 1, referenceAssetIds: refs, targetAssetId: b.targetAssetId,
        outputType: 'character', outputName: `${ch.name} · ${opts.style?.name ?? 'artwork'}`, styleName: opts.style?.name, tags: ['character', ch.name], identityVersion: ch.currentVersion,
        style: b.style ?? ch.style },
    });
    res.status(202).json(g);
  });

  /** Backstory and personality drafting through a text provider. */
  r.post('/characters/:id/write', genLimiter, json, (req, res) => {
    const u = req.user.id;
    const ch = s.identities.characters.get(u, req.params.id);
    const b = validate(req.body ?? {}, { field: { type: 'string', enum: ['history', 'personality', 'description'], required: true }, guidance: { type: 'string', max: 1000 }, providerId: { type: 'string' }, modelId: { type: 'string' } });
    const { prompt } = compileCharacterPrompt(ch, {});
    const g = s.generations.create(u, {
      projectId: ch.projectId, workspace: 'character', task: 'text', providerId: b.providerId, modelId: b.modelId,
      subjectType: 'character', subjectId: ch.id,
      compiledPrompt: `Write the ${b.field} for this original character in 150-250 words of plain prose (no headings, no lists). Stay consistent with every detail below.\n\n${prompt}\n\nExisting personality: ${ch.personality || 'not set'}\nExisting history: ${ch.history || 'not set'}\n${b.guidance ? `Guidance from the creator: ${b.guidance}` : ''}`,
      input: { field: b.field, system: 'You are a character writer for an original creative project. Never reference existing franchises or copyrighted characters.', maxTokens: 2000 },
    });
    res.status(202).json(g);
  });

  // ---------- graphic design documents ----------
  const designBody = { name: { type: 'string', max: 160 }, doc: { type: 'object', required: true, maxBytes: 1_500_000 }, changes: { type: 'string', max: 300 }, preview: { type: 'string', max: 1_400_000 } };
  r.get('/designs', (req, res) => res.json(s.designs.list(req.user.id, { projectId: req.query.projectId })));
  r.post('/designs', json, ah(async (req, res) => {
    const b = validate(req.body, { ...designBody, projectId: { type: 'string', required: true }, name: { type: 'string', required: true, min: 1, max: 160 } });
    res.status(201).json(await s.designs.create(req.user.id, b));
  }));
  r.get('/designs/:id', (req, res) => res.json(s.designs.get(req.user.id, req.params.id)));
  r.put('/designs/:id', json, ah(async (req, res) => {
    const b = validate(req.body, designBody);
    if (b.name) s.assets.update(req.user.id, req.params.id, { name: b.name });
    res.json(await s.designs.save(req.user.id, req.params.id, b));
  }));
  r.get('/designs/:id/render.svg', ah(async (req, res) => {
    const { svg } = await s.designs.renderSvg(req.user.id, req.params.id, { version: int(req.query.v, 0) || undefined });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; sandbox");
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(svg);
  }));
  r.post('/designs/:id/export', json, ah(async (req, res) => {
    const b = validate(req.body ?? {}, { format: { type: 'string', enum: ['svg', 'json'] } });
    res.status(201).json(await s.exports.exportDesign(req.user.id, req.params.id, b));
  }));
  r.post('/designs/:id/export-upload', uploadLimiter, raw, ah(async (req, res) => {
    const format = String(req.query.format ?? '');
    if (!['png', 'jpeg', 'webp', 'pdf'].includes(format)) throw badRequest('Browser design exports support png, jpeg, webp and pdf.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('No file was received.');
    res.status(201).json(await s.exports.recordDesignUpload(req.user.id, req.params.id, { format, buffer: req.body }));
  }));

  // ---------- website documents ----------
  const siteBody = { name: { type: 'string', max: 160 }, site: { type: 'object', required: true, maxBytes: 1_500_000 }, changes: { type: 'string', max: 300 } };
  r.get('/websites', (req, res) => res.json(s.websites.list(req.user.id, { projectId: req.query.projectId })));
  r.post('/websites', json, ah(async (req, res) => {
    const b = validate(req.body, { ...siteBody, projectId: { type: 'string', required: true }, name: { type: 'string', required: true, min: 1, max: 160 } });
    res.status(201).json(await s.websites.create(req.user.id, b));
  }));
  r.get('/websites/:id', (req, res) => res.json(s.websites.get(req.user.id, req.params.id)));
  r.put('/websites/:id', json, ah(async (req, res) => {
    const b = validate(req.body, siteBody);
    if (b.name) s.assets.update(req.user.id, req.params.id, { name: b.name });
    res.json(await s.websites.save(req.user.id, req.params.id, b));
  }));
  /** Page preview in a browser tab. Sandboxed: custom HTML in the site cannot run scripts here. */
  r.get('/websites/:id/pages/:path', (req, res) => {
    const html = s.websites.renderPage(req.user.id, req.params.id, String(req.params.path).replace(/\.html$/, ''));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data: https:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; sandbox allow-same-origin");
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(html);
  });
  r.post('/websites/:id/generate', genLimiter, json, (req, res) => {
    const b = validate(req.body ?? {}, { brief: { type: 'string', required: true, min: 10, max: 2000 }, pageId: { type: 'string' }, providerId: { type: 'string' }, modelId: { type: 'string' } });
    res.status(202).json(s.websites.generatePage(req.user.id, req.params.id, b));
  });
  r.post('/websites/:id/export', json, ah(async (req, res) => {
    const b = validate(req.body ?? {}, { format: { type: 'string', enum: ['zip', 'react', 'json'] } });
    res.status(201).json(await s.exports.exportWebsite(req.user.id, req.params.id, b));
  }));

  // ---------- app design documents ----------
  const appBody = { name: { type: 'string', max: 160 }, doc: { type: 'object', required: true, maxBytes: 1_500_000 }, changes: { type: 'string', max: 300 } };
  r.get('/app-designs', (req, res) => res.json(s.appDesigns.list(req.user.id, { projectId: req.query.projectId })));
  r.post('/app-designs', json, ah(async (req, res) => {
    const b = validate(req.body, { ...appBody, projectId: { type: 'string', required: true }, name: { type: 'string', required: true, min: 1, max: 160 } });
    res.status(201).json(await s.appDesigns.create(req.user.id, b));
  }));
  r.get('/app-designs/:id', (req, res) => res.json(s.appDesigns.get(req.user.id, req.params.id)));
  r.put('/app-designs/:id', json, ah(async (req, res) => {
    const b = validate(req.body, appBody);
    if (b.name) s.assets.update(req.user.id, req.params.id, { name: b.name });
    res.json(await s.appDesigns.save(req.user.id, req.params.id, b));
  }));
  r.get('/app-designs/:id/audit', (req, res) => res.json(s.appDesigns.audit(req.user.id, req.params.id)));
  /** Screen preview in a browser tab. Sandboxed with no scripts. */
  r.get('/app-designs/:id/screens/:screenId', (req, res) => {
    const html = s.appDesigns.renderScreen(req.user.id, req.params.id, req.params.screenId);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; sandbox allow-same-origin");
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(html);
  });
  r.post('/app-designs/:id/generate', genLimiter, json, (req, res) => {
    const b = validate(req.body ?? {}, { brief: { type: 'string', required: true, min: 10, max: 2000 }, screenId: { type: 'string' }, providerId: { type: 'string' }, modelId: { type: 'string' } });
    res.status(202).json(s.appDesigns.generateScreen(req.user.id, req.params.id, b));
  });
  r.post('/app-designs/:id/export', json, ah(async (req, res) => {
    const b = validate(req.body ?? {}, { format: { type: 'string', enum: ['zip', 'react', 'tokens', 'json'] } });
    res.status(201).json(await s.exports.exportAppDesign(req.user.id, req.params.id, b));
  }));

  // ---------- music studio ----------
  const songBody = { name: { type: 'string', max: 160 }, song: { type: 'object', required: true, maxBytes: 1_500_000 }, changes: { type: 'string', max: 300 } };
  r.get('/music', (req, res) => res.json(s.music.list(req.user.id, { projectId: req.query.projectId })));
  r.post('/music', json, ah(async (req, res) => {
    const b = validate(req.body, { ...songBody, projectId: { type: 'string', required: true }, name: { type: 'string', required: true, min: 1, max: 160 } });
    res.status(201).json(await s.music.create(req.user.id, b));
  }));
  r.get('/music/:id', (req, res) => res.json(s.music.get(req.user.id, req.params.id)));
  r.put('/music/:id', json, ah(async (req, res) => {
    const b = validate(req.body, songBody);
    if (b.name) s.assets.update(req.user.id, req.params.id, { name: b.name });
    res.json(await s.music.save(req.user.id, req.params.id, b));
  }));
  r.post('/music/:id/generate', genLimiter, json, (req, res) => {
    const b = validate(req.body ?? {}, { kind: { type: 'string', enum: ['music', 'sfx', 'voice'] }, brief: { type: 'string', max: 4000 }, durationSec: { type: 'number', min: 0.5, max: 600 }, instrumental: { type: 'boolean' }, voiceId: { type: 'string', max: 64 }, providerId: { type: 'string' }, modelId: { type: 'string' } });
    res.status(202).json(s.music.generate(req.user.id, req.params.id, b));
  });
  r.post('/music/:id/export', json, ah(async (req, res) => {
    const b = validate(req.body ?? {}, { format: { type: 'string', enum: ['mid', 'json'] }, trackId: { type: 'string' } });
    res.status(201).json(await s.exports.exportMusic(req.user.id, req.params.id, b));
  }));
  r.post('/music/:id/render-upload', uploadLimiter, raw, ah(async (req, res) => {
    const format = String(req.query.format ?? '');
    if (!['wav', 'stems'].includes(format)) throw badRequest('Rendered music uploads are wav or stems.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('No file was received.');
    res.status(201).json(await s.exports.recordMusicRender(req.user.id, req.params.id, { format, buffer: req.body }));
  }));

  // ---------- video studio ----------
  const videoBody = { name: { type: 'string', max: 160 }, video: { type: 'object', required: true, maxBytes: 1_500_000 }, changes: { type: 'string', max: 300 } };
  r.get('/videos', (req, res) => res.json(s.videos.list(req.user.id, { projectId: req.query.projectId })));
  r.post('/videos', json, ah(async (req, res) => {
    const b = validate(req.body, { ...videoBody, projectId: { type: 'string', required: true }, name: { type: 'string', required: true, min: 1, max: 160 } });
    res.status(201).json(await s.videos.create(req.user.id, b));
  }));
  r.get('/videos/:id', (req, res) => res.json(s.videos.get(req.user.id, req.params.id)));
  r.put('/videos/:id', json, ah(async (req, res) => {
    const b = validate(req.body, videoBody);
    if (b.name) s.assets.update(req.user.id, req.params.id, { name: b.name });
    res.json(await s.videos.save(req.user.id, req.params.id, b));
  }));
  r.post('/videos/:id/generate', genLimiter, json, (req, res) => {
    const b = validate(req.body ?? {}, { kind: { type: 'string', required: true, enum: ['storyboard', 'frame', 'clip', 'voice'] }, sceneId: { type: 'string', max: 40 }, brief: { type: 'string', max: 4000 }, sceneCount: { type: 'number', min: 1, max: 20 }, seconds: { type: 'number', min: 5, max: 600 }, durationSec: { type: 'number', min: 1, max: 60 }, voiceId: { type: 'string', max: 64 }, providerId: { type: 'string' }, modelId: { type: 'string' } });
    res.status(202).json(s.videos.generate(req.user.id, req.params.id, b));
  });
  r.post('/videos/:id/export', json, ah(async (req, res) => {
    const b = validate(req.body ?? {}, { format: { type: 'string', enum: ['json', 'srt', 'storyboard'] } });
    res.status(201).json(await s.exports.exportVideo(req.user.id, req.params.id, b));
  }));
  r.post('/videos/:id/render-upload', uploadLimiter, raw, ah(async (req, res) => {
    const format = String(req.query.format ?? '');
    if (!['mp4', 'webm', 'gif'].includes(format)) throw badRequest('Rendered video uploads are mp4, webm or gif.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('No file was received.');
    res.status(201).json(await s.exports.recordVideoRender(req.user.id, req.params.id, { format, buffer: req.body }));
  }));

  // ---------- image studio (photo edits) ----------
  const photoBody = { name: { type: 'string', max: 160 }, photo: { type: 'object', required: true, maxBytes: 1_500_000 }, changes: { type: 'string', max: 300 } };
  r.get('/photos', (req, res) => res.json(s.photos.list(req.user.id, { projectId: req.query.projectId })));
  r.post('/photos', json, ah(async (req, res) => {
    const b = validate(req.body, { ...photoBody, photo: { type: 'object', maxBytes: 1_500_000 }, projectId: { type: 'string', required: true }, fromAssetId: { type: 'string' } });
    if (!b.photo && !b.fromAssetId) throw badRequest('Choose a photo or start a blank canvas.');
    res.status(201).json(await s.photos.create(req.user.id, b));
  }));
  r.get('/photos/image-size/:assetId', ah(async (req, res) => res.json(await s.photos.size(req.user.id, req.params.assetId))));
  r.get('/photos/:id', (req, res) => res.json(s.photos.get(req.user.id, req.params.id)));
  r.put('/photos/:id', json, ah(async (req, res) => {
    const b = validate(req.body, photoBody);
    if (b.name) s.assets.update(req.user.id, req.params.id, { name: b.name });
    res.json(await s.photos.save(req.user.id, req.params.id, b));
  }));
  r.post('/photos/:id/generate', genLimiter, json, (req, res) => {
    const b = validate(req.body ?? {}, { kind: { type: 'string', required: true, enum: ['layer', 'edit'] }, layerId: { type: 'string', max: 40 }, prompt: { type: 'string', required: true, min: 3, max: 4000 }, brandId: { type: 'string' }, providerId: { type: 'string' }, modelId: { type: 'string' } });
    res.status(202).json(s.photos.generate(req.user.id, req.params.id, b));
  });
  r.post('/photos/:id/export', json, ah(async (req, res) => {
    const b = validate(req.body ?? {}, { format: { type: 'string', enum: ['json'] } });
    res.status(201).json(await s.exports.exportPhoto(req.user.id, req.params.id, b));
  }));
  r.post('/photos/:id/render-upload', uploadLimiter, raw, ah(async (req, res) => {
    const format = String(req.query.format ?? '');
    if (!['png', 'jpeg', 'webp'].includes(format)) throw badRequest('Rendered photo uploads are png, jpeg or webp.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('No file was received.');
    res.status(201).json(await s.exports.recordPhotoRender(req.user.id, req.params.id, { format, buffer: req.body }));
  }));

  // ---------- marketing studio (campaigns) ----------
  const campaignBody = { name: { type: 'string', max: 160 }, campaign: { type: 'object', required: true, maxBytes: 1_500_000 }, changes: { type: 'string', max: 300 } };
  r.get('/campaigns', (req, res) => res.json(s.campaigns.list(req.user.id, { projectId: req.query.projectId })));
  r.post('/campaigns', json, ah(async (req, res) => {
    const b = validate(req.body, { ...campaignBody, projectId: { type: 'string', required: true }, name: { type: 'string', required: true, min: 1, max: 160 } });
    res.status(201).json(await s.campaigns.create(req.user.id, b));
  }));
  r.get('/campaigns/:id', (req, res) => res.json(s.campaigns.get(req.user.id, req.params.id)));
  r.get('/campaigns/:id/linked', (req, res) => res.json(s.campaigns.linked(req.user.id, req.params.id)));
  r.put('/campaigns/:id', json, ah(async (req, res) => {
    const b = validate(req.body, campaignBody);
    if (b.name) s.assets.update(req.user.id, req.params.id, { name: b.name });
    res.json(await s.campaigns.save(req.user.id, req.params.id, b));
  }));
  r.post('/campaigns/:id/generate', genLimiter, json, (req, res) => {
    const b = validate(req.body ?? {}, { kind: { type: 'string', required: true, enum: ['plan', 'copy', 'visual'] }, deliverableIds: { type: 'array', of: 'string', max: 200 }, count: { type: 'number', min: 1, max: 20 }, guidance: { type: 'string', max: 2000 }, providerId: { type: 'string' }, modelId: { type: 'string' } });
    res.status(202).json(s.campaigns.generate(req.user.id, req.params.id, b));
  });
  r.post('/campaigns/:id/build', json, ah(async (req, res) => {
    const b = validate(req.body ?? {}, { deliverableIds: { type: 'array', of: 'string', max: 200 }, rebuild: { type: 'boolean' } });
    res.status(201).json(await s.campaigns.build(req.user.id, req.params.id, b));
  }));
  r.post('/campaigns/:id/export', json, ah(async (req, res) => {
    const b = validate(req.body ?? {}, { format: { type: 'string', enum: ['bundle', 'json', 'ics', 'csv'] } });
    res.status(201).json(await s.exports.exportCampaign(req.user.id, req.params.id, b));
  }));
  r.post('/campaigns/:id/render-upload', uploadLimiter, raw, ah(async (req, res) => {
    const format = String(req.query.format ?? '');
    const deliverableId = String(req.query.deliverableId ?? '');
    if (!['png', 'jpeg', 'webp', 'pdf'].includes(format)) throw badRequest('Rendered deliverables are png, jpeg, webp or pdf.');
    if (!/^[\w-]{1,40}$/.test(deliverableId)) throw badRequest('Say which deliverable this render is for.');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('No file was received.');
    res.status(201).json(await s.exports.recordCampaignRender(req.user.id, req.params.id, { deliverableId, format, buffer: req.body }));
  }));

  // ---------- game studio ----------
  const gameBody = { name: { type: 'string', max: 160 }, game: { type: 'object', required: true, maxBytes: 3_000_000 }, changes: { type: 'string', max: 300 } };
  r.get('/games', (req, res) => res.json(s.games.list(req.user.id, { projectId: req.query.projectId })));
  r.post('/games', json, ah(async (req, res) => {
    const b = validate(req.body, { ...gameBody, projectId: { type: 'string', required: true }, name: { type: 'string', required: true, min: 1, max: 160 } });
    res.status(201).json(await s.games.create(req.user.id, b));
  }));
  r.get('/games/:id', (req, res) => res.json(s.games.get(req.user.id, req.params.id)));
  r.get('/games/:id/build', (req, res) => res.json(s.games.build(req.user.id, req.params.id)));
  r.put('/games/:id', json, ah(async (req, res) => {
    const b = validate(req.body, gameBody);
    s.games.get(req.user.id, req.params.id);
    if (b.name) s.assets.update(req.user.id, req.params.id, { name: b.name });
    res.json(await s.games.save(req.user.id, req.params.id, b));
  }));
  r.post('/games/:id/generate', genLimiter, json, (req, res) => {
    const b = validate(req.body ?? {}, { kind: { type: 'string', required: true, enum: ['design', 'level', 'script', 'icon'] }, brief: { type: 'string', max: 4000 }, levels: { type: 'number', min: 1, max: 4 }, scriptKind: { type: 'string', enum: ['server', 'client', 'module'] }, providerId: { type: 'string' }, modelId: { type: 'string' } });
    res.status(202).json(s.games.generate(req.user.id, req.params.id, b));
  });
  r.post('/games/:id/export', json, ah(async (req, res) => {
    const b = validate(req.body ?? {}, { format: { type: 'string', enum: ['rojo', 'rbxlx', 'web', 'json'] } });
    res.status(201).json(await s.exports.exportGame(req.user.id, req.params.id, b));
  }));

  // ---------- generic generation (Image Studio and future workspaces) ----------
  r.post('/generations', genLimiter, json, (req, res) => {
    const u = req.user.id;
    const b = validate(req.body, {
      projectId: { type: 'string' }, workspace: { type: 'string', required: true }, task: { type: 'string', required: true, enum: ['text-to-image', 'image-edit', 'text'] },
      prompt: { type: 'string', required: true, min: 3, max: 8000 }, providerId: { type: 'string' }, modelId: { type: 'string' },
      style: { type: 'object' }, paletteId: { type: 'string' }, brandId: { type: 'string' }, aspect: { type: 'string' }, count: { type: 'number', min: 1, max: 4 },
      referenceAssetIds: { type: 'array', of: 'string', max: 8 }, outputType: { type: 'string' }, outputName: { type: 'string', max: 120 }, targetAssetId: { type: 'string' },
    });
    const style = b.style?.styleId ? s.library.styles.resolve(u, b.style) : null;
    const palette = b.paletteId ? s.library.palettes.get(u, b.paletteId) : null;
    const brand = b.brandId ? s.identities.brands.get(u, b.brandId) : null;
    const g = s.generations.create(u, {
      projectId: b.projectId, workspace: b.workspace, task: b.task, providerId: b.providerId, modelId: b.modelId,
      compiledPrompt: b.task === 'text' ? b.prompt : compileImagePrompt({ prompt: b.prompt, style, palette, brand }),
      subjectType: brand ? 'brand' : null, subjectId: brand?.id ?? null,
      input: { aspect: b.aspect ?? 'square', count: b.count ?? 1, referenceAssetIds: b.referenceAssetIds ?? [], outputType: b.outputType ?? 'image', outputName: b.outputName ?? b.prompt.slice(0, 40), styleName: style?.name, targetAssetId: b.targetAssetId, tags: [b.workspace] },
    });
    res.status(202).json(g);
  });
  r.get('/generations', (req, res) => res.json(s.generations.list(req.user.id, { projectId: req.query.projectId, workspace: req.query.workspace, status: req.query.status, subjectId: req.query.subjectId, limit: int(req.query.limit, 30), offset: int(req.query.offset, 0) })));
  r.get('/generations/:id', (req, res) => res.json(s.generations.get(req.user.id, req.params.id)));
  r.post('/generations/:id/retry', genLimiter, (req, res) => res.status(202).json(s.generations.retry(req.user.id, req.params.id)));
  r.post('/generations/:id/cancel', (req, res) => res.json(s.generations.cancel(req.user.id, req.params.id)));

  // ---------- providers (status only; keys never leave the server) ----------
  r.get('/providers', (req, res) => res.json({ providers: s.registry.profiles(), usage: s.generations.usageSummary(req.user.id) }));

  // ---------- libraries ----------
  r.get('/styles', (req, res) => res.json(s.library.styles.list(req.user.id)));
  r.get('/styles/:id', (req, res) => res.json(s.library.styles.get(req.user.id, req.params.id)));
  r.post('/styles/resolve', json, (req, res) => res.json(s.library.styles.resolve(req.user.id, req.body ?? {})));
  r.post('/styles', json, (req, res) => res.status(201).json(s.library.styles.create(req.user.id, validate(req.body, { name: { type: 'string', required: true, max: 80 }, category: { type: 'string', max: 40 }, description: { type: 'string', max: 1000 }, definition: { type: 'object', required: true }, influences: { type: 'array', max: 3 }, parentId: { type: 'string' } }))));
  r.patch('/styles/:id', json, (req, res) => res.json(s.library.styles.update(req.user.id, req.params.id, req.body ?? {})));
  r.delete('/styles/:id', (req, res) => { s.library.styles.remove(req.user.id, req.params.id); res.json({ ok: true }); });

  r.get('/palettes', (req, res) => res.json(s.library.palettes.list(req.user.id)));
  r.post('/palettes', json, (req, res) => res.status(201).json(s.library.palettes.create(req.user.id, validate(req.body, { name: { type: 'string', required: true, max: 80 }, colors: { type: 'object', required: true }, adjustments: { type: 'object' }, finish: { type: 'string', enum: FINISHES } }))));
  r.patch('/palettes/:id', json, (req, res) => res.json(s.library.palettes.update(req.user.id, req.params.id, req.body ?? {})));
  r.delete('/palettes/:id', (req, res) => { s.library.palettes.remove(req.user.id, req.params.id); res.json({ ok: true }); });

  r.get('/templates', (req, res) => res.json(s.library.templates.list(req.user.id, { workspace: req.query.workspace })));
  r.post('/templates', json, (req, res) => res.status(201).json(s.library.templates.create(req.user.id, validate(req.body, { workspace: { type: 'string', required: true }, name: { type: 'string', required: true, max: 80 }, description: { type: 'string', max: 500 }, data: { type: 'object', maxBytes: 200000 } }))));
  r.delete('/templates/:id', (req, res) => { s.library.templates.remove(req.user.id, req.params.id); res.json({ ok: true }); });

  // ---------- exports ----------
  r.get('/exports', (req, res) => res.json(s.exports.list(req.user.id, { projectId: req.query.projectId, limit: int(req.query.limit, 20) })));
  r.get('/exports/:id/download', ah(async (req, res) => {
    const f = s.exports.fileFor(req.user.id, req.params.id);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Length', f.size);
    res.setHeader('Content-Disposition', `attachment; filename="${f.name.replace(/[^\w.\- ]/g, '_')}"`);
    s.storage.stream(f.storage_key).on('error', () => res.destroy()).pipe(res);
  }));

  r.use(() => { throw notFound('Endpoint'); });
  return r;
}

function characterGenOptions(s, ownerId, ch, body) {
  const styleSel = body.style?.styleId ? body.style : ch.style;
  const style = styleSel?.styleId ? s.library.styles.resolve(ownerId, styleSel) : null;
  let palette = ch.palette?.colors ? ch.palette : null;
  if (!palette && ch.palette?.paletteId) palette = s.library.palettes.get(ownerId, ch.palette.paletteId);
  return { style, palette, presentation: body.presentation, extra: body.extra };
}
