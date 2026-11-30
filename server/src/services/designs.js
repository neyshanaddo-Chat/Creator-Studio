import { badRequest, notFound } from '../lib/util.js';
import { sanitizeDesign, renderDesignSvg, imageAssetIds, fontsUsed, googleFontsUrl } from '../../../shared/design.js';

const MAX_EMBED_BYTES = 12_000_000;

/**
 * Graphic Design documents. A design is an asset of type "design" whose versions hold the
 * layered document as editable source, plus a raster preview for grids. Saving always adds a
 * version, so every earlier state can be compared and restored.
 */
export function designService(db, { assets, identities }) {
  const require = (ownerId, id) => {
    const a = assets.get(ownerId, id);
    if (a.type !== 'design') throw notFound('Design');
    return a;
  };

  /** Rejects documents that point at assets or brands the user cannot access. */
  const checkRefs = (ownerId, doc) => {
    for (const id of imageAssetIds(doc)) {
      const a = assets.get(ownerId, id); // throws 404 for other users' assets
      if (!a.current?.file?.mime?.startsWith('image/')) throw badRequest(`"${a.name}" is not an image and cannot be placed on the canvas.`);
    }
    if (doc.brandId) identities.brands.get(ownerId, doc.brandId);
  };

  const parsePreview = (dataUrl) => {
    if (!dataUrl) return undefined;
    const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m) throw badRequest('Preview must be a PNG, JPEG or WebP data URL.');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 1_000_000) throw badRequest('Preview is too large (1 MB maximum).');
    return buf;
  };

  const docOf = (a, version) => {
    const v = version ? a.versions.find((x) => x.versionNumber === version) : a.current;
    if (!v) throw notFound('Version');
    return sanitizeDesign(v.source);
  };

  const svc = {
    list(ownerId, { projectId } = {}) {
      return assets.list(ownerId, { projectId, type: 'design', limit: 200 }).items;
    },
    get: require,

    async create(ownerId, { projectId, name, doc, preview }) {
      const clean = sanitizeDesign(doc);
      checkRefs(ownerId, clean);
      const { asset } = await assets.create(ownerId, {
        projectId, type: 'design', name, workspace: 'graphic', source: clean, preview: parsePreview(preview),
        metadata: { width: clean.width, height: clean.height, layers: clean.layers.length, brandId: clean.brandId }, changes: 'Created design',
      });
      return asset;
    },

    async save(ownerId, id, { doc, changes, preview }) {
      require(ownerId, id);
      const clean = sanitizeDesign(doc);
      checkRefs(ownerId, clean);
      await assets.addVersion(ownerId, id, { source: clean, preview: parsePreview(preview), changes: changes || 'Edited design' });
      return assets.update(ownerId, id, { metadata: { width: clean.width, height: clean.height, layers: clean.layers.length, brandId: clean.brandId } });
    },

    /**
     * Standalone SVG. Placed images are embedded as data URIs so the file works anywhere;
     * fonts load from Google Fonts when the SVG is opened in a browser.
     */
    async renderSvg(ownerId, id, { version } = {}) {
      const a = require(ownerId, id);
      const doc = docOf(a, version);
      const hrefs = {};
      let total = 0;
      for (const assetId of imageAssetIds(doc)) {
        try {
          const { buffer, mime } = await assets.readCurrentBuffer(ownerId, assetId);
          if (!mime.startsWith('image/')) continue;
          total += buffer.length;
          if (total > MAX_EMBED_BYTES) throw badRequest('The placed images are too large to embed in one SVG (12 MB maximum).');
          hrefs[assetId] = `data:${mime};base64,${buffer.toString('base64')}`;
        } catch (e) {
          if (e.status === 400) throw e;
          // Asset was deleted since it was placed: render the placeholder.
        }
      }
      const fontUrl = googleFontsUrl(fontsUsed(doc));
      return { asset: a, doc, svg: renderDesignSvg(doc, { imageHref: (aid) => hrefs[aid] ?? null, fontCss: fontUrl ? `@import url('${fontUrl}');` : '' }) };
    },
  };
  return svc;
}
