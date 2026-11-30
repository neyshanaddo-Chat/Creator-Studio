import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedIn, testProvider, PNG } from './helpers.js';
import {
  FORMATS, TEMPLATES, sanitizeCampaign, newCampaign, campaignToTemplate, campaignFromTemplateData, campaignChecks, parsePlan, parseCopy,
  deliverableDesign, toIcs, toCsv, monthGrid, addDays, captionText,
} from '../../shared/marketing.js';
import { sanitizeDesign } from '../../shared/design.js';

const servers = [];
const start = async (opts) => { const s = await startServer(opts); servers.push(s); return s; };
after(async () => { for (const s of servers) await s.close(); });
const waitDone = async (c, id) => {
  for (let i = 0; i < 100; i++) {
    const g = (await c.get(`/api/generations/${id}`)).data;
    if (!['pending', 'processing'].includes(g.status)) return g;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('generation did not finish');
};
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 10, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xd9]);

test('campaign model: sanitising, templates, calendar, checks, layouts and exports', () => {
  const c = sanitizeCampaign({
    objective: 'nope', startDate: '2026-12-01', endDate: '2026-11-01', url: 'javascript:alert(1)',
    deliverables: [
      { id: 'a', format: 'x-post', copy: { headline: 'Hi', caption: 'x'.repeat(279), hashtags: ['#Sale', 'two words', ''] }, date: '2026-13-40' },
      { id: 'a', format: 'email' }, { format: 'bogus', assetId: '../etc' }, { format: 'email', assetId: 'abc' },
    ],
  });
  assert.equal(c.objective, 'awareness');
  assert.equal(c.endDate, '2026-12-01', 'end before start is clamped');
  assert.equal(c.url, '');
  assert.equal(c.deliverables.length, 3, 'duplicate ids dropped');
  assert.deepEqual(c.deliverables[0].copy.hashtags, ['Sale', 'twowords']);
  assert.equal(c.deliverables[0].date, null);
  assert.equal(c.deliverables[1].format, 'instagram-post');
  assert.equal(c.deliverables[1].assetId, null);
  assert.equal(c.deliverables[2].assetId, null, 'copy-only deliverables never link an asset');

  const checks = campaignChecks(c).map((x) => x.text).join('\n');
  assert.match(checks, /No brand/);
  assert.match(checks, /X post\) has no design yet/);
  assert.match(checks, /post text is 296 characters; X allows 280/);
  assert.equal(captionText(c.deliverables[0]).length, 296);

  const launch = newCampaign({ template: 'product-launch', startDate: '2026-12-01' });
  assert.equal(launch.deliverables.length, TEMPLATES['product-launch'].deliverables.length);
  assert.equal(launch.endDate, '2026-12-22');
  assert.equal(launch.events[0].date, '2026-12-08');
  assert.deepEqual(sanitizeCampaign(launch), launch, 'stable under sanitising');
  const round = campaignFromTemplateData(JSON.parse(JSON.stringify(campaignToTemplate(launch))), '2027-01-10');
  assert.deepEqual(round.deliverables.map((d) => [d.format, d.date]), launch.deliverables.map((d) => [d.format, addDays(d.date, 40)]), 'template keeps formats and spacing');

  const grid = monthGrid(2026, 12);
  assert.equal(grid.length, 42);
  assert.equal(grid[0], '2026-11-30', 'weeks start on Monday');
  assert.ok(grid.includes('2026-12-31'));

  const plan = parsePlan('```json\n{"deliverables":[{"format":"instagram-post","name":"Tease","day":2,"headline":"Soon","hashtags":"#a #b"},{"format":"fax","name":"no"}]}\n```');
  assert.equal(plan.length, 1);
  assert.deepEqual(plan[0].copy.hashtags, ['a', 'b']);
  assert.throws(() => parsePlan('{"deliverables":[]}'), /known formats/);
  assert.throws(() => parseCopy('nothing', ['a']), /valid campaign JSON/);
  assert.equal(parseCopy('{"deliverables":[{"id":"a","headline":"H"},{"id":"zzz","headline":"x"}]}', ['a']).size, 1);

  // Layouts: every visual format gives a valid design that fits its canvas, with copy in it.
  for (const [format, f] of Object.entries(FORMATS).filter(([, x]) => x.kind === 'design')) {
    for (const kv of [null, 'img1']) {
      const doc = sanitizeDesign(deliverableDesign({ format, layout: 'auto', name: 'N', copy: { headline: 'Winter collection is here', body: 'Warm layers for cold days.', cta: 'Shop now', caption: '', hashtags: [] } }, { keyVisualAssetId: kv, logoAssetId: 'logo1' }));
      assert.equal(doc.width, f.w); assert.equal(doc.height, f.h);
      assert.ok(doc.layers.some((l) => l.type === 'text' && l.text === 'Winter collection is here'), format);
      for (const l of doc.layers) assert.ok(l.x >= -1 && l.y >= -1 && l.x + l.w <= f.w + 1 && l.y + l.h <= f.h + 1, `${format} ${l.name} stays on the canvas`);
      if (kv && !format.startsWith('banner-leader')) assert.ok(doc.layers.some((l) => l.assetId === 'img1'), `${format} uses the key visual`);
    }
  }

  const ics = toIcs(launch, { name: 'Winter, launch', stamp: '2026-11-30T10:00:00.000Z' });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, launch.deliverables.length + 1);
  assert.match(ics, /DTSTART;VALUE=DATE:20261208\r\nDTEND;VALUE=DATE:20261209/);
  assert.match(ics, /X-WR-CALNAME:Winter\\, launch/);
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), 'lines are folded');
  assert.equal(toCsv(launch).split('\n').length, launch.deliverables.length + 1);
});

test('campaign workflow: brief, plan, copy, key visual, build designs and linked work, renders, calendar, bundle, restore', async () => {
  const plan = JSON.stringify({ deliverables: [
    { format: 'instagram-post', name: 'Launch post', day: 0, headline: 'Meet the Aurora lamp', body: 'Light that follows the sun.', cta: 'Shop now', caption: 'Say hello to Aurora.', hashtags: ['aurora', 'lighting'] },
    { format: 'banner-mrec', name: 'Display ad', day: 1, headline: 'Aurora is here', cta: 'Shop' },
    { format: 'email', name: 'Launch email', day: 0, headline: 'Aurora has landed', body: 'Dear friend, our new lamp is here.' },
  ] });
  const double = testProvider({ text: (req) => (/^Plan a coordinated/.test(req.prompt) ? plan : JSON.stringify({ deliverables: [...req.prompt.matchAll(/- id (\S+):/g)].map((m) => ({ id: m[1], headline: 'Rewritten headline', cta: 'Buy' })) })) });
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [double] });
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'Aurora' })).data;
  const brand = (await c.post('/api/brands', { projectId: p.id, name: 'Lumen', colors: { primary: '#102030', accent: '#ffaa00', neutral: '#fafafa' }, visualStyle: { summary: 'Warm, calm, Scandinavian' }, guidelines: 'Never shout.' })).data;
  const created = await c.post('/api/campaigns', { projectId: p.id, name: 'Aurora launch', campaign: { ...newCampaign({ startDate: '2026-12-01', brandId: brand.id }), message: 'A lamp that follows daylight', offer: '20% off launch week', cta: 'Shop now', url: 'https://example.com/aurora', tone: 'calm and warm' } });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const a = created.data;
  assert.equal(a.type, 'campaign');
  assert.equal(a.workspace, 'marketing');

  // Plan from the brief: brand and brief in the prompt; deliverables scheduled from the start date.
  const pg = await waitDone(c, (await c.post(`/api/campaigns/${a.id}/generate`, { kind: 'plan', count: 3 })).data.id);
  assert.equal(pg.status, 'completed', JSON.stringify(pg.error));
  assert.match(double.calls.at(-1).prompt, /A lamp that follows daylight[\s\S]*20% off[\s\S]*Warm, calm, Scandinavian[\s\S]*Never shout/);
  let cur = (await c.get(`/api/campaigns/${a.id}`)).data;
  let doc = cur.current.source;
  assert.deepEqual(doc.deliverables.map((d) => [d.format, d.date, d.status]), [['instagram-post', '2026-12-01', 'draft'], ['banner-mrec', '2026-12-02', 'draft'], ['email', '2026-12-01', 'draft']]);
  assert.equal(cur.metadata.deliverables, 3);

  // Rewrite copy for one deliverable only.
  const target = doc.deliverables[1].id;
  const cg = await waitDone(c, (await c.post(`/api/campaigns/${a.id}/generate`, { kind: 'copy', deliverableIds: [target], guidance: 'shorter' })).data.id);
  assert.equal(cg.status, 'completed', JSON.stringify(cg.error));
  assert.match(double.calls.at(-1).prompt, /Extra direction: shorter/);
  doc = (await c.get(`/api/campaigns/${a.id}`)).data.current.source;
  assert.equal(doc.deliverables[1].copy.headline, 'Rewritten headline');
  assert.equal(doc.deliverables[0].copy.headline, 'Meet the Aurora lamp', 'other deliverables untouched');

  // Key visual (image provider), then build: designs with the brand applied and the key visual placed.
  const vg = await waitDone(c, (await c.post(`/api/campaigns/${a.id}/generate`, { kind: 'visual' })).data.id);
  assert.equal(vg.status, 'completed', JSON.stringify(vg.error));
  assert.equal(double.calls.at(-1).task, 'text-to-image');
  assert.match(double.calls.at(-1).prompt, /no text or lettering[\s\S]*A lamp that follows daylight/);
  doc = (await c.get(`/api/campaigns/${a.id}`)).data.current.source;
  const kv = doc.keyVisualAssetId;
  assert.ok(kv);

  doc.deliverables.push({ id: 'lp', format: 'landing-page', name: 'Aurora page', date: '2026-12-01' }, { id: 'film', format: 'social-video', name: 'Vertical film', date: '2026-12-03' }, { id: 'tune', format: 'jingle', name: 'Sonic logo' });
  assert.equal((await c.put(`/api/campaigns/${a.id}`, { campaign: doc })).status, 200);
  const built = await c.post(`/api/campaigns/${a.id}/build`, {});
  assert.equal(built.status, 201, JSON.stringify(built.data));
  assert.equal(built.data.built, 5, 'two designs, a page, a video and a song; the email is copy only');
  doc = built.data.campaign.current.source;
  const post = doc.deliverables[0];
  const design = (await c.get(`/api/designs/${post.assetId}`)).data;
  assert.equal(design.type, 'design');
  assert.equal(design.workspace, 'graphic', 'designs stay editable in Graphic Design');
  assert.equal(design.current.source.width, 1080);
  assert.equal(design.current.source.height, 1350);
  assert.equal(design.current.source.brandId, brand.id);
  assert.ok(design.current.source.layers.some((l) => l.assetId === kv));
  assert.ok(design.current.source.layers.some((l) => l.type === 'text' && l.text === 'Meet the Aurora lamp'));
  assert.ok(design.current.source.layers.some((l) => l.fill === '#ffaa00'), 'brand accent applied');
  const site = (await c.get(`/api/websites/${doc.deliverables.find((d) => d.id === 'lp').assetId}`)).data;
  assert.equal(site.type, 'website');
  const hero = site.current.source.pages[0].sections.find((s) => s.type === 'hero');
  assert.equal(hero.data.primaryHref, 'https://example.com/aurora');
  assert.equal(hero.data.image, kv);
  assert.equal((await c.get(`/api/videos/${doc.deliverables.find((d) => d.id === 'film').assetId}`)).data.current.source.aspect, '9:16');
  assert.equal((await c.get(`/api/assets/${doc.deliverables.find((d) => d.id === 'tune').assetId}`)).data.type, 'music-project');
  assert.equal((await c.post(`/api/campaigns/${a.id}/build`, {})).data.built, 0, 'built deliverables are not duplicated');

  // Rebuild a design after editing copy: a new version of the same design.
  doc.deliverables[0].copy.headline = 'Aurora, now shipping';
  await c.put(`/api/campaigns/${a.id}`, { campaign: doc });
  const rb = await c.post(`/api/campaigns/${a.id}/build`, { deliverableIds: [post.id], rebuild: true });
  assert.equal(rb.data.built, 1);
  const d2 = (await c.get(`/api/designs/${post.assetId}`)).data;
  assert.equal(d2.currentVersion, 2);
  assert.ok(d2.current.source.layers.some((l) => l.text === 'Aurora, now shipping'));

  // Linking the wrong kind of asset is refused.
  const bad = JSON.parse(JSON.stringify(doc));
  bad.deliverables[0].assetId = site.id;
  const br = await c.put(`/api/campaigns/${a.id}`, { campaign: bad });
  assert.equal(br.status, 400);
  assert.match(br.data.error.message, /needs a design/);

  // Renders: PNG becomes a library image tied to the design version; PDF from a JPEG rendering.
  assert.equal((await c.upload(`/api/campaigns/${a.id}/render-upload?format=png&deliverableId=${doc.deliverables[2].id}`, PNG)).status, 400, 'copy-only cannot be rendered');
  assert.equal((await c.upload(`/api/campaigns/${a.id}/render-upload?format=jpeg&deliverableId=${post.id}`, PNG)).status, 400);
  const r1 = await c.upload(`/api/campaigns/${a.id}/render-upload?format=png&deliverableId=${post.id}`, PNG);
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  const img = (await c.get(`/api/assets/${r1.data.renderAssetId}`)).data;
  assert.equal(img.type, 'image');
  assert.equal(img.name, 'Aurora launch · Launch post (Instagram post)');
  const pdf = await c.upload(`/api/campaigns/${a.id}/render-upload?format=pdf&deliverableId=${post.id}`, JPEG);
  assert.equal(pdf.status, 201, JSON.stringify(pdf.data));
  assert.match(pdf.data.name, /\.pdf$/);

  // Readiness and linked assets.
  const linked = (await c.get(`/api/campaigns/${a.id}/linked`)).data;
  assert.equal(linked.assets[post.assetId].type, 'design');
  assert.ok(linked.checks.some((x) => /Sonic logo .* is not on the calendar/.test(x.text)));

  // Exports: calendar, copy deck, bundle with the current PNG and SVGs, project bundle.
  const ics = await c.post(`/api/campaigns/${a.id}/export`, { format: 'ics' });
  assert.equal(ics.status, 201);
  assert.match(String((await c.get(ics.data.downloadUrl)).data), /SUMMARY:Launch post · Instagram post/);
  const csv = String((await c.get((await c.post(`/api/campaigns/${a.id}/export`, { format: 'csv' })).data.downloadUrl)).data);
  assert.match(csv, /Aurora, now shipping/);
  const bundle = await c.post(`/api/campaigns/${a.id}/export`, { format: 'bundle' });
  assert.equal(bundle.status, 201, JSON.stringify(bundle.data));
  const names = (await c.get(bundle.data.downloadUrl)).data.toString('latin1');
  assert.match(names, /aurora-launch\/brief\.html/);
  assert.match(names, /aurora-launch\/images\/0\d-launch-post-instagram-post\.png/);
  assert.match(names, /aurora-launch\/designs\/0\d-display-ad-banner-mrec\.svg/);
  assert.match(names, /aurora-launch\/web\/0\d-aurora-page-landing-page-site\.zip/);
  assert.match(names, /aurora-launch\/calendar\.ics/);
  assert.match(names, /has not been rendered or exported yet/, 'unrendered linked work is listed in the brief');
  const hist = (await c.get('/api/exports', { projectId: p.id })).data;
  assert.ok((hist.items ?? hist).filter((e) => e.subjectId === a.id).length >= 4);

  // After the design changes, the old PNG is no longer current and the bundle falls back to SVG.
  await c.post(`/api/campaigns/${a.id}/build`, { deliverableIds: [post.id], rebuild: true });

  // Restore the plan-only version: three deliverables, nothing linked.
  const rs = await c.post(`/api/assets/${a.id}/versions/2/restore`);
  assert.ok([200, 201].includes(rs.status));
  cur = (await c.get(`/api/campaigns/${a.id}`)).data;
  assert.equal(cur.current.source.deliverables.length, 3);
  assert.ok(cur.current.source.deliverables.every((d) => !d.assetId));
  assert.equal((await c.get(`/api/designs/${post.assetId}`)).status, 200, 'restoring the campaign does not delete the designs it built');

  assert.equal((await c.get('/api/catalog')).data.workspaces.find((w) => w.id === 'marketing').status, 'available');
  const other = await signedIn(srv.base);
  assert.equal((await other.get(`/api/campaigns/${a.id}`)).status, 404);
  assert.equal((await other.post(`/api/campaigns/${a.id}/build`, {})).status, 404);
});

test('campaign AI: no provider fails clearly; bad model output changes nothing', async () => {
  const srv = await start();
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'P' })).data;
  const a = (await c.post('/api/campaigns', { projectId: p.id, name: 'C', campaign: newCampaign({ template: 'seasonal-sale', startDate: '2026-12-01' }) })).data;
  assert.equal((await c.post(`/api/campaigns/${a.id}/generate`, { kind: 'plan' })).status, 400, 'needs a message first');
  const doc = { ...a.current.source, message: 'Winter sale' };
  await c.put(`/api/campaigns/${a.id}`, { campaign: doc });
  const g = await waitDone(c, (await c.post(`/api/campaigns/${a.id}/generate`, { kind: 'copy' })).data.id);
  assert.equal(g.status, 'failed');
  assert.equal(g.error.code, 'provider_not_configured');

  const srv2 = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [testProvider({ text: 'I cannot help with that.' })] });
  const c2 = await signedIn(srv2.base);
  const p2 = (await c2.post('/api/projects', { name: 'P' })).data;
  const a2 = (await c2.post('/api/campaigns', { projectId: p2.id, name: 'C', campaign: { ...newCampaign({ template: 'event', startDate: '2026-12-01' }), message: 'Gala night' } })).data;
  const g2 = await waitDone(c2, (await c2.post(`/api/campaigns/${a2.id}/generate`, { kind: 'plan' })).data.id);
  assert.equal(g2.status, 'failed');
  assert.equal(g2.error.code, 'invalid_output');
  assert.equal((await c2.get(`/api/campaigns/${a2.id}`)).data.currentVersion, 1);
});
