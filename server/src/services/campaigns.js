import { badRequest, notFound, now } from '../lib/util.js';
import { detectFileType } from '../lib/filetypes.js';
import { createZip } from '../lib/zip.js';
import { jpegToPdf } from '../lib/pdf.js';
import {
  FORMATS, KIND_TYPES, STATUSES, sanitizeCampaign, sanitizeDeliverable, planPrompt, copyPrompt, keyVisualPrompt, parsePlan, parseCopy,
  deliverableDesign, toIcs, toCsv, addDays, campaignChecks, captionText, uid,
} from '../../../shared/marketing.js';
import { applyBrand, sanitizeDesign, DEFAULT_COLORS } from '../../../shared/design.js';
import { sanitizeSite, siteTemplates, applyBrandToSite } from '../../../shared/website.js';
import { newVideo, sanitizeVideo } from '../../../shared/video.js';
import { composeSong } from '../../../shared/music.js';
import { newPhoto } from '../../../shared/photo.js';

const safeName = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'campaign';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'video/mp4': 'mp4', 'video/webm': 'webm', 'application/zip': 'zip' };

/**
 * Marketing Studio campaigns. A campaign is an asset of type "campaign" whose versions hold the
 * brief, brand, deliverables, schedule and milestones. Visual deliverables are built as Graphic
 * Design documents from campaign layouts and stay editable there; landing pages, videos, songs
 * and photo edits are created in (or linked from) their own workspaces. Everything is an asset
 * of the same project, so the campaign is the hub, not a copy.
 */
export function campaignService(db, { assets, generations, identities, designs, websites, videos, music, photos }) {
  const require = (ownerId, id) => {
    const a = assets.get(ownerId, id);
    if (a.type !== 'campaign') throw notFound('Campaign');
    return a;
  };
  const docOf = (a) => sanitizeCampaign(a.current?.source);
  const brandOf = (ownerId, c) => (c.brandId ? identities.brands.get(ownerId, c.brandId) : null);
  const typeOk = (ownerId, assetId, kind) => {
    const x = assets.get(ownerId, assetId);
    if (!KIND_TYPES[kind].includes(x.type)) throw badRequest(`"${x.name}" is a ${x.type}; this deliverable needs a ${KIND_TYPES[kind].join(' or ')}.`);
    return x;
  };
  const checkRefs = (ownerId, c) => {
    brandOf(ownerId, c);
    if (c.keyVisualAssetId && !(assets.get(ownerId, c.keyVisualAssetId).current?.file?.mime ?? '').startsWith('image/')) throw badRequest('The key visual must be an image.');
    for (const d of c.deliverables) if (d.assetId) typeOk(ownerId, d.assetId, FORMATS[d.format].kind);
  };
  const meta = (c, prev = {}) => {
    const done = c.deliverables.filter((d) => ['approved', 'scheduled', 'published'].includes(d.status)).length;
    return { ...prev, objective: c.objective, startDate: c.startDate, endDate: c.endDate, deliverables: c.deliverables.length, ready: done, brandId: c.brandId };
  };
  const addVersion = async (ownerId, a, c, changes, generationId) => {
    const clean = sanitizeCampaign(c);
    await assets.addVersion(ownerId, a.id, { source: clean, changes, generationId });
    return assets.update(ownerId, a.id, { metadata: meta(clean, assets.get(ownerId, a.id).metadata) });
  };
  const deliverableOf = (c, did) => { const d = c.deliverables.find((x) => x.id === did); if (!d) throw notFound('Deliverable'); return d; };

  const svc = {
    list(ownerId, { projectId } = {}) { return assets.list(ownerId, { projectId, type: 'campaign', limit: 200 }).items; },
    get: require,

    async create(ownerId, { projectId, name, campaign }) {
      const clean = sanitizeCampaign(campaign);
      checkRefs(ownerId, clean);
      const { asset } = await assets.create(ownerId, { projectId, type: 'campaign', name, workspace: 'marketing', source: clean, metadata: meta(clean), tags: ['campaign', clean.objective], changes: 'Created campaign' });
      return asset;
    },

    async save(ownerId, id, { campaign, changes }) {
      const a = require(ownerId, id);
      const clean = sanitizeCampaign(campaign);
      checkRefs(ownerId, clean);
      await assets.addVersion(ownerId, id, { source: clean, changes: changes || 'Edited campaign' });
      return assets.update(ownerId, id, { metadata: meta(clean, a.metadata) });
    },

    /** Linked assets with their current state, for previews and the readiness view. */
    linked(ownerId, id) {
      const c = docOf(require(ownerId, id));
      const out = {};
      for (const assetId of [...c.deliverables.map((d) => d.assetId), c.keyVisualAssetId].filter(Boolean)) {
        try {
          const x = assets.get(ownerId, assetId);
          out[assetId] = { id: x.id, name: x.name, type: x.type, workspace: x.workspace, currentVersion: x.currentVersion, updatedAt: x.updatedAt, mime: x.current?.file?.mime ?? null, metadata: x.metadata };
        } catch { out[assetId] = { id: assetId, missing: true }; }
      }
      return { assets: out, checks: campaignChecks(c) };
    },

    /**
     * Queues an AI step:
     *   plan    deliverables, copy and schedule drafted from the brief (text provider), added to the campaign
     *   copy    copy written for chosen deliverables (or all), replacing their copy
     *   visual  a key visual for the campaign (image provider)
     */
    generate(ownerId, id, { kind, deliverableIds, count = 8, guidance = '', providerId, modelId }) {
      const a = require(ownerId, id);
      const c = docOf(a);
      const brand = brandOf(ownerId, c);
      const base = { projectId: a.projectId, workspace: 'marketing', providerId, modelId, subjectType: 'campaign', subjectId: a.id };
      const input = { purpose: 'campaign-attach', campaignId: a.id, kind };
      const system = 'You are a senior marketing strategist and copywriter. You return only valid JSON that follows the given schema exactly.';
      if (kind === 'plan' || kind === 'copy') {
        if (!c.message.trim() && !c.offer.trim()) throw badRequest('Write the key message or the offer in the brief first.');
      }
      if (kind === 'plan') {
        return generations.create(ownerId, { ...base, task: 'text', compiledPrompt: planPrompt(c, { brand, name: a.name, count: Math.min(20, Math.max(1, +count || 8)) }), input: { ...input, maxTokens: 6000, system } });
      }
      if (kind === 'copy') {
        const ids = deliverableIds?.length ? deliverableIds : c.deliverables.map((d) => d.id);
        const list = ids.map((x) => deliverableOf(c, x));
        if (!list.length) throw badRequest('Add deliverables first.');
        return generations.create(ownerId, { ...base, task: 'text', compiledPrompt: copyPrompt(c, { brand, name: a.name, deliverables: list, guidance: guidance.trim() }), input: { ...input, deliverableIds: list.map((d) => d.id), maxTokens: 6000, system } });
      }
      if (kind === 'visual') {
        if (!c.message.trim() && !c.offer.trim() && !guidance.trim()) throw badRequest('Describe the key message, the offer, or the picture you want.');
        return generations.create(ownerId, { ...base, task: 'text-to-image', compiledPrompt: keyVisualPrompt(c, { brand, extra: guidance.trim() }),
          input: { ...input, aspect: 'landscape', count: 1, outputType: 'image', outputName: `${a.name} · Key visual`, tags: ['marketing', 'key-visual'] } });
      }
      throw badRequest('Generate a plan, copy or a key visual.');
    },

    /** Generation handler: applies a plan or copy, or sets the key visual. */
    async attachGenerated(ownerId, g, result, outputIds) {
      const a = require(ownerId, g.input.campaignId);
      const c = docOf(a);
      let changes;
      const invalid = (e) => Object.assign(new Error(`${e.message} Nothing was changed. Try again or simplify the brief.`), { code: 'invalid_output', retryable: true });
      if (g.input.kind === 'plan') {
        let plan;
        try { plan = parsePlan(result.text); } catch (e) { throw invalid(e); }
        const start = c.startDate ?? new Date().toISOString().slice(0, 10);
        c.deliverables.push(...plan.map((p) => sanitizeDeliverable({ format: p.format, name: p.name, date: addDays(start, p.day), copy: p.copy, status: 'draft' })));
        changes = `Planned ${plan.length} deliverables`;
      } else if (g.input.kind === 'copy') {
        let copy;
        try { copy = parseCopy(result.text, g.input.deliverableIds); } catch (e) { throw invalid(e); }
        let n = 0;
        for (const d of c.deliverables) if (copy.has(d.id)) { d.copy = copy.get(d.id); if (d.status === 'idea') d.status = 'draft'; n++; }
        if (!n) throw Object.assign(new Error('The deliverables were deleted while the copy was written. Nothing was changed.'), { code: 'invalid_input' });
        changes = `Wrote copy for ${n} deliverable${n === 1 ? '' : 's'}`;
      } else {
        const aid = outputIds?.[0];
        if (!aid) return [];
        c.keyVisualAssetId = aid;
        changes = 'Generated key visual';
      }
      await addVersion(ownerId, a, c, `${changes} (${g.provider} ${g.model})`, g.id);
      return [a.id];
    },

    /**
     * Builds the asset behind deliverables. Visual formats become Graphic Design documents from
     * campaign layouts with the brand applied; an existing design gets a new version (its history
     * is kept). Landing pages, videos, songs and photo edits are started in their own workspaces
     * from the brief and copy. Returns the updated campaign.
     */
    async build(ownerId, id, { deliverableIds, rebuild = false }) {
      const a = require(ownerId, id);
      const c = docOf(a);
      const brand = brandOf(ownerId, c);
      const brandForDesign = brand ?? { id: null, colors: DEFAULT_COLORS };
      const targets = (deliverableIds?.length ? deliverableIds.map((x) => deliverableOf(c, x)) : c.deliverables).filter((d) => FORMATS[d.format].kind !== 'copy');
      const made = [];
      for (const d of targets) {
        const f = FORMATS[d.format];
        if (d.assetId && !rebuild) continue;
        const name = `${a.name} · ${d.name} (${f.label})`;
        if (f.kind === 'design') {
          const doc = sanitizeDesign(applyBrand(deliverableDesign(d, { keyVisualAssetId: c.keyVisualAssetId, logoAssetId: brand?.logoAssetId ?? null, campaignCta: c.cta }), brandForDesign));
          if (d.assetId && rebuild) {
            typeOk(ownerId, d.assetId, 'design');
            await designs.save(ownerId, d.assetId, { doc, changes: `Rebuilt from campaign "${a.name}"` });
          } else {
            d.assetId = (await designs.create(ownerId, { projectId: a.projectId, name, doc })).id;
          }
        } else if (rebuild && d.assetId) {
          continue; // Linked workspaces own their content once started; rebuilding only applies to designs.
        } else if (f.kind === 'website') {
          const tpl = siteTemplates().find((t) => t.id === 'launch');
          let site = sanitizeSite({ pages: JSON.parse(JSON.stringify(tpl.pages)) });
          if (brand) site = applyBrandToSite(site, brand);
          const brandName = brand?.name ?? a.name;
          for (const s of site.pages[0].sections) {
            if (s.type === 'nav') s.data.brand = brandName;
            if (s.type === 'footer') s.data.text = `© ${brandName}`;
            if (s.type === 'hero') Object.assign(s.data, { eyebrow: f.label === 'Landing page' ? a.name : '', heading: d.copy.headline || c.message.slice(0, 80) || a.name, subheading: d.copy.body || c.offer, primaryCta: d.copy.cta || c.cta || 'Find out more', primaryHref: c.url || '#join', image: c.keyVisualAssetId ?? s.data.image ?? null });
            if (s.type === 'text') Object.assign(s.data, { body: c.message || s.data.body });
            if (s.type === 'cta') Object.assign(s.data, { button: d.copy.cta || c.cta || s.data.button, ...(c.url ? { href: c.url } : {}) });
          }
          d.assetId = (await websites.create(ownerId, { projectId: a.projectId, name, site })).id;
        } else if (f.kind === 'video') {
          const brief = [c.message, d.copy.headline, d.copy.body].filter(Boolean).join(' ').slice(0, 1800);
          const v = sanitizeVideo({ ...newVideo({ aspect: f.aspect, template: 'promo', brief }), brandId: c.brandId });
          d.assetId = (await videos.create(ownerId, { projectId: a.projectId, name, video: v })).id;
        } else if (f.kind === 'music') {
          const mood = /calm|relax|gentle|soft/i.test(c.tone) ? 'chill' : /bold|energ|exciting|loud/i.test(c.tone) ? 'energetic' : 'uplifting';
          d.assetId = (await music.create(ownerId, { projectId: a.projectId, name, song: composeSong({ genre: { chill: 'ambient', energetic: 'house' }[mood] ?? 'electronic', mood, brief: c.message.slice(0, 500), seed: Math.floor(Math.random() * 1e6) }) })).id;
        } else if (f.kind === 'photo') {
          d.assetId = (c.keyVisualAssetId
            ? await photos.create(ownerId, { projectId: a.projectId, name, fromAssetId: c.keyVisualAssetId })
            : await photos.create(ownerId, { projectId: a.projectId, name, photo: newPhoto({ w: 1080, h: 1350 }) })).id;
        }
        if (d.status === 'idea') d.status = 'draft';
        made.push(d.name);
      }
      if (!made.length) return { campaign: a, built: 0 };
      const updated = await addVersion(ownerId, a, c, `${rebuild ? 'Rebuilt' : 'Created'} ${made.length} deliverable${made.length === 1 ? '' : 's'}`);
      return { campaign: assets.get(ownerId, updated.id), built: made.length };
    },

    /**
     * Stores a browser render of a design deliverable: PNG, JPEG or WebP become versions of a
     * linked image asset; PDF (from a JPEG rendering) is an export only. The design version it was
     * rendered from is recorded, so the bundle only includes renders that are still current.
     */
    async recordRender(ownerId, id, { deliverableId, format, buffer }) {
      const a = require(ownerId, id);
      const c = docOf(a);
      const d = deliverableOf(c, deliverableId);
      if (FORMATS[d.format].kind !== 'design' || !d.assetId) throw badRequest('Only built design deliverables can be rendered.');
      const design = typeOk(ownerId, d.assetId, 'design');
      const mime = detectFileType(buffer).mime;
      const base = `${safeName(a.name)}-${safeName(d.name)}-${d.format}`;
      if (format === 'pdf') {
        if (mime !== 'image/jpeg') throw badRequest('PDF export expects a JPEG rendering of the design.');
        const { w, h } = FORMATS[d.format];
        return { name: `${base}.pdf`, buffer: jpegToPdf(buffer, { widthPt: w * 0.75, heightPt: h * 0.75, title: `${a.name}: ${d.name}` }) };
      }
      const want = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }[format];
      if (!want) throw badRequest('Rendered deliverables are png, jpeg, webp or pdf.');
      if (mime !== want) throw badRequest(`A ${format.toUpperCase()} file was expected.`);
      const renders = { ...(a.metadata?.renders ?? {}) };
      let r = null;
      try { r = renders[d.id]?.assetId ? assets.get(ownerId, renders[d.id].assetId) : null; } catch { r = null; }
      const ext = format === 'jpeg' ? 'jpg' : format;
      const note = `Render of design version ${design.currentVersion}`;
      if (r) await assets.addVersion(ownerId, r.id, { buffer, originalName: `${base}.${ext}`, changes: note });
      else r = (await assets.create(ownerId, { projectId: a.projectId, type: 'image', name: `${a.name} · ${d.name} (${FORMATS[d.format].label})`, workspace: 'marketing', tags: ['marketing', d.format], metadata: { campaignId: a.id, deliverableId: d.id }, buffer, originalName: `${base}.${ext}`, changes: note })).asset;
      renders[d.id] = { assetId: r.id, designId: design.id, designVersion: design.currentVersion, format };
      assets.update(ownerId, a.id, { metadata: { ...assets.get(ownerId, a.id).metadata, renders } });
      return { name: `${base}.${ext}`, buffer, renderAssetId: r.id };
    },

    /**
     * Server exports:
     *   json    the editable campaign
     *   ics     content calendar for calendar apps
     *   csv     copy deck, one row per deliverable
     *   bundle  ZIP: brief.html with every deliverable, current PNG renders, design SVGs, copy deck,
     *           calendar, linked media (photo, video and music renders, landing page source)
     */
    async exportFiles(ownerId, id, { format = 'bundle' } = {}) {
      const a = require(ownerId, id);
      const c = docOf(a);
      const base = safeName(a.name);
      if (format === 'json') return { name: `${base}-campaign.json`, buffer: Buffer.from(JSON.stringify({ format: 'creative-studio.campaign', schemaVersion: 1, exportedAt: now(), name: a.name, version: a.currentVersion, campaign: c }, null, 2)) };
      if (format === 'ics') {
        if (!c.deliverables.some((d) => d.date) && !c.events.length) throw badRequest('Schedule at least one deliverable first.');
        return { name: `${base}-calendar.ics`, buffer: Buffer.from(toIcs(c, { name: a.name })) };
      }
      if (format === 'csv') return { name: `${base}-copy.csv`, buffer: Buffer.from(toCsv(c)) };
      if (format !== 'bundle') throw badRequest('Campaign exports: bundle, json, ics or csv.');
      if (!c.deliverables.length) throw badRequest('Add deliverables first.');
      const brand = brandOf(ownerId, c);
      const files = [];
      const cards = [];
      const notes = [];
      const renders = a.metadata?.renders ?? {};
      const sorted = [...c.deliverables].sort((x, y) => (x.date ?? '9999').localeCompare(y.date ?? '9999'));
      for (const [i, d] of sorted.entries()) {
        const f = FORMATS[d.format];
        const stem = `${String(i + 1).padStart(2, '0')}-${safeName(d.name)}-${d.format}`;
        let preview = '';
        let linked = null;
        try { linked = d.assetId ? assets.get(ownerId, d.assetId) : null; } catch { notes.push(`${d.name}: the linked asset was deleted.`); }
        if (linked && f.kind === 'design') {
          const { svg } = await designs.renderSvg(ownerId, linked.id);
          files.push({ name: `designs/${stem}.svg`, data: Buffer.from(svg) });
          const r = renders[d.id];
          if (r && r.designId === linked.id && r.designVersion === linked.currentVersion) {
            try {
              const { buffer, mime } = await assets.readCurrentBuffer(ownerId, r.assetId);
              const n = `images/${stem}.${EXT[mime] ?? 'png'}`;
              files.push({ name: n, data: buffer });
              preview = `<img src="${n}" alt="${esc(d.name)}">`;
            } catch { /* render deleted */ }
          }
          if (!preview) { preview = `<img src="designs/${stem}.svg" alt="${esc(d.name)}">`; notes.push(`${d.name}: no current PNG render, so the SVG is included. Render PNGs in Marketing Studio before exporting for a pixel-exact copy.`); }
        } else if (linked) {
          // Finished media from other workspaces: their latest render or file.
          let fileAsset = null;
          if (linked.current?.file) fileAsset = linked;
          else {
            const rid = linked.metadata?.renderAssetId ?? linked.metadata?.mixAssetId;
            try { fileAsset = rid ? assets.get(ownerId, rid) : null; } catch { fileAsset = null; }
          }
          if (linked.type === 'website') {
            const { buffer } = await websites.exportFiles(ownerId, linked.id, { format: 'zip' });
            files.push({ name: `web/${stem}-site.zip`, data: buffer });
            preview = '<div class="ph">Landing page source in web/</div>';
          } else if (fileAsset?.current?.file) {
            const { buffer, mime } = await assets.readCurrentBuffer(ownerId, fileAsset.id);
            const n = `media/${stem}.${EXT[mime] ?? 'bin'}`;
            files.push({ name: n, data: buffer });
            preview = mime.startsWith('image/') ? `<img src="${n}" alt="${esc(d.name)}">` : `<div class="ph">${esc(f.label)} in ${n}</div>`;
          } else {
            preview = `<div class="ph">${esc(f.label)} not rendered yet</div>`;
            notes.push(`${d.name}: "${linked.name}" has not been rendered or exported yet.`);
          }
        } else preview = `<div class="ph">${f.kind === 'copy' ? 'Copy only' : 'Not built yet'}</div>`;
        const copy = d.copy;
        cards.push(`<article><div class="frame">${preview}</div><p class="meta">${esc(d.date ?? 'Unscheduled')}${d.time ? ` ${esc(d.time)}` : ''} · ${esc(f.channel)} · ${esc(f.label)} · <b>${esc(STATUSES[d.status])}</b></p><h2>${esc(d.name)}</h2>${copy.headline ? `<p class="h">${esc(copy.headline)}</p>` : ''}${copy.body ? `<p>${esc(copy.body).replace(/\n/g, '<br>')}</p>` : ''}${copy.cta ? `<p class="cta">${esc(copy.cta)}</p>` : ''}${f.social && (copy.caption || copy.hashtags.length) ? `<pre>${esc(captionText(d))}</pre>` : ''}</article>`);
      }
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(a.name)}</title><style>
body{font:14px/1.5 system-ui,sans-serif;margin:28px;color:#111;background:#fff}h1{margin:0}.sub{color:#555;margin:4px 0 18px}dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;margin:0 0 22px}dt{color:#666}dd{margin:0}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:18px}article{break-inside:avoid;border:1px solid #ddd;border-radius:10px;padding:12px}.frame{background:#f2f2f2;border-radius:6px;overflow:hidden;display:flex;align-items:center;justify-content:center;min-height:120px}.frame img{max-width:100%;max-height:340px;display:block}
.ph{color:#888;padding:30px 10px;text-align:center}.meta{color:#666;font-size:12px;margin:8px 0 2px}h2{font-size:15px;margin:0 0 6px}.h{font-weight:700;font-size:16px;margin:0 0 4px}.cta{display:inline-block;background:#111;color:#fff;border-radius:99px;padding:2px 10px;font-size:12px}pre{white-space:pre-wrap;font:inherit;background:#f7f7f7;padding:8px;border-radius:6px}
.notes{color:#8a5a00}@media print{body{margin:10mm}main{grid-template-columns:repeat(2,1fr)}}</style></head><body>
<h1>${esc(a.name)}</h1><p class="sub">${esc(brand?.name ?? 'No brand')} · ${esc(c.startDate ?? '')}${c.endDate ? ` to ${esc(c.endDate)}` : ''} · ${c.deliverables.length} deliverables</p>
<dl>${[['Objective', c.objective], ['Key message', c.message], ['Audience', c.audience], ['Offer', c.offer], ['Call to action', c.cta], ['Link', c.url], ['Tone', c.tone]].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
${c.events.length ? `<p><b>Milestones:</b> ${c.events.map((e) => `${esc(e.date)} ${esc(e.title)}`).join(' · ')}</p>` : ''}
${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}<main>${cards.join('')}</main></body></html>`;
      files.unshift({ name: 'brief.html', data: Buffer.from(html) }, { name: 'copy.csv', data: Buffer.from(toCsv(c)) }, { name: 'campaign.json', data: Buffer.from(JSON.stringify(c, null, 2)) });
      if (c.deliverables.some((d) => d.date) || c.events.length) files.push({ name: 'calendar.ics', data: Buffer.from(toIcs(c, { name: a.name })) });
      return { name: `${base}-campaign.zip`, buffer: createZip(files.map((f) => ({ name: `${base}/${f.name}`, data: f.data }))) };
    },

    newId: uid,
  };
  return svc;
}
