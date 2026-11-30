import { badRequest, notFound, now } from '../lib/util.js';
import { createZip } from '../lib/zip.js';
import {
  sanitizeSite, siteImageIds, renderPageHtml, renderPageJsx, themeCss, googleFontsLink,
  pageGenerationPrompt, parseGeneratedPage, SECTION_TYPES, slugify,
} from '../../../shared/website.js';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' };
const safeName = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'site';

/**
 * Website Design documents. A website is an asset of type "website" whose versions hold the
 * whole site (theme, pages, sections) as editable source. Generated pages and every save add
 * versions, so any earlier state can be compared and restored.
 */
export function websiteService(db, { assets, identities, generations }) {
  const require = (ownerId, id) => {
    const a = assets.get(ownerId, id);
    if (a.type !== 'website') throw notFound('Website');
    return a;
  };
  const checkRefs = (ownerId, site) => {
    for (const id of siteImageIds(site)) {
      const a = assets.get(ownerId, id);
      if (!a.current?.file?.mime?.startsWith('image/')) throw badRequest(`"${a.name}" is not an image.`);
    }
    if (site.theme.brandId) identities.brands.get(ownerId, site.theme.brandId);
  };
  const meta = (site) => ({ pages: site.pages.length, sections: site.pages.reduce((n, p) => n + p.sections.length, 0), brandId: site.theme.brandId });
  const siteOf = (a) => sanitizeSite(a.current?.source);

  const svc = {
    list(ownerId, { projectId } = {}) { return assets.list(ownerId, { projectId, type: 'website', limit: 200 }).items; },
    get: require,

    async create(ownerId, { projectId, name, site }) {
      const clean = sanitizeSite(site);
      checkRefs(ownerId, clean);
      const { asset } = await assets.create(ownerId, { projectId, type: 'website', name, workspace: 'website', source: clean, metadata: meta(clean), changes: 'Created website' });
      return asset;
    },

    async save(ownerId, id, { site, changes }) {
      require(ownerId, id);
      const clean = sanitizeSite(site);
      checkRefs(ownerId, clean);
      await assets.addVersion(ownerId, id, { source: clean, changes: changes || 'Edited website' });
      return assets.update(ownerId, id, { metadata: meta(clean) });
    },

    /** Standalone HTML for one page, with images served from the asset library (for preview in a tab). */
    renderPage(ownerId, id, path) {
      const a = require(ownerId, id);
      const site = siteOf(a);
      const page = site.pages.find((p) => p.path === path) ?? (path ? null : site.pages[0]);
      if (!page) throw notFound('Page');
      return renderPageHtml(site, page, { imageUrl: (aid) => `/api/assets/${aid}/file` });
    },

    /** Queues a text generation that writes one page; the result is saved as a new version. */
    generatePage(ownerId, id, { brief, pageId, providerId, modelId }) {
      const a = require(ownerId, id);
      const site = siteOf(a);
      const brand = site.theme.brandId ? identities.brands.get(ownerId, site.theme.brandId) : null;
      if (pageId && !site.pages.some((p) => p.id === pageId)) throw notFound('Page');
      return generations.create(ownerId, {
        projectId: a.projectId, workspace: 'website', task: 'text', providerId, modelId,
        subjectType: 'website', subjectId: a.id,
        compiledPrompt: pageGenerationPrompt({ brief, siteName: a.name, brand, existingPages: site.pages.filter((p) => p.id !== pageId) }),
        input: {
          purpose: 'website-page', websiteId: a.id, pageId: pageId ?? null, brief: brief.slice(0, 2000), maxTokens: 8000,
          system: 'You are a senior web designer and copywriter. You return only valid JSON that follows the given schema exactly.',
        },
      });
    },

    /** Generation handler: parses the page and saves it into the site as a new version. */
    async applyGeneratedPage(ownerId, g, result) {
      let page;
      try { page = parseGeneratedPage(result.text); } catch (e) {
        throw Object.assign(new Error(`${e.message} Nothing was changed. Try again or simplify the brief.`), { code: 'invalid_output', retryable: true });
      }
      const a = require(ownerId, g.input.websiteId);
      const site = siteOf(a);
      const idx = g.input.pageId ? site.pages.findIndex((p) => p.id === g.input.pageId) : -1;
      if (idx >= 0) site.pages[idx] = { ...site.pages[idx], title: page.title, description: page.description, sections: page.sections };
      // New pages get a file name from their name; sanitizeSite de-duplicates clashes.
      else site.pages.push({ ...page, path: site.pages.length ? (slugify(page.name) || 'page') : 'index' });
      const clean = sanitizeSite(site);
      await assets.addVersion(ownerId, a.id, { source: clean, changes: `Generated page "${idx >= 0 ? site.pages[idx].name : page.name}" (${g.provider} ${g.model})`, generationId: g.id });
      assets.update(ownerId, a.id, { metadata: meta(clean) });
      return [a.id];
    },

    /**
     * Source export.
     *   zip   static site: one HTML file per page, styles.css, images, site.json and DESIGN.md
     *   react Vite + React project with one component per page and the same CSS
     *   json  the editable site document
     */
    async exportFiles(ownerId, id, { format = 'zip' } = {}) {
      const a = require(ownerId, id);
      const site = siteOf(a);
      const base = safeName(a.name);
      if (format === 'json') {
        return { name: `${base}-site.json`, buffer: Buffer.from(JSON.stringify({ format: 'creative-studio.website', schemaVersion: 1, exportedAt: now(), name: a.name, version: a.currentVersion, site }, null, 2)) };
      }
      const files = {};
      for (const aid of siteImageIds(site)) {
        try {
          const { buffer, mime } = await assets.readCurrentBuffer(ownerId, aid);
          files[aid] = { path: `assets/${aid}.${EXT[mime] ?? 'bin'}`, buffer };
        } catch { /* image deleted since it was placed: omitted */ }
      }
      const css = themeCss(site.theme) + (site.customCss ? `\n/* Custom CSS */\n${site.customCss}` : '');
      const spec = designSpec(a.name, site);
      if (format === 'zip') {
        const entries = site.pages.map((p) => ({ name: `${base}/${p.path}.html`, data: renderPageHtml(site, p, { cssHref: 'styles.css', imageUrl: (aid) => files[aid]?.path ?? null }) }));
        entries.push({ name: `${base}/styles.css`, data: css });
        for (const f of Object.values(files)) entries.push({ name: `${base}/${f.path}`, data: f.buffer });
        entries.push({ name: `${base}/site.json`, data: JSON.stringify({ format: 'creative-studio.website', schemaVersion: 1, name: a.name, version: a.currentVersion, site }, null, 2) });
        entries.push({ name: `${base}/DESIGN.md`, data: spec });
        return { name: `${base}-site.zip`, buffer: createZip(entries) };
      }
      if (format === 'react') {
        const pages = site.pages.map((p) => ({ page: p, ...renderPageJsx(site, p, { imageUrl: (aid) => (files[aid] ? `/${files[aid].path}` : null) }) }));
        const seen = new Set();
        for (const p of pages) { let n = p.name, i = 2; while (seen.has(n)) n = `${p.name}${i++}`; p.name = n; p.code = p.code.replace(/export default function \w+\(/, `export default function ${n}(`); seen.add(n); }
        const routes = pages.map((p) => `  '${p.page.path === 'index' ? '/' : `/${p.page.path}`}': ${p.name},`).join('\n');
        const entries = [
          { name: `${base}/package.json`, data: JSON.stringify({ name: base, private: true, type: 'module', scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' }, dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' }, devDependencies: { vite: '^6.0.0', '@vitejs/plugin-react': '^4.3.4' } }, null, 2) },
          { name: `${base}/vite.config.js`, data: "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\n\nexport default defineConfig({ plugins: [react()] });\n" },
          { name: `${base}/index.html`, data: `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(site.pages[0].title || a.name)}</title>\n<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="stylesheet" href="${escapeHtml(googleFontsLink(site.theme))}">\n</head>\n<body>\n<div id="root"></div>\n<script type="module" src="/src/main.jsx"></script>\n</body>\n</html>\n` },
          { name: `${base}/src/main.jsx`, data: "import { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\nimport './site.css';\n\ncreateRoot(document.getElementById('root')).render(<App />);\n" },
          { name: `${base}/src/App.jsx`, data: `${pages.map((p) => `import ${p.name} from './pages/${p.name}.jsx';`).join('\n')}\n\n// Minimal path-based routing with no extra dependencies. Swap in your router of choice.\nconst ROUTES = {\n${routes}\n};\n\nexport default function App() {\n  const path = window.location.pathname.replace(/\\/$/, '') || '/';\n  const Page = ROUTES[path] ?? ROUTES['/'];\n  return <Page />;\n}\n` },
          { name: `${base}/src/site.css`, data: css },
          ...pages.map((p) => ({ name: `${base}/src/pages/${p.name}.jsx`, data: p.code })),
          ...Object.values(files).map((f) => ({ name: `${base}/public/${f.path}`, data: f.buffer })),
          { name: `${base}/DESIGN.md`, data: spec },
          { name: `${base}/README.md`, data: `# ${a.name}\n\nExported from Creative Studio (version ${a.currentVersion}).\n\n\`\`\`bash\nnpm install\nnpm run dev\n\`\`\`\n\nPages live in \`src/pages\`, shared styles in \`src/site.css\`, images in \`public/assets\`. See DESIGN.md for the design tokens.\n` },
        ];
        return { name: `${base}-react.zip`, buffer: createZip(entries) };
      }
      throw badRequest('Website exports: zip, react or json.');
    },
  };
  return svc;
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Human-readable design specification shipped with every source export. */
function designSpec(name, site) {
  const t = site.theme;
  return `# ${name}: design specification

## Colour tokens
| Token | Value | CSS variable |
|---|---|---|
${Object.entries(t.colors).map(([k, v]) => `| ${k} | ${v} | \`--${k}\` |`).join('\n')}

Theme mode: ${t.mode}.

## Typography
- Headings: ${t.headingFont} (\`--heading\`)
- Body: ${t.bodyFont} (\`--body\`)

## Layout
- Content width: ${t.width}px (\`--width\`), 24px side padding
- Corner radius: ${t.radius}px (\`--radius\`)
- Breakpoints: 900px (two columns, stacked splits), 600px (single column)

## Pages
${site.pages.map((p) => `### ${p.name} (\`${p.path}.html\`)\n${p.description ? `${p.description}\n` : ''}${p.sections.filter((s) => !s.hidden).map((s, i) => `${i + 1}. ${SECTION_TYPES[s.type].name} (${s.variant}${s.style.background !== 'default' ? `, ${s.style.background} background` : ''})`).join('\n')}`).join('\n\n')}
${site.customCss ? '\n## Custom CSS\nThe site includes custom CSS, appended after the generated styles.\n' : ''}`;
}
