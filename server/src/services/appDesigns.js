import { badRequest, notFound, now } from '../lib/util.js';
import { createZip } from '../lib/zip.js';
import {
  sanitizeApp, appImageIds, renderScreenHtml, renderScreenJsx, tokensCss, googleFontsLink, screenSlug,
  flowSvg, flowGraph, auditApp, checkJourney, screenGenerationPrompt, parseGeneratedScreen, PLATFORMS, baseFrame, COMPONENTS, COLOR_ROLES,
} from '../../../shared/appdesign.js';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' };
const safeName = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'app';
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * App Design documents. An app design is an asset of type "app-design" whose versions hold the
 * screens, design tokens, reusable components and journeys as editable source. Saving,
 * generating and restoring each add a version, so every earlier state can be restored.
 */
export function appDesignService(db, { assets, identities, generations }) {
  const require = (ownerId, id) => {
    const a = assets.get(ownerId, id);
    if (a.type !== 'app-design') throw notFound('App design');
    return a;
  };
  const checkRefs = (ownerId, doc) => {
    for (const id of appImageIds(doc)) {
      const a = assets.get(ownerId, id);
      if (!a.current?.file?.mime?.startsWith('image/')) throw badRequest(`"${a.name}" is not an image.`);
    }
    if (doc.tokens.brandId) identities.brands.get(ownerId, doc.tokens.brandId);
  };
  const meta = (doc) => {
    const issues = auditApp(doc).flatMap((s) => s.issues);
    return { platform: doc.platform, screens: doc.screens.length, components: doc.components.length, brandId: doc.tokens.brandId, a11yErrors: issues.filter((i) => i.severity === 'error').length, a11yWarnings: issues.filter((i) => i.severity === 'warning').length };
  };
  const docOf = (a) => sanitizeApp(a.current?.source);

  const svc = {
    list(ownerId, { projectId } = {}) { return assets.list(ownerId, { projectId, type: 'app-design', limit: 200 }).items; },
    get: require,

    async create(ownerId, { projectId, name, doc }) {
      const clean = sanitizeApp(doc);
      checkRefs(ownerId, clean);
      const { asset } = await assets.create(ownerId, { projectId, type: 'app-design', name, workspace: 'app', source: clean, metadata: meta(clean), changes: 'Created app design' });
      return asset;
    },

    async save(ownerId, id, { doc, changes }) {
      require(ownerId, id);
      const clean = sanitizeApp(doc);
      checkRefs(ownerId, clean);
      await assets.addVersion(ownerId, id, { source: clean, changes: changes || 'Edited app design' });
      return assets.update(ownerId, id, { metadata: meta(clean) });
    },

    audit(ownerId, id) {
      const doc = docOf(require(ownerId, id));
      return { screens: auditApp(doc), journeys: doc.journeys.map((j) => ({ id: j.id, name: j.name, steps: checkJourney(doc, j) })), flow: flowGraph(doc) };
    },

    /** Standalone HTML for one screen, as a clickable prototype page (for a new tab). */
    renderScreen(ownerId, id, screenId) {
      const doc = docOf(require(ownerId, id));
      const screen = doc.screens.find((s) => s.id === screenId) ?? (screenId ? null : doc.screens[0]);
      if (!screen) throw notFound('Screen');
      return renderScreenHtml(doc, screen, { imageUrl: (aid) => `/api/assets/${aid}/file` });
    },

    /** Queues a text generation that designs one screen; the result is saved as a new version. */
    generateScreen(ownerId, id, { brief, screenId, providerId, modelId }) {
      const a = require(ownerId, id);
      const doc = docOf(a);
      const brand = doc.tokens.brandId ? identities.brands.get(ownerId, doc.tokens.brandId) : null;
      const target = screenId ? doc.screens.find((s) => s.id === screenId) : null;
      if (screenId && !target) throw notFound('Screen');
      return generations.create(ownerId, {
        projectId: a.projectId, workspace: 'app', task: 'text', providerId, modelId, subjectType: 'app-design', subjectId: a.id,
        compiledPrompt: screenGenerationPrompt({ brief, doc, appName: a.name, brand, screenName: target?.name }),
        input: {
          purpose: 'app-screen', appId: a.id, screenId: screenId ?? null, brief: brief.slice(0, 2000), maxTokens: 8000,
          system: 'You are a senior product designer. You return only valid JSON that follows the given schema exactly.',
        },
      });
    },

    async applyGeneratedScreen(ownerId, g, result) {
      const a = require(ownerId, g.input.appId);
      const doc = docOf(a);
      let screen;
      try { screen = parseGeneratedScreen(result.text, doc); } catch (e) {
        throw Object.assign(new Error(`${e.message} Nothing was changed. Try again or simplify the brief.`), { code: 'invalid_output', retryable: true });
      }
      const idx = g.input.screenId ? doc.screens.findIndex((s) => s.id === g.input.screenId) : -1;
      if (idx >= 0) doc.screens[idx] = { ...screen, id: doc.screens[idx].id, name: doc.screens[idx].name };
      else doc.screens.push(screen);
      const clean = sanitizeApp(doc);
      await assets.addVersion(ownerId, a.id, { source: clean, changes: `Generated screen "${idx >= 0 ? doc.screens[idx].name : screen.name}" (${g.provider} ${g.model})`, generationId: g.id });
      assets.update(ownerId, a.id, { metadata: meta(clean) });
      return [a.id];
    },

    /**
     * Design-to-code export.
     *   zip     clickable HTML/CSS prototype (one file per screen), flow.svg, app.json and SPEC.md
     *   react   Vite + React project with one component per screen and state-based navigation
     *   tokens  design tokens in the W3C Design Tokens format
     *   json    the editable app document
     */
    async exportFiles(ownerId, id, { format = 'zip' } = {}) {
      const a = require(ownerId, id);
      const doc = docOf(a);
      const base = safeName(a.name);
      const docJson = () => JSON.stringify({ format: 'creative-studio.app-design', schemaVersion: 1, exportedAt: now(), name: a.name, version: a.currentVersion, app: doc }, null, 2);
      if (format === 'json') return { name: `${base}-app.json`, buffer: Buffer.from(docJson()) };
      if (format === 'tokens') return { name: `${base}-tokens.json`, buffer: Buffer.from(JSON.stringify(designTokens(doc), null, 2)) };
      const files = {};
      for (const aid of appImageIds(doc)) {
        try {
          const { buffer, mime } = await assets.readCurrentBuffer(ownerId, aid);
          files[aid] = { path: `assets/${aid}.${EXT[mime] ?? 'bin'}`, buffer };
        } catch { /* image deleted since it was placed: shown as a placeholder */ }
      }
      const spec = appSpec(a.name, doc);
      const start = doc.screens.find((s) => s.id === doc.startScreenId);
      if (format === 'zip') {
        const entries = doc.screens.map((s) => ({ name: `${base}/${screenSlug(doc, s)}.html`, data: renderScreenHtml(doc, s, { export: true, cssHref: 'tokens.css', imageUrl: (aid) => files[aid]?.path ?? null }) }));
        entries.push({ name: `${base}/index.html`, data: `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${screenSlug(doc, start)}.html"><title>${escapeHtml(a.name)}</title><a href="${screenSlug(doc, start)}.html">Open the prototype</a>\n` });
        entries.push({ name: `${base}/tokens.css`, data: tokensCss(doc) });
        entries.push({ name: `${base}/flow.svg`, data: flowSvg(doc) });
        for (const f of Object.values(files)) entries.push({ name: `${base}/${f.path}`, data: f.buffer });
        entries.push({ name: `${base}/app.json`, data: docJson() });
        entries.push({ name: `${base}/tokens.json`, data: JSON.stringify(designTokens(doc), null, 2) });
        entries.push({ name: `${base}/SPEC.md`, data: spec });
        return { name: `${base}-prototype.zip`, buffer: createZip(entries) };
      }
      if (format === 'react') {
        const screens = doc.screens.map((s) => ({ s, slug: screenSlug(doc, s), ...renderScreenJsx(doc, s, { imageUrl: (aid) => (files[aid] ? `/${files[aid].path}` : null) }) }));
        const seen = new Set();
        for (const x of screens) { let n = x.name, i = 2; while (seen.has(n)) n = `${x.name}${i++}`; x.code = x.code.replace(/export default function \w+\(/, `export default function ${n}(`); x.name = n; seen.add(n); }
        const entries = [
          { name: `${base}/package.json`, data: JSON.stringify({ name: base, private: true, type: 'module', scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' }, dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' }, devDependencies: { vite: '^6.0.0', '@vitejs/plugin-react': '^4.3.4' } }, null, 2) },
          { name: `${base}/vite.config.js`, data: "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\n\nexport default defineConfig({ plugins: [react()] });\n" },
          { name: `${base}/index.html`, data: `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(a.name)}</title>\n<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="stylesheet" href="${escapeHtml(googleFontsLink(doc.tokens))}">\n</head>\n<body>\n<div id="root"></div>\n<script type="module" src="/src/main.jsx"></script>\n</body>\n</html>\n` },
          { name: `${base}/src/main.jsx`, data: "import { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\nimport './tokens.css';\n\ncreateRoot(document.getElementById('root')).render(<App />);\n" },
          { name: `${base}/src/App.jsx`, data: `import { useState } from 'react';\n${screens.map((x) => `import ${x.name} from './screens/${x.name}.jsx';`).join('\n')}\n\n// Screen navigation as in the prototype. Replace with your router when you build the real app.\nconst SCREENS = {\n${screens.map((x) => `  '${x.slug}': ${x.name},`).join('\n')}\n};\n\nexport default function App() {\n  const [screen, setScreen] = useState('${screenSlug(doc, start)}');\n  const Screen = SCREENS[screen] ?? SCREENS['${screenSlug(doc, start)}'];\n  return <Screen onNavigate={setScreen} />;\n}\n` },
          { name: `${base}/src/tokens.css`, data: tokensCss(doc) },
          ...screens.map((x) => ({ name: `${base}/src/screens/${x.name}.jsx`, data: x.code })),
          ...Object.values(files).map((f) => ({ name: `${base}/public/${f.path}`, data: f.buffer })),
          { name: `${base}/tokens.json`, data: JSON.stringify(designTokens(doc), null, 2) },
          { name: `${base}/SPEC.md`, data: spec },
          { name: `${base}/README.md`, data: `# ${a.name}\n\nExported from Creative Studio App Design (version ${a.currentVersion}).\n\n\`\`\`bash\nnpm install\nnpm run dev\n\`\`\`\n\nScreens live in \`src/screens\`, design tokens in \`src/tokens.css\` and \`tokens.json\`. Layout is the designed layout (absolute positions with constraints); treat it as a starting point and rebuild screens with your own layout components as the app grows. See SPEC.md.\n` },
        ];
        return { name: `${base}-react.zip`, buffer: createZip(entries) };
      }
      throw badRequest('App design exports: zip, react, tokens or json.');
    },
  };
  return svc;
}

/** Design tokens in the W3C Design Tokens Community Group format. */
function designTokens(doc) {
  const t = doc.tokens;
  return {
    color: Object.fromEntries(COLOR_ROLES.map((r) => [r, { $type: 'color', $value: t.colors[r] }])),
    font: { heading: { $type: 'fontFamily', $value: t.headingFont }, body: { $type: 'fontFamily', $value: t.bodyFont } },
    size: { base: { $type: 'dimension', $value: `${t.baseSize}px` }, radius: { $type: 'dimension', $value: `${t.radius}px` }, spacing: { $type: 'dimension', $value: `${t.spacing}px` } },
  };
}

/** Human-readable specification: screens, components, flows, journeys and the accessibility report. */
function appSpec(name, doc) {
  const f = baseFrame(doc);
  const audit = auditApp(doc);
  const { edges } = flowGraph(doc);
  const nameOf = (id) => doc.screens.find((s) => s.id === id)?.name ?? 'missing screen';
  return `# ${name}: design specification

Platform: ${PLATFORMS[doc.platform].label}, designed at ${f.w}×${f.h}px. Fidelity: ${doc.fidelity === 'wireframe' ? 'wireframe' : 'high fidelity'}.
Start screen: ${nameOf(doc.startScreenId)}.

## Design tokens
| Token | Value |
|---|---|
${COLOR_ROLES.map((r) => `| color.${r} | ${doc.tokens.colors[r]} |`).join('\n')}
| font.heading | ${doc.tokens.headingFont} |
| font.body | ${doc.tokens.bodyFont} |
| radius | ${doc.tokens.radius}px |
| spacing | ${doc.tokens.spacing}px grid |

## Screens
${doc.screens.map((s) => `### ${s.name} (\`${screenSlug(doc, s)}.html\`)\n${s.elements.filter((e) => !e.hidden).map((e) => `- ${e.name} (${COMPONENTS[e.type].name}, ${e.w}×${e.h} at ${e.x},${e.y}, ${e.constraint.h}/${e.constraint.v}${e.fixed ? ', fixed' : ''})${e.link ? ` → ${e.link.action === 'navigate' ? nameOf(e.link.target) : e.link.action}` : ''}`).join('\n') || '- Empty'}`).join('\n\n')}

## Reusable components
${doc.components.length ? doc.components.map((c) => `- ${c.name} (${c.w}×${c.h}, ${c.elements.length} elements, used ${doc.screens.reduce((n, s) => n + s.elements.filter((e) => e.type === 'instance' && e.props.componentId === c.id).length, 0)} times)`).join('\n') : 'None yet.'}

## User flow
${edges.length ? edges.map((e) => `- ${nameOf(e.from)} → ${nameOf(e.to)} (via ${e.via})`).join('\n') : 'No interactions yet.'}

## Journeys
${doc.journeys.length ? doc.journeys.map((j) => `### ${j.name}\n${checkJourney(doc, j).map((st) => `- ${nameOf(st.from)} → ${nameOf(st.to)}: ${st.ok ? `tap ${st.via}` : '**no interaction connects these screens**'}`).join('\n') || '- One step only'}`).join('\n\n') : 'None defined.'}

## Accessibility report
${audit.map((s) => `### ${s.screen}\n${s.issues.length ? s.issues.map((i) => `- ${i.severity === 'error' ? 'Error' : 'Warning'} (${i.rule}) ${i.element}: ${i.message}`).join('\n') : '- No issues found by the automated checks.'}`).join('\n\n')}

Automated checks cover text contrast, target size, labels, alt text, text size, broken links and frame overflow. They do not replace testing with assistive technology.
`;
}
