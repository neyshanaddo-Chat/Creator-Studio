import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signedIn, testProvider, PNG } from './helpers.js';
import {
  sanitizeApp, appTemplates, renderScreenHtml, renderScreenJsx, auditScreen, flowGraph, flowLayout, checkJourney,
  parseGeneratedScreen, positionStyle, resolveRect, newElement, applyBrandToApp, contrastRatio,
} from '../../shared/appdesign.js';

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
  name: 'Checkout', background: 'background',
  elements: [
    { type: 'navbar', name: 'Top bar', x: 0, y: 44, w: 390, h: 56, constraint: { h: 'stretch', v: 'top' }, props: { title: 'Checkout', leading: 'back' } },
    { type: 'heading', x: 16, y: 120, w: 358, h: 36, props: { text: 'Your order' } },
    { type: 'list', x: 16, y: 170, w: 358, h: 150, props: { items: [{ title: 'Green sauce', trailing: '£6' }, { title: 'Red sauce', trailing: '£6' }] } },
    { type: 'button', name: 'Pay', x: 16, y: 760, w: 358, h: 52, constraint: { h: 'stretch', v: 'bottom' }, props: { label: 'Pay now' }, link: { action: 'navigate', target: 'home', transition: 'modal' } },
    { type: 'instance', props: { componentId: 'x' } },
    { type: 'nonsense' },
    { type: 'image', props: { assetId: 'ast_stolen', alt: 'Bottles' }, x: 16, y: 900, w: 358, h: 200 },
  ],
});

test('app design model: sanitising, constraints, rendering, flows, journeys and accessibility', () => {
  const doc = sanitizeApp({ platform: 'nope', tokens: { colors: { primary: 'red', accent: '#00FF00' }, headingFont: 'x"; y' }, screens: [
    { id: 'a', name: 'Home', elements: [{ type: 'button', x: 10, y: 10, w: 30, h: 30, props: { label: '' }, link: { action: 'navigate', target: 'missing' } }, { type: 'bogus' }, { type: 'text', props: { text: '<script>alert(1)</script>', color: 'javascript:x' } }] },
    { id: 'a', name: 'Second' },
  ] });
  assert.equal(doc.platform, 'mobile');
  assert.equal(doc.tokens.colors.primary, '#4f46e5');
  assert.equal(doc.tokens.colors.accent, '#00ff00');
  assert.equal(doc.tokens.headingFont, 'Inter');
  assert.notEqual(doc.screens[0].id, doc.screens[1].id, 'duplicate screen ids are fixed');
  assert.equal(doc.screens[0].elements.length, 2);
  assert.equal(doc.screens[0].elements[0].link.target, null, 'links to missing screens are cleared');
  assert.equal(doc.screens[0].elements[1].props.color, 'muted');

  const html = renderScreenHtml(doc, doc.screens[0], {});
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);

  // Constraints become CSS so exports adapt to other screen sizes.
  const el = { x: 16, y: 700, w: 358, h: 52, constraint: { h: 'stretch', v: 'bottom' } };
  assert.deepEqual(positionStyle(el, 390, 844), { position: 'absolute', left: 16, right: 16, bottom: 92, height: 52 });
  assert.deepEqual(resolveRect(el, 390, 430, 844, 932), { left: 16, top: 788, width: 398, height: 52 });
  assert.equal(resolveRect({ ...el, constraint: { h: 'right', v: 'top' } }, 390, 430, 844).left, 56);

  // Accessibility: tiny unlabeled button, broken link, missing heading, low contrast.
  const rules = auditScreen(doc, doc.screens[0]).map((i) => i.rule).sort();
  assert.deepEqual(rules, ['broken-link', 'heading', 'label', 'target-size']);
  const low = sanitizeApp({ screens: [{ elements: [{ type: 'heading', props: { text: 'Pale', color: '#dddddd' } }] }] });
  assert.equal(auditScreen(low, low.screens[0])[0].rule, 'contrast');
  assert.ok(contrastRatio('#000000', '#ffffff') > 20);

  // Templates render, pass their own audit and have working flows.
  for (const t of appTemplates()) {
    const d = sanitizeApp(t.build());
    for (const s of d.screens) {
      assert.ok(renderScreenHtml(d, s, { export: true }).includes('</html>'), `${t.id} renders`);
      assert.match(renderScreenJsx(d, s).code, /export default function \w+Screen\(\{ onNavigate/);
      if (!t.id.startsWith('blank')) assert.deepEqual(auditScreen(d, s).filter((i) => i.severity === 'error'), [], `${t.id}/${s.name} has no errors`);
    }
  }
  const mobile = sanitizeApp(appTemplates()[0].build());
  const { edges } = flowGraph(mobile);
  assert.ok(edges.some((e) => e.via === 'Sign in button'));
  assert.ok(edges.some((e) => /Tab bar: Profile/.test(e.via)), 'tab items create flow edges');
  assert.ok(flowLayout(mobile).nodes.every((n) => n.reachable), 'every template screen is reachable');
  assert.ok(checkJourney(mobile, mobile.journeys[0]).every((s) => s.ok));
  assert.equal(checkJourney(mobile, { steps: [mobile.screens[3].id, mobile.screens[2].id] })[0].ok, false);

  // JSX: className, style objects, navigation callbacks; no raw class or string styles.
  const jsx = renderScreenJsx(mobile, mobile.screens[0]).code;
  assert.match(jsx, /className="ui-button primary"/);
  assert.match(jsx, /style=\{\{ position: "absolute"/);
  assert.match(jsx, /onClick=\{\(\) => onNavigate\("home"\)\}/);
  assert.doesNotMatch(jsx, / class="| style="/);

  const branded = applyBrandToApp(mobile, { id: 'brd_1', colors: { primary: '#ffeb3b' }, typography: { headingGoogle: 'Bebas Neue' } });
  assert.equal(branded.tokens.colors.primary, '#ffeb3b');
  assert.equal(branded.tokens.colors.onPrimary, '#111111', 'text on primary stays readable');
  assert.equal(branded.tokens.headingFont, 'Bebas Neue');
  assert.equal(newElement('tabbar', mobile).constraint.v, 'bottom');

  const gen = parseGeneratedScreen('```json\n' + GENERATED + '\n```', mobile);
  assert.deepEqual(gen.elements.map((e) => e.type), ['navbar', 'heading', 'list', 'button', 'image']);
  assert.equal(gen.elements[3].link.target, mobile.screens[1].id, 'links resolve by screen name');
  assert.equal(gen.elements[4].props.assetId, null, 'generated output cannot reference assets');
  assert.equal(gen.height, 1124, 'tall content makes a scrolling screen');
  assert.throws(() => parseGeneratedScreen('No thanks', mobile), /did not return JSON/);
});

test('app design workflow: create, edit, generate a screen, audit, preview, export code and restore', async () => {
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [testProvider({ text: GENERATED })] });
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'Ferment Lab' })).data;
  const img = (await c.upload(`/api/assets/upload?projectId=${p.id}&name=Bottle&type=image`, PNG)).data.asset;
  const brand = (await c.post('/api/brands', { projectId: p.id, name: 'Ferment', colors: { primary: '#14532d', accent: '#f97316' } })).data;
  const tpl = appTemplates().find((t) => t.id === 'mobile-app').build();
  const created = await c.post('/api/app-designs', { projectId: p.id, name: 'Ferment app', doc: applyBrandToApp(sanitizeApp(tpl), brand) });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const a = created.data;
  assert.equal(a.type, 'app-design');
  assert.equal(a.workspace, 'app');
  assert.equal(a.metadata.screens, 4);
  assert.equal(a.metadata.a11yErrors, 0);
  assert.equal(a.current.source.tokens.brandId, brand.id);

  // Edit: place an image on the detail screen and make a reusable component from a card.
  const doc = a.current.source;
  doc.screens[2].elements.find((e) => e.type === 'image').props.assetId = img.id;
  const card = doc.screens[1].elements.find((e) => e.type === 'card');
  doc.components.push({ id: 'cmp_card', name: 'Routine card', w: card.w, h: card.h, elements: [{ ...card, x: 0, y: 0, id: 'inner' }] });
  doc.screens[1].elements.push({ id: 'inst1', type: 'instance', name: 'Routine card', x: 16, y: 570, w: card.w, h: card.h, props: { componentId: 'cmp_card' } });
  const saved = await c.put(`/api/app-designs/${a.id}`, { doc, changes: 'Image and component' });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.currentVersion, 2);
  assert.equal(saved.data.metadata.components, 1);

  // Generate a new screen; it is saved as version 3.
  const g = await c.post(`/api/app-designs/${a.id}/generate`, { brief: 'A checkout screen for ordering two hot sauces.' });
  assert.equal(g.status, 202);
  const done = await waitDone(c, g.data.id);
  assert.equal(done.status, 'completed', JSON.stringify(done.error));
  assert.equal(done.workspace, 'app');
  const v3 = (await c.get(`/api/app-designs/${a.id}`)).data;
  assert.equal(v3.currentVersion, 3);
  assert.equal(v3.current.source.screens.length, 5);
  assert.equal(v3.current.source.screens[4].name, 'Checkout');
  assert.match(v3.versions[0].changes, /Generated screen "Checkout"/);

  // Rewrite an existing screen in place.
  const profileId = v3.current.source.screens[3].id;
  const g2 = await c.post(`/api/app-designs/${a.id}/generate`, { brief: 'Redo the profile screen as a checkout.', screenId: profileId });
  assert.equal((await waitDone(c, g2.data.id)).status, 'completed');
  const v4 = (await c.get(`/api/app-designs/${a.id}`)).data;
  assert.equal(v4.current.source.screens[3].id, profileId);
  assert.equal(v4.current.source.screens[3].name, 'Profile', 'rewritten screens keep their name and id');

  // Audit endpoint.
  const audit = (await c.get(`/api/app-designs/${a.id}/audit`)).data;
  assert.equal(audit.screens.length, 5);
  assert.ok(audit.journeys[0].steps.every((s) => s.ok));
  assert.ok(audit.flow.edges.length > 3);

  // Screen preview in a tab.
  const prev = await c.get(`/api/app-designs/${a.id}/screens/${doc.screens[2].id}`);
  assert.equal(prev.status, 200);
  assert.match(prev.headers.get('content-security-policy'), /sandbox/);
  assert.match(prev.data.toString(), new RegExp(`/api/assets/${img.id}/file`));
  assert.equal((await c.get(`/api/app-designs/${a.id}/screens/missing`)).status, 404);

  // Exports.
  const zip = await c.post(`/api/app-designs/${a.id}/export`, { format: 'zip' });
  assert.equal(zip.status, 201, JSON.stringify(zip.data));
  const z = (await c.get(zip.data.downloadUrl)).data.toString('latin1');
  for (const f of ['index.html', 'sign-in.html', 'home.html', 'detail.html', 'checkout.html', 'tokens.css', 'flow.svg', 'app.json', 'tokens.json', 'SPEC.md', `assets/${img.id}.png`]) assert.ok(z.includes(f), `zip contains ${f}`);
  assert.match(z, /onclick="csGo\('home.html','fade'\);return false"/, 'prototype links between screen files');
  assert.match(z, /--primary:#14532d/, 'brand colours in the tokens');
  assert.match(z, /data-component="cmp_card"/, 'component instances are rendered');
  assert.match(z, /## Accessibility report/);
  const react = await c.post(`/api/app-designs/${a.id}/export`, { format: 'react' });
  const rz = (await c.get(react.data.downloadUrl)).data.toString('latin1');
  for (const f of ['package.json', 'src/App.jsx', 'src/tokens.css', 'src/screens/SignInScreen.jsx', 'src/screens/CheckoutScreen.jsx', `public/assets/${img.id}.png`]) assert.ok(rz.includes(f), `react export contains ${f}`);
  const tokens = await c.post(`/api/app-designs/${a.id}/export`, { format: 'tokens' });
  const tj = (await c.get(tokens.data.downloadUrl)).data;
  assert.equal(tj.color.primary.$value, '#14532d');
  assert.equal((await c.post(`/api/app-designs/${a.id}/export`, { format: 'exe' })).status, 400);
  const exports = (await c.get(`/api/exports?projectId=${p.id}`)).data;
  assert.equal(exports.filter((e) => e.subjectType === 'app-design').length, 3);

  // Project bundle includes the prototype.
  const bundle = await c.post(`/api/projects/${p.id}/export`);
  assert.match((await c.get(bundle.data.downloadUrl)).data.toString('latin1'), /apps\/ferment-app-.*-prototype\.zip/);

  // Restore version 2: original screens come back, nothing lost.
  const r = (await c.post(`/api/assets/${a.id}/versions/2/restore`)).data;
  assert.equal(r.current.source.screens.length, 4);
  assert.equal(r.currentVersion, 5);
});

test('app design generation: invalid output changes nothing; no provider is honest', async () => {
  const srv = await start({ env: { TEST_PROVIDER_KEY: 'x' }, providers: [testProvider({ text: '{"name": "x", "elements": []}' })] });
  const c = await signedIn(srv.base);
  const p = (await c.post('/api/projects', { name: 'X' })).data;
  const a = (await c.post('/api/app-designs', { projectId: p.id, name: 'App', doc: {} })).data;
  const done = await waitDone(c, (await c.post(`/api/app-designs/${a.id}/generate`, { brief: 'Anything at all for this app.' })).data.id);
  assert.equal(done.status, 'failed');
  assert.equal(done.error.code, 'invalid_output');
  assert.equal((await c.get(`/api/app-designs/${a.id}`)).data.currentVersion, 1);

  const bare = await start();
  const c2 = await signedIn(bare.base);
  const p2 = (await c2.post('/api/projects', { name: 'Y' })).data;
  const a2 = (await c2.post('/api/app-designs', { projectId: p2.id, name: 'App', doc: {} })).data;
  const g2 = (await c2.post(`/api/app-designs/${a2.id}/generate`, { brief: 'A screen about anything at all.' })).data;
  assert.equal(g2.status, 'failed');
  assert.equal(g2.error.code, 'provider_not_configured');
  assert.match(g2.error.message, /ANTHROPIC_API_KEY/);
});

test('app design security: ownership and image references are enforced', async () => {
  const srv = await start();
  const a = await signedIn(srv.base);
  const b = await signedIn(srv.base);
  const pa = (await a.post('/api/projects', { name: 'A' })).data;
  const pb = (await b.post('/api/projects', { name: 'B' })).data;
  const secret = (await a.upload(`/api/assets/upload?projectId=${pa.id}&name=Secret&type=image`, PNG)).data.asset;
  const app = (await a.post('/api/app-designs', { projectId: pa.id, name: 'Mine', doc: {} })).data;
  for (const [m, path, body] of [['get', `/api/app-designs/${app.id}`], ['get', `/api/app-designs/${app.id}/audit`], ['get', `/api/app-designs/${app.id}/screens/x`], ['put', `/api/app-designs/${app.id}`, { doc: {} }], ['post', `/api/app-designs/${app.id}/export`, { format: 'zip' }], ['post', `/api/app-designs/${app.id}/generate`, { brief: 'steal this app design please' }]]) {
    assert.equal((await b[m](path, body)).status, 404, `${m} ${path}`);
  }
  const d = sanitizeApp({ screens: [{ elements: [{ type: 'image', props: { assetId: secret.id } }] }] });
  assert.equal((await b.post('/api/app-designs', { projectId: pb.id, name: 'Steal', doc: d })).status, 404);
  assert.equal((await a.get(`/api/app-designs/${secret.id}`)).status, 404);
});
