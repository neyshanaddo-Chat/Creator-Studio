import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedIn, testProvider, PNG } from './helpers.js';
import { sanitizeSite, siteTemplates, renderPageHtml, renderPageJsx, safeHref, parseGeneratedPage, newSection, applyBrandToSite } from '../../shared/website.js';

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

const GENERATED = JSON.stringify({
  name: 'Home', title: 'Ferment Lab', description: 'Small-batch hot sauce from Leeds.',
  sections: [
    { type: 'nav', variant: 'simple', data: { brand: 'Ferment Lab', links: [{ label: 'Sauces', href: '#sauces' }] } },
    { type: 'hero', variant: 'centered', data: { heading: 'Hot sauce, slowly fermented', subheading: 'Small batches, real chillies.', primaryCta: 'Shop', primaryHref: '#sauces' } },
    { type: 'html', data: { code: '<script>alert(1)</script>' } },
    { type: 'bogus', data: {} },
    { type: 'features', variant: 'grid', data: { heading: 'Three sauces', columns: '3', items: [{ title: 'Green', text: 'Bright and sharp.' }] } },
    { type: 'footer', data: { text: '© Ferment Lab', links: [{ label: 'Bad', href: 'javascript:alert(1)' }] } },
  ],
});

test('website model: sanitising, links, rendering to HTML and JSX', () => {
  assert.equal(safeHref('javascript:alert(1)'), '#');
  assert.equal(safeHref('//evil.example'), '#');
  assert.equal(safeHref('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(safeHref('about'), 'about');
  assert.equal(safeHref('mailto:a@b.co'), 'mailto:a@b.co');

  const site = sanitizeSite({ theme: { colors: { primary: 'red', accent: '#00FF00' }, headingFont: 'x"; y' }, pages: [
    { name: 'Home', path: 'not-index', sections: [{ type: 'hero', data: { heading: '<img src=x onerror=alert(1)>', primaryCta: 'Go', primaryHref: 'about' } }, { type: 'nope' }] },
    { name: 'About', sections: [newSection('text')] }, { name: 'About', sections: [] },
  ] });
  assert.equal(site.pages[0].path, 'index');
  assert.deepEqual(site.pages.map((p) => p.path), ['index', 'about', 'about-2']);
  assert.equal(site.pages[0].sections.length, 1);
  assert.equal(site.theme.colors.primary, '#111827');
  assert.equal(site.theme.colors.accent, '#00ff00');
  assert.equal(site.theme.headingFont, 'Space Grotesk');

  const html = renderPageHtml(site, site.pages[0], {});
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /href="about.html"/, 'page links resolve to files');
  assert.match(html, /--accent:#00ff00/);

  const jsx = renderPageJsx(site, site.pages[0]);
  assert.equal(jsx.name, 'Home');
  assert.match(jsx.code, /className="section hero/);
  assert.doesNotMatch(jsx.code, / class="/);
  assert.match(jsx.code, /href="\/about"/);

  for (const tpl of siteTemplates()) {
    const s = sanitizeSite({ pages: tpl.pages });
    for (const p of s.pages) assert.ok(renderPageHtml(s, p).includes('</html>'), `${tpl.id} renders`);
  }
  const branded = applyBrandToSite(site, { id: 'brd_1', colors: { primary: '#222222' }, typography: { headingGoogle: 'Bebas Neue' } });
  assert.equal(branded.theme.colors.primary, '#222222');
  assert.equal(branded.theme.headingFont, 'Bebas Neue');

  const page = parseGeneratedPage('```json\n' + GENERATED + '\n```');
  assert.deepEqual(page.sections.map((s) => s.type), ['nav', 'hero', 'features', 'footer'], 'unknown and raw HTML sections are dropped');
  assert.equal(page.sections[3].data.links[0].href, '#');
  assert.throws(() => parseGeneratedPage('Sorry, I cannot help'), /did not return JSON/);
});

test('website workflow: create, edit, generate a page, version, preview and export source', async () => {
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [testProvider({ text: GENERATED })] });
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'Ferment Lab' })).data;
  const img = (await c.upload(`/api/assets/upload?projectId=${p.id}&name=Bottle&type=image`, PNG)).data.asset;
  const tpl = siteTemplates().find((t) => t.id === 'landing');
  const created = await c.post('/api/websites', { projectId: p.id, name: 'Ferment Lab site', site: { pages: tpl.pages } });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const w = created.data;
  assert.equal(w.type, 'website');
  assert.equal(w.workspace, 'website');
  assert.equal(w.metadata.pages, 1);

  // Edit: place an image in the hero and add a page.
  const site = w.current.source;
  const hero = site.pages[0].sections.find((s) => s.type === 'hero');
  hero.data.image = img.id;
  site.pages.push({ name: 'About', sections: [newSection('text')] });
  const saved = await c.put(`/api/websites/${w.id}`, { site, changes: 'Hero image and about page' });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.currentVersion, 2);
  assert.equal(saved.data.metadata.pages, 2);

  // Generate a new page with the text provider; it is saved as version 3.
  const g = await c.post(`/api/websites/${w.id}/generate`, { brief: 'A page for a small-batch fermented hot sauce company in Leeds.' });
  assert.equal(g.status, 202);
  const done = await waitDone(c, g.data.id);
  assert.equal(done.status, 'completed', JSON.stringify(done.error));
  assert.deepEqual(done.outputAssetIds, [w.id]);
  const v3 = (await c.get(`/api/websites/${w.id}`)).data;
  assert.equal(v3.currentVersion, 3);
  assert.equal(v3.current.source.pages.length, 3);
  assert.equal(v3.current.source.pages[2].title, 'Ferment Lab');
  assert.equal(v3.current.source.pages[2].path, 'home', 'generated pages get a file name from their name');
  assert.match(v3.versions[0].changes, /Generated page/);

  // Regenerate into an existing page (replace its sections).
  const aboutId = v3.current.source.pages[1].id;
  const g2 = await c.post(`/api/websites/${w.id}/generate`, { brief: 'Rewrite the about page for the sauce company.', pageId: aboutId });
  assert.equal((await waitDone(c, g2.data.id)).status, 'completed');
  const v4 = (await c.get(`/api/websites/${w.id}`)).data;
  assert.equal(v4.current.source.pages.length, 3);
  assert.equal(v4.current.source.pages[1].id, aboutId);
  assert.equal(v4.current.source.pages[1].sections[1].type, 'hero');

  // Preview page in a tab: sandboxed and uses library image URLs.
  const prev = await c.get(`/api/websites/${w.id}/pages/index.html`);
  assert.equal(prev.status, 200);
  assert.match(prev.headers.get('content-security-policy'), /sandbox/);
  assert.match(prev.data.toString(), new RegExp(`/api/assets/${img.id}/file`));
  assert.equal((await c.get(`/api/websites/${w.id}/pages/missing`)).status, 404);

  // Exports.
  const zip = await c.post(`/api/websites/${w.id}/export`, { format: 'zip' });
  assert.equal(zip.status, 201, JSON.stringify(zip.data));
  assert.equal(zip.data.mime, 'application/zip');
  const zbytes = (await c.get(zip.data.downloadUrl)).data.toString('latin1');
  for (const f of ['index.html', 'about.html', 'styles.css', 'site.json', 'DESIGN.md', `assets/${img.id}.png`]) assert.ok(zbytes.includes(f), `zip contains ${f}`);
  assert.match(zbytes, /<link rel="stylesheet" href="styles.css">/);
  assert.match(zbytes, new RegExp(`src="assets/${img.id}.png"`));
  const react = await c.post(`/api/websites/${w.id}/export`, { format: 'react' });
  const rbytes = (await c.get(react.data.downloadUrl)).data.toString('latin1');
  for (const f of ['package.json', 'src/App.jsx', 'src/main.jsx', 'src/site.css', 'src/pages/Home.jsx', `public/assets/${img.id}.png`]) assert.ok(rbytes.includes(f), `react export contains ${f}`);
  const json = await c.post(`/api/websites/${w.id}/export`, { format: 'json' });
  assert.equal(json.status, 201);
  assert.equal((await c.post(`/api/websites/${w.id}/export`, { format: 'exe' })).status, 400);

  // Restore version 2.
  const r = (await c.post(`/api/assets/${w.id}/versions/2/restore`)).data;
  assert.equal(r.current.source.pages.length, 2);
});

test('website generation: invalid output fails without changing the site; no provider is honest', async () => {
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [testProvider({ text: 'I would rather write a poem.' })] });
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'X' })).data;
  const w = (await c.post('/api/websites', { projectId: p.id, name: 'Site', site: { pages: siteTemplates()[3].pages } })).data;
  const g = await c.post(`/api/websites/${w.id}/generate`, { brief: 'Anything at all for this site please.' });
  const done = await waitDone(c, g.data.id);
  assert.equal(done.status, 'failed');
  assert.equal(done.error.code, 'invalid_output');
  assert.equal((await c.get(`/api/websites/${w.id}`)).data.currentVersion, 1);

  const bare = await start();
  const c2 = await signedIn(bare.base);
  const p2 = (await c2.post('/api/projects', { name: 'Y' })).data;
  const w2 = (await c2.post('/api/websites', { projectId: p2.id, name: 'Site', site: {} })).data;
  const g2 = (await c2.post(`/api/websites/${w2.id}/generate`, { brief: 'A page about anything at all.' })).data;
  assert.equal(g2.status, 'failed');
  assert.equal(g2.error.code, 'provider_not_configured');
  assert.match(g2.error.message, /ANTHROPIC_API_KEY/);
});

test('website security: ownership and image references are enforced', async () => {
  const srv = await start();
  const a = await signedIn(srv.base);
  const b = await signedIn(srv.base);
  const pa = (await a.post('/api/projects', { name: 'A' })).data;
  const pb = (await b.post('/api/projects', { name: 'B' })).data;
  const secret = (await a.upload(`/api/assets/upload?projectId=${pa.id}&name=Secret&type=image`, PNG)).data.asset;
  const w = (await a.post('/api/websites', { projectId: pa.id, name: 'Mine', site: {} })).data;
  for (const [m, path, body] of [['get', `/api/websites/${w.id}`], ['get', `/api/websites/${w.id}/pages/index`], ['put', `/api/websites/${w.id}`, { site: {} }], ['post', `/api/websites/${w.id}/export`, { format: 'zip' }], ['post', `/api/websites/${w.id}/generate`, { brief: 'steal this website please' }]]) {
    assert.equal((await b[m](path, body)).status, 404, `${m} ${path}`);
  }
  const s = sanitizeSite({ pages: [{ sections: [{ type: 'hero', data: { heading: 'x', image: secret.id } }] }] });
  assert.equal((await b.post('/api/websites', { projectId: pb.id, name: 'Steal', site: s })).status, 404);
  assert.equal((await a.get(`/api/websites/${secret.id}`)).status, 404);
});
