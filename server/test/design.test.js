import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedIn, PNG } from './helpers.js';
import { sanitizeDesign, applyBrand, renderDesignSvg, newLayer, blankDesign } from '../../shared/design.js';
import { jpegSize } from '../src/lib/pdf.js';

// 8x6 JPEG
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwC7RRRXwR+kn//Z', 'base64');

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.close(); });

test('design model: sanitising drops unsafe input and brand roles recolour layers', () => {
  const doc = sanitizeDesign({
    width: 99999, height: 'x', background: 'red', layers: [
      { type: 'script', x: 1 },
      { id: 'a', type: 'text', text: 'Hi <script>alert(1)</script> onload=x javascript:y', fontFamily: 'Bad"; font', colorRole: 'accent', fontRole: 'heading', fontWeight: 123 },
      { id: 'a', type: 'rect', fill: '#123456', fillRole: 'nope', evil: true },
    ],
  });
  assert.equal(doc.width, 8000);
  assert.equal(doc.height, 1080);
  assert.equal(doc.background, '#ffffff');
  assert.equal(doc.layers.length, 2);
  assert.notEqual(doc.layers[0].id, doc.layers[1].id, 'duplicate ids are replaced');
  assert.equal(doc.layers[0].fontFamily, 'Inter');
  assert.equal(doc.layers[0].fontWeight, 400);
  assert.equal(doc.layers[1].evil, undefined);
  assert.equal(doc.layers[1].fillRole, null);
  const svg = renderDesignSvg(doc);
  assert.doesNotMatch(svg, /<script|onload=|javascript:/i);
  const branded = applyBrand(doc, { id: 'brd_1', colors: { accent: '#00AA55' }, typography: { headingGoogle: 'Bebas Neue' } });
  assert.equal(branded.layers[0].color, '#00aa55');
  assert.equal(branded.layers[0].fontFamily, 'Bebas Neue');
  assert.equal(branded.layers[1].fill, '#123456', 'unbound colours are kept');
  assert.equal(branded.brandId, 'brd_1');
  assert.deepEqual(jpegSize(JPEG), { width: 8, height: 6, components: 3 });
});

test('design workflow: create, place image, apply brand, version, restore, render and export', async () => {
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'Poster campaign' })).data;
  const brand = (await c.post('/api/brands', { projectId: p.id, name: 'Acme', colors: { primary: '#101820', secondary: '#555555', accent: '#ff3366', neutral: '#fafafa' }, typography: { headingGoogle: 'Bebas Neue', heading: '"Bebas Neue", sans-serif' } })).data;
  const img = (await c.upload(`/api/assets/upload?projectId=${p.id}&name=Photo&type=image`, PNG)).data.asset;

  const doc = blankDesign({ width: 1080, height: 1350 });
  const title = newLayer('text', doc, { text: 'Launch day & more' });
  const photo = newLayer('image', doc, { assetId: img.id, mask: 'circle' });
  doc.layers.push(newLayer('rect', doc), photo, title);
  const created = await c.post('/api/designs', { projectId: p.id, name: 'Launch poster', doc, preview: `data:image/png;base64,${PNG.toString('base64')}` });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const d = created.data;
  assert.equal(d.type, 'design');
  assert.equal(d.workspace, 'graphic');
  assert.equal(d.metadata.layers, 3);
  assert.ok(d.previewUrl, 'preview image is stored for grids');
  assert.equal(d.current.source.layers[2].text, 'Launch day & more');

  // Listed in the project and in the shared asset library.
  assert.equal((await c.get(`/api/designs?projectId=${p.id}`)).data.length, 1);
  assert.ok((await c.get(`/api/assets?projectId=${p.id}&type=design`)).data.items.some((a) => a.id === d.id));

  // Save a branded version.
  const branded = applyBrand(d.current.source, brand);
  const saved = await c.put(`/api/designs/${d.id}`, { doc: branded, changes: 'Applied Acme brand', name: 'Launch poster A' });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.currentVersion, 2);
  assert.equal(saved.data.name, 'Launch poster A');
  assert.equal(saved.data.metadata.brandId, brand.id);
  const v2 = (await c.get(`/api/designs/${d.id}`)).data;
  assert.equal(v2.current.source.layers[2].color, '#101820');
  assert.equal(v2.current.source.layers[2].fontFamily, 'Bebas Neue');
  assert.equal(v2.versions.find((v) => v.versionNumber === 1).source.layers[2].color, '#111111', 'version 1 is preserved');

  // Restore version 1 as version 3.
  const restored = (await c.post(`/api/assets/${d.id}/versions/1/restore`)).data;
  assert.equal(restored.currentVersion, 3);
  assert.equal(restored.current.source.layers[2].color, '#111111');

  // Render: image embedded, text escaped, fonts referenced.
  const svg = (await c.get(`/api/designs/${d.id}/render.svg?v=2`));
  assert.equal(svg.status, 200);
  const text = svg.data.toString();
  assert.match(text, /^<svg/);
  assert.match(text, /data:image\/png;base64,/);
  assert.match(text, /Launch day &amp;/);
  assert.match(text, /fonts\.googleapis\.com/);
  assert.match(text, /clipPath/);

  // Server exports.
  const svgExp = await c.post(`/api/designs/${d.id}/export`, { format: 'svg' });
  assert.equal(svgExp.status, 201, JSON.stringify(svgExp.data));
  assert.equal(svgExp.data.mime, 'image/svg+xml');
  const jsonExp = await c.post(`/api/designs/${d.id}/export`, { format: 'json' });
  const dl = (await c.get(jsonExp.data.downloadUrl)).data;
  const body = Buffer.isBuffer(dl) ? JSON.parse(dl.toString()) : dl;
  assert.equal(body.format, 'creative-studio.design');
  assert.equal(body.document.layers.length, 3);

  // Browser-rendered exports: raster stored as is, PDF wraps the JPEG.
  const png = await c.upload(`/api/designs/${d.id}/export-upload?format=png`, PNG);
  assert.equal(png.status, 201);
  assert.equal(png.data.mime, 'image/png');
  const pdf = await c.upload(`/api/designs/${d.id}/export-upload?format=pdf`, JPEG);
  assert.equal(pdf.status, 201, JSON.stringify(pdf.data));
  assert.equal(pdf.data.mime, 'application/pdf');
  const pdfBytes = (await c.get(pdf.data.downloadUrl)).data;
  assert.equal(pdfBytes.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdfBytes.toString('latin1'), /\/MediaBox \[0 0 810 1012\.5\]/);
  assert.equal((await c.upload(`/api/designs/${d.id}/export-upload?format=pdf`, PNG)).status, 400);
  assert.equal((await c.upload(`/api/designs/${d.id}/export-upload?format=gif`, PNG)).status, 400);

  // Project bundle includes the rendered design.
  const bundle = await c.post(`/api/projects/${p.id}/export`);
  assert.equal(bundle.status, 201);
  const zip = (await c.get(bundle.data.downloadUrl)).data.toString('latin1');
  assert.match(zip, /designs\/launch-poster-a-/);
});

test('design security: other users cannot read designs or place their assets', async () => {
  const a = await signedIn(srv.base);
  const b = await signedIn(srv.base);
  const pa = (await a.post('/api/projects', { name: 'A' })).data;
  const pb = (await b.post('/api/projects', { name: 'B' })).data;
  const secret = (await a.upload(`/api/assets/upload?projectId=${pa.id}&name=Secret&type=image`, PNG)).data.asset;
  const d = (await a.post('/api/designs', { projectId: pa.id, name: 'Mine', doc: blankDesign() })).data;

  assert.equal((await b.get(`/api/designs/${d.id}`)).status, 404);
  assert.equal((await b.get(`/api/designs/${d.id}/render.svg`)).status, 404);
  assert.equal((await b.put(`/api/designs/${d.id}`, { doc: blankDesign() })).status, 404);
  assert.equal((await b.post(`/api/designs/${d.id}/export`, { format: 'svg' })).status, 404);

  const doc = blankDesign();
  doc.layers.push(newLayer('image', doc, { assetId: secret.id }));
  assert.equal((await b.post('/api/designs', { projectId: pb.id, name: 'Steal', doc })).status, 404);
  assert.equal((await b.post('/api/designs', { projectId: pa.id, name: 'Other project', doc: blankDesign() })).status, 404);

  // A non-design asset is not served through the design routes.
  assert.equal((await a.get(`/api/designs/${secret.id}`)).status, 404);
  // Non-image assets cannot be placed.
  const notImage = (await a.post('/api/assets', { projectId: pa.id, type: 'source', name: 'Notes', source: { a: 1 } })).data;
  const bad = blankDesign();
  bad.layers.push(newLayer('image', bad, { assetId: notImage.id }));
  assert.equal((await a.put(`/api/designs/${d.id}`, { doc: bad })).status, 400);
});
