import { badRequest, notFound, now } from '../lib/util.js';
import { detectFileType } from '../lib/filetypes.js';
import { imageSize } from '../lib/imagesize.js';
import { sanitizePhoto, sanitizeLayer, photoPrompt, outputSize, uid } from '../../../shared/photo.js';
import { brandBrief } from '../../../shared/brand.js';

const safeName = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'photo';
const RENDER_MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
/** Provider aspect keys closest to a width/height ratio (all image providers support these three). */
const aspectFor = (w, h) => (w / h > 1.2 ? 'landscape' : w / h < 0.83 ? 'portrait' : 'square');

/**
 * Image Studio photo edits. An edit is an asset of type "photo-edit" whose versions hold the layer
 * stack, masks, crop and colour settings; the photos it uses stay untouched in the library. The
 * browser composites and exports; finished renders are uploaded back and stored as versions of a
 * linked "image" asset. AI can add a generated layer, or edit a layer's photo: the edited photo
 * comes back as a new layer above the original so it can be masked, blended or removed.
 */
export function photoService(db, { assets, generations, identities }) {
  const require = (ownerId, id) => {
    const a = assets.get(ownerId, id);
    if (a.type !== 'photo-edit') throw notFound('Photo edit');
    return a;
  };
  const imageMime = (ownerId, assetId) => {
    const m = assets.get(ownerId, assetId).current?.file?.mime ?? '';
    return m.startsWith('image/') && m !== 'image/svg+xml' ? m : '';
  };
  const checkRefs = (ownerId, d) => {
    for (const l of d.layers) {
      if (l.type !== 'image') continue;
      if (!l.assetId) throw badRequest(`Layer "${l.name}" has no photo.`);
      if (!imageMime(ownerId, l.assetId)) throw badRequest(`"${l.name}" is not a PNG, JPEG, WebP or GIF image.`);
    }
  };
  const meta = (d, prev = {}) => {
    const out = outputSize(d);
    return { ...prev, width: out.w, height: out.h, layers: d.layers.length, look: d.look };
  };
  const docOf = (a) => sanitizePhoto(a.current?.source);

  const svc = {
    list(ownerId, { projectId } = {}) { return assets.list(ownerId, { projectId, type: 'photo-edit', limit: 200 }).items; },
    get: require,

    /** Starts an edit from a library photo (its size sets the canvas) or a blank canvas. */
    async create(ownerId, { projectId, name, photo, fromAssetId }) {
      let doc = photo;
      if (fromAssetId) {
        if (!imageMime(ownerId, fromAssetId)) throw badRequest('Choose a PNG, JPEG, WebP or GIF image to edit.');
        const src = assets.get(ownerId, fromAssetId);
        const { buffer } = await assets.readCurrentBuffer(ownerId, fromAssetId);
        const size = imageSize(buffer);
        if (!size) throw badRequest('The size of this image could not be read.');
        doc = { canvas: size, layers: [{ type: 'image', assetId: fromAssetId, name: src.name, x: 0, y: 0, w: size.w, h: size.h }], crop: { x: 0, y: 0, w: size.w, h: size.h }, ...(photo ?? {}) };
        name = name || `${src.name} (edit)`;
      }
      const clean = sanitizePhoto(doc);
      checkRefs(ownerId, clean);
      const { asset } = await assets.create(ownerId, { projectId, type: 'photo-edit', name: name || 'Photo edit', workspace: 'image', source: clean, metadata: meta(clean, fromAssetId ? { sourceAssetId: fromAssetId } : {}), tags: ['photo-edit'], changes: 'Created photo edit' });
      return asset;
    },

    async save(ownerId, id, { photo, changes }) {
      const a = require(ownerId, id);
      const clean = sanitizePhoto(photo);
      checkRefs(ownerId, clean);
      await assets.addVersion(ownerId, id, { source: clean, changes: changes || 'Edited photo' });
      return assets.update(ownerId, id, { metadata: meta(clean, a.metadata) });
    },

    /** Natural pixel size of a library image, so the editor can place it at its true ratio. */
    async size(ownerId, assetId) {
      if (!imageMime(ownerId, assetId)) throw badRequest('Not a PNG, JPEG, WebP or GIF image.');
      const size = imageSize((await assets.readCurrentBuffer(ownerId, assetId)).buffer);
      if (!size) throw badRequest('The size of this image could not be read.');
      return size;
    },

    /**
     * Queues an AI step:
     *   layer  a new generated image, added as a layer above the selected one (text-to-image)
     *   edit   the selected image layer's photo edited by the prompt (image-edit); the result is
     *          added above the original at the same place, so the editor's mask can confine it
     */
    generate(ownerId, id, { kind, layerId, prompt = '', brandId, providerId, modelId }) {
      const a = require(ownerId, id);
      const d = docOf(a);
      const p = prompt.trim();
      if (p.length < 3) throw badRequest('Describe what to generate.');
      const brand = brandId ? identities.brands.get(ownerId, brandId) : null;
      const brandNote = brand ? ` ${brandBrief(brand, { guidelines: 200 })}` : '';
      const base = { projectId: a.projectId, workspace: 'image', providerId, modelId, subjectType: 'photo-edit', subjectId: a.id };
      const input = { purpose: 'photo-attach', photoId: a.id, kind, layerId: layerId ?? null, prompt: p.slice(0, 300), count: 1, outputType: 'image', tags: ['image', kind === 'edit' ? 'ai-edit' : 'generated'] };
      if (kind === 'layer') {
        const out = outputSize(d);
        return generations.create(ownerId, { ...base, task: 'text-to-image', compiledPrompt: photoPrompt({ kind, prompt: p, brief: d.brief }) + brandNote,
          input: { ...input, aspect: aspectFor(out.w, out.h), outputName: `${a.name} · ${p.slice(0, 40)}` } });
      }
      if (kind === 'edit') {
        const l = d.layers.find((x) => x.id === layerId);
        if (!l) throw notFound('Layer');
        if (l.type !== 'image' || !l.assetId) throw badRequest('Select a photo layer to edit with AI.');
        return generations.create(ownerId, { ...base, task: 'image-edit', compiledPrompt: photoPrompt({ kind, prompt: p }) + brandNote,
          input: { ...input, aspect: aspectFor(l.w, l.h), referenceAssetIds: [l.assetId], outputName: `${l.name} · AI edit` } });
      }
      throw badRequest('Generate a layer or an AI edit.');
    },

    /** Generation handler: adds the generated image as a new layer. */
    async attachGenerated(ownerId, g, result, outputIds) {
      const aid = outputIds?.[0];
      if (!aid) return [];
      const a = require(ownerId, g.input.photoId);
      const d = docOf(a);
      const { buffer } = await assets.readCurrentBuffer(ownerId, aid);
      const size = imageSize(buffer) ?? { w: d.canvas.w, h: d.canvas.h };
      const idx = d.layers.findIndex((x) => x.id === g.input.layerId);
      let layer;
      if (g.input.kind === 'edit') {
        const src = d.layers[idx];
        if (!src) throw Object.assign(new Error('The layer was deleted while generating. The edited image is in the asset library.'), { code: 'invalid_input' });
        // Same place, size and turn as the original, so the edit lines up; the original stays below.
        layer = { ...src, id: uid('lyr'), assetId: aid, name: `AI edit: ${g.input.prompt.slice(0, 40)}`, mask: { enabled: false }, locked: false, visible: true };
      } else {
        // Fitted inside the canvas at the image's own ratio, centred.
        const k = Math.min(d.canvas.w / size.w, d.canvas.h / size.h);
        const w = size.w * k, h = size.h * k;
        layer = { type: 'image', assetId: aid, name: g.input.prompt.slice(0, 60), x: (d.canvas.w - w) / 2, y: (d.canvas.h - h) / 2, w, h };
      }
      d.layers.splice(idx >= 0 ? idx + 1 : d.layers.length, 0, sanitizeLayer(layer, d.canvas));
      const clean = sanitizePhoto(d);
      await assets.addVersion(ownerId, a.id, { source: clean, changes: `${g.input.kind === 'edit' ? 'AI edit' : 'Generated layer'}: ${g.input.prompt.slice(0, 60)} (${g.provider} ${g.model})`, generationId: g.id });
      assets.update(ownerId, a.id, { metadata: meta(clean, a.metadata) });
      return [a.id];
    },

    /** Server export: the editable document as JSON. Images are rendered in the browser. */
    exportFiles(ownerId, id, { format = 'json' } = {}) {
      const a = require(ownerId, id);
      if (format !== 'json') throw badRequest('Server photo exports: json. PNG, JPEG and WebP are rendered in the browser.');
      return { name: `${safeName(a.name)}-photo.json`, buffer: Buffer.from(JSON.stringify({ format: 'creative-studio.photo', schemaVersion: 1, exportedAt: now(), name: a.name, version: a.currentVersion, photo: docOf(a) }, null, 2)) };
    },

    /** Stores a browser render as a new version of the edit's linked "image" asset. */
    async recordRender(ownerId, id, { format, buffer }) {
      const a = require(ownerId, id);
      if (!RENDER_MIME[format]) throw badRequest('Rendered photos are png, jpeg or webp.');
      if (detectFileType(buffer).mime !== RENDER_MIME[format]) throw badRequest(`A ${format.toUpperCase()} file was expected.`);
      const size = imageSize(buffer);
      const existing = a.metadata?.renderAssetId;
      let r = null;
      try { r = existing ? assets.get(ownerId, existing) : null; } catch { r = null; }
      const ext = format === 'jpeg' ? 'jpg' : format;
      const note = `Render of edit version ${a.currentVersion} (${format.toUpperCase()}${size ? `, ${size.w}×${size.h}` : ''})`;
      if (r) await assets.addVersion(ownerId, r.id, { buffer, originalName: `edited.${ext}`, changes: note });
      else r = (await assets.create(ownerId, { projectId: a.projectId, type: 'image', name: `${a.name.replace(/ \(edit\)$/, '')} (edited)`, workspace: 'image', tags: ['image', 'edited'], metadata: { photoEditId: a.id }, buffer, originalName: `edited.${ext}`, changes: note })).asset;
      if (existing !== r.id) assets.update(ownerId, a.id, { metadata: { ...a.metadata, renderAssetId: r.id } });
      return { name: `${safeName(a.name)}-v${a.currentVersion}.${ext}`, renderAssetId: r.id };
    },
  };
  return svc;
}
