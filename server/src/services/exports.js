import { newId, now, notFound, badRequest } from '../lib/util.js';
import { createZip } from '../lib/zip.js';
import { renderCharacterSheet } from './characterSheet.js';
import { jpegToPdf } from '../lib/pdf.js';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'application/json': 'json', 'application/zip': 'zip', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/flac': 'flac', 'audio/midi': 'mid', 'video/mp4': 'mp4', 'video/webm': 'webm', 'application/pdf': 'pdf', 'text/calendar': 'ics', 'text/csv': 'csv', 'application/x-roblox-place': 'rbxlx' };
const safeName = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'export';

/**
 * Export management. Server-side exports: original files, editable JSON, SVG dossier sheets and
 * ZIP bundles. Raster format conversion (PNG to JPEG/WebP) runs in the browser and is uploaded
 * back through recordUpload so it appears in export history.
 */
export function exportService(db, { assets, identities, projects, library, storage, versions, designs, websites, appDesigns, music, videos, photos, campaigns, games }) {
  const record = async (ownerId, { projectId, subjectType, subjectId, format, buffer, name }) => {
    const { file } = await assets.storeFile(ownerId, buffer, name);
    const id = newId('exp');
    db.prepare('INSERT INTO exports (id, owner_id, project_id, subject_type, subject_id, format, file_id, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, ownerId, projectId ?? null, subjectType, subjectId, format, file.id, name, now());
    return svc.get(ownerId, id);
  };

  const characterBundle = async (ownerId, ch) => {
    const style = ch.style?.styleId ? library.styles.resolve(ownerId, ch.style) : null;
    const hero = ch.assets.approved[0] ?? ch.assets.artwork[0];
    let artwork = null;
    if (hero?.current?.file && hero.current.file.mime.startsWith('image/') && hero.current.file.size < 3_000_000) {
      artwork = await assets.readCurrentBuffer(ownerId, hero.id);
    }
    let palette = ch.palette;
    if (!palette?.colors && palette?.paletteId) { try { palette = library.palettes.get(ownerId, palette.paletteId); } catch { /* palette deleted */ } }
    const sheet = renderCharacterSheet(ch, { styleName: style?.name, palette, artwork });
    const identity = {
      format: 'creative-studio.character', schemaVersion: 1, exportedAt: now(),
      character: Object.fromEntries(Object.entries(ch).filter(([k]) => !['assets', 'ownerId'].includes(k))),
      resolvedStyle: style, versions: identities.characters.versions(ownerId, ch.id).map((v) => ({ versionNumber: v.versionNumber, changes: v.changes, createdAt: v.createdAt })),
      assets: Object.fromEntries(Object.entries(ch.assets).map(([role, list]) => [role, list.map((a) => ({ id: a.id, name: a.name, version: a.currentVersion }))])),
    };
    return { sheet, identity };
  };

  const svc = {
    get(ownerId, id) {
      const r = db.prepare('SELECT e.*, f.mime, f.size FROM exports e LEFT JOIN files f ON f.id = e.file_id WHERE e.id = ? AND e.owner_id = ?').get(id, ownerId);
      if (!r) throw notFound('Export');
      return { id: r.id, projectId: r.project_id, subjectType: r.subject_type, subjectId: r.subject_id, format: r.format, name: r.name, mime: r.mime, size: r.size, createdAt: r.created_at, downloadUrl: `/api/exports/${r.id}/download` };
    },
    list(ownerId, { projectId, limit = 20 } = {}) {
      const rows = projectId
        ? db.prepare('SELECT id FROM exports WHERE owner_id = ? AND project_id = ? ORDER BY created_at DESC LIMIT ?').all(ownerId, projectId, limit)
        : db.prepare('SELECT id FROM exports WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?').all(ownerId, Math.min(limit, 100));
      return rows.map((r) => svc.get(ownerId, r.id));
    },
    fileFor(ownerId, id) {
      const r = db.prepare('SELECT e.name, f.* FROM exports e JOIN files f ON f.id = e.file_id WHERE e.id = ? AND e.owner_id = ?').get(id, ownerId);
      if (!r) throw notFound('Export');
      return r;
    },

    async exportAsset(ownerId, assetId, { format, version } = {}) {
      const a = assets.get(ownerId, assetId);
      const { file } = assets.fileFor(ownerId, assetId, version);
      const ext = EXT[file.mime];
      if (format === 'json') {
        const v = a.versions.find((x) => x.versionNumber === (version ?? a.currentVersion));
        const body = JSON.stringify({ format: 'creative-studio.asset', asset: { ...a, versions: undefined }, version: v }, null, 2);
        return record(ownerId, { projectId: a.projectId, subjectType: 'asset', subjectId: a.id, format: 'json', buffer: Buffer.from(body), name: `${safeName(a.name)}.json` });
      }
      if (format && format !== ext && !(format === 'jpeg' && ext === 'jpg')) {
        throw badRequest(`Converting ${ext ?? 'this file'} to ${format} happens in the browser. Use the export panel, which converts and uploads the result.`);
      }
      return record(ownerId, { projectId: a.projectId, subjectType: 'asset', subjectId: a.id, format: ext, buffer: await storage.get(file.storage_key), name: `${safeName(a.name)}-v${version ?? a.currentVersion}.${ext}` });
    },

    /** Stores a browser-converted export (e.g. WebP) after validating its real file type. */
    async recordUpload(ownerId, { assetId, format, buffer }) {
      const a = assets.get(ownerId, assetId);
      return record(ownerId, { projectId: a.projectId, subjectType: 'asset', subjectId: a.id, format, buffer, name: `${safeName(a.name)}.${format === 'jpeg' ? 'jpg' : format}` });
    },

    async characterSheet(ownerId, characterId) {
      const ch = identities.characters.get(ownerId, characterId);
      return (await characterBundle(ownerId, ch)).sheet;
    },

    async exportCharacter(ownerId, characterId, { format = 'zip' } = {}) {
      const ch = identities.characters.get(ownerId, characterId);
      const { sheet, identity } = await characterBundle(ownerId, ch);
      const base = safeName(ch.name);
      if (format === 'json') return record(ownerId, { projectId: ch.projectId, subjectType: 'character', subjectId: ch.id, format, buffer: Buffer.from(JSON.stringify(identity, null, 2)), name: `${base}-identity.json` });
      if (format === 'svg') return record(ownerId, { projectId: ch.projectId, subjectType: 'character', subjectId: ch.id, format, buffer: Buffer.from(sheet), name: `${base}-dossier.svg` });
      if (format !== 'zip') throw badRequest('Character exports: json, svg or zip.');
      const entries = [{ name: `${base}/identity.json`, data: JSON.stringify(identity, null, 2) }, { name: `${base}/dossier.svg`, data: sheet }];
      for (const [role, list] of Object.entries(ch.assets)) {
        for (const a of list) {
          if (!a.current?.file) continue;
          const { buffer, mime } = await assets.readCurrentBuffer(ownerId, a.id);
          entries.push({ name: `${base}/${role}/${safeName(a.name)}-v${a.currentVersion}.${EXT[mime] ?? 'bin'}`, data: buffer });
        }
      }
      return record(ownerId, { projectId: ch.projectId, subjectType: 'character', subjectId: ch.id, format: 'zip', buffer: createZip(entries), name: `${base}-character-pack.zip` });
    },

    /** Server-side design exports: standalone SVG or the editable document as JSON. */
    async exportDesign(ownerId, designId, { format = 'svg' } = {}) {
      const { asset, doc, svg } = await designs.renderSvg(ownerId, designId);
      const base = `${safeName(asset.name)}-v${asset.currentVersion}`;
      const common = { projectId: asset.projectId, subjectType: 'design', subjectId: asset.id, format };
      if (format === 'svg') return record(ownerId, { ...common, buffer: Buffer.from(svg), name: `${base}.svg` });
      if (format === 'json') return record(ownerId, { ...common, buffer: Buffer.from(JSON.stringify({ format: 'creative-studio.design', schemaVersion: 1, exportedAt: now(), name: asset.name, version: asset.currentVersion, document: doc }, null, 2)), name: `${base}.json` });
      throw badRequest('Server design exports: svg or json. PNG, JPEG, WebP and PDF are rendered in the browser.');
    },

    /** Stores a browser-rendered design. For PDF the browser sends a JPEG that is placed on a page at the design's size. */
    async recordDesignUpload(ownerId, designId, { format, buffer }) {
      const a = designs.get(ownerId, designId);
      const base = `${safeName(a.name)}-v${a.currentVersion}`;
      let out = buffer;
      if (format === 'pdf') {
        if (buffer[0] !== 0xff || buffer[1] !== 0xd8) throw badRequest('PDF export expects a JPEG rendering of the design.');
        const { width = 1080, height = 1080 } = a.metadata ?? {};
        out = jpegToPdf(buffer, { widthPt: width * 0.75, heightPt: height * 0.75, title: a.name });
      }
      return record(ownerId, { projectId: a.projectId, subjectType: 'design', subjectId: a.id, format, buffer: out, name: `${base}.${format === 'jpeg' ? 'jpg' : format}` });
    },

    /** Website source export (static HTML, React project or JSON), recorded in export history. */
    async exportWebsite(ownerId, websiteId, { format = 'zip' } = {}) {
      const a = websites.get(ownerId, websiteId);
      const { name, buffer } = await websites.exportFiles(ownerId, websiteId, { format });
      return record(ownerId, { projectId: a.projectId, subjectType: 'website', subjectId: a.id, format, buffer, name });
    },

    /** App design export (HTML prototype, React project, design tokens or JSON), recorded in export history. */
    async exportAppDesign(ownerId, appId, { format = 'zip' } = {}) {
      const a = appDesigns.get(ownerId, appId);
      const { name, buffer } = await appDesigns.exportFiles(ownerId, appId, { format });
      return record(ownerId, { projectId: a.projectId, subjectType: 'app-design', subjectId: a.id, format, buffer, name });
    },

    /** Music exports: MIDI and JSON from the server; WAV mixdowns and stems rendered in the browser. */
    async exportMusic(ownerId, songId, { format = 'mid', trackId } = {}) {
      const a = music.get(ownerId, songId);
      const { name, buffer } = music.exportFiles(ownerId, songId, { format, trackId });
      return record(ownerId, { projectId: a.projectId, subjectType: 'music-project', subjectId: a.id, format, buffer, name });
    },
    async recordMusicRender(ownerId, songId, { format, buffer }) {
      const { name, mixAssetId } = await music.recordRender(ownerId, songId, { format, buffer });
      const a = music.get(ownerId, songId);
      return { ...(await record(ownerId, { projectId: a.projectId, subjectType: 'music-project', subjectId: a.id, format, buffer, name })), mixAssetId };
    },

    async exportVideo(ownerId, videoId, { format = 'json' } = {}) {
      const a = videos.get(ownerId, videoId);
      const { name, buffer } = await videos.exportFiles(ownerId, videoId, { format });
      return record(ownerId, { projectId: a.projectId, subjectType: 'video-project', subjectId: a.id, format, buffer, name });
    },
    async recordVideoRender(ownerId, videoId, { format, buffer }) {
      const { name, renderAssetId } = await videos.recordRender(ownerId, videoId, { format, buffer });
      const a = videos.get(ownerId, videoId);
      return { ...(await record(ownerId, { projectId: a.projectId, subjectType: 'video-project', subjectId: a.id, format, buffer, name })), renderAssetId };
    },

    exportPhoto(ownerId, photoId, { format = 'json' } = {}) {
      const a = photos.get(ownerId, photoId);
      const { name, buffer } = photos.exportFiles(ownerId, photoId, { format });
      return record(ownerId, { projectId: a.projectId, subjectType: 'photo-edit', subjectId: a.id, format, buffer, name });
    },
    async recordPhotoRender(ownerId, photoId, { format, buffer }) {
      const { name, renderAssetId } = await photos.recordRender(ownerId, photoId, { format, buffer });
      const a = photos.get(ownerId, photoId);
      return { ...(await record(ownerId, { projectId: a.projectId, subjectType: 'photo-edit', subjectId: a.id, format, buffer, name })), renderAssetId };
    },

    async exportCampaign(ownerId, campaignId, { format = 'bundle' } = {}) {
      const a = campaigns.get(ownerId, campaignId);
      const { name, buffer } = await campaigns.exportFiles(ownerId, campaignId, { format });
      return record(ownerId, { projectId: a.projectId, subjectType: 'campaign', subjectId: a.id, format, buffer, name });
    },
    async recordCampaignRender(ownerId, campaignId, { deliverableId, format, buffer }) {
      const { name, buffer: out, renderAssetId } = await campaigns.recordRender(ownerId, campaignId, { deliverableId, format, buffer });
      const a = campaigns.get(ownerId, campaignId);
      return { ...(await record(ownerId, { projectId: a.projectId, subjectType: 'campaign', subjectId: a.id, format, buffer: out, name })), renderAssetId: renderAssetId ?? null };
    },

    /** Game exports: Rojo project ZIP, .rbxlx place, web game ZIP and JSON. */
    async exportGame(ownerId, gameId, { format = 'rojo' } = {}) {
      const a = games.get(ownerId, gameId);
      const { name, buffer } = await games.exportFiles(ownerId, gameId, { format });
      return record(ownerId, { projectId: a.projectId, subjectType: 'game-project', subjectId: a.id, format, buffer, name });
    },

    /** Full project bundle: metadata, identities, and every asset's current file and source. */
    async exportProject(ownerId, projectId) {
      const p = projects.require(ownerId, projectId);
      const base = safeName(p.name);
      const chars = identities.characters.list(ownerId, { projectId }).map((c) => identities.characters.get(ownerId, c.id));
      const brands = identities.brands.list(ownerId, { projectId }).map((b) => identities.brands.get(ownerId, b.id));
      const list = assets.list(ownerId, { projectId, limit: 200 }).items;
      const entries = [{ name: `${base}/project.json`, data: JSON.stringify({
        format: 'creative-studio.project', schemaVersion: 1, exportedAt: now(), project: p,
        versions: versions.list(ownerId, 'project', projectId).map((v) => ({ versionNumber: v.versionNumber, changes: v.changes, createdAt: v.createdAt })),
        characters: chars.map(({ assets: _a, ...c }) => c), brands: brands.map(({ assets: _a, ...b }) => b),
        assets: list.map((a) => ({ id: a.id, name: a.name, type: a.type, workspace: a.workspace, tags: a.tags, version: a.currentVersion, metadata: a.metadata })),
      }, null, 2) }];
      for (const a of list) {
        if (a.current?.source) entries.push({ name: `${base}/sources/${safeName(a.name)}-${a.id}.json`, data: JSON.stringify(a.current.source, null, 2) });
        if (!a.current?.file) continue;
        const { buffer, mime } = await assets.readCurrentBuffer(ownerId, a.id);
        entries.push({ name: `${base}/assets/${a.type}/${safeName(a.name)}-${a.id}.${EXT[mime] ?? 'bin'}`, data: buffer });
      }
      for (const a of list.filter((x) => x.type === 'design')) {
        const { svg } = await designs.renderSvg(ownerId, a.id);
        entries.push({ name: `${base}/designs/${safeName(a.name)}-${a.id}.svg`, data: svg });
      }
      for (const a of list.filter((x) => x.type === 'website')) {
        const { buffer } = await websites.exportFiles(ownerId, a.id, { format: 'zip' });
        entries.push({ name: `${base}/websites/${safeName(a.name)}-${a.id}-site.zip`, data: buffer });
      }
      for (const a of list.filter((x) => x.type === 'app-design')) {
        const { buffer } = await appDesigns.exportFiles(ownerId, a.id, { format: 'zip' });
        entries.push({ name: `${base}/apps/${safeName(a.name)}-${a.id}-prototype.zip`, data: buffer });
      }
      for (const a of list.filter((x) => x.type === 'music-project')) {
        const { buffer } = music.exportFiles(ownerId, a.id, { format: 'mid' });
        entries.push({ name: `${base}/music/${safeName(a.name)}-${a.id}.mid`, data: buffer });
      }
      for (const a of list.filter((x) => x.type === 'video-project')) {
        const { buffer } = await videos.exportFiles(ownerId, a.id, { format: 'json' });
        entries.push({ name: `${base}/video/${safeName(a.name)}-${a.id}.json`, data: buffer });
      }
      for (const a of list.filter((x) => x.type === 'photo-edit')) {
        const { buffer } = photos.exportFiles(ownerId, a.id, { format: 'json' });
        entries.push({ name: `${base}/image/${safeName(a.name)}-${a.id}.json`, data: buffer });
      }
      for (const a of list.filter((x) => x.type === 'campaign')) {
        const { buffer } = await campaigns.exportFiles(ownerId, a.id, { format: 'json' });
        entries.push({ name: `${base}/marketing/${safeName(a.name)}-${a.id}.json`, data: buffer });
      }
      for (const a of list.filter((x) => x.type === 'game-project')) {
        const { buffer } = await games.exportFiles(ownerId, a.id, { format: 'json' });
        entries.push({ name: `${base}/games/${safeName(a.name)}-${a.id}.json`, data: buffer });
      }
      for (const ch of chars) {
        const { sheet } = await characterBundle(ownerId, ch);
        entries.push({ name: `${base}/characters/${safeName(ch.name)}-dossier.svg`, data: sheet });
      }
      return record(ownerId, { projectId, subjectType: 'project', subjectId: projectId, format: 'zip', buffer: createZip(entries), name: `${base}-project.zip` });
    },
  };
  return svc;
}
