/**
 * Website Design document model, component library and renderer, shared by the server
 * (validation, generation parsing, source export) and the browser editor (live preview).
 *
 * A site:
 *   { theme: { brandId, mode, colors: { primary, secondary, accent, neutral }, headingFont, bodyFont, radius, width },
 *     customCss, pages: [{ id, name, path, title, description, sections: [section] }] }
 * A section:
 *   { id, type, variant, hidden, style: { background, padding }, data: { ...fields from SECTION_TYPES[type] } }
 */

export const DEFAULT_THEME = {
  brandId: null, mode: 'light',
  colors: { primary: '#111827', secondary: '#4b5563', accent: '#ff6a13', neutral: '#f6f4ef' },
  headingFont: 'Space Grotesk', bodyFont: 'Inter', radius: 12, width: 1160,
};

export const BACKGROUNDS = ['default', 'alt', 'primary', 'accent', 'dark'];
export const PADDINGS = ['sm', 'md', 'lg'];
export const DEVICE_WIDTHS = { desktop: 1280, tablet: 768, mobile: 375 };

/**
 * Component library. Field kinds: text, textarea, url, image, select, toggle, list (with `of`).
 * The editor builds its forms from this, the server sanitises against it and the AI prompt
 * describes it, so all three always agree.
 */
export const SECTION_TYPES = {
  nav: { name: 'Navigation', variants: ['simple', 'centered'], fields: {
    brand: { kind: 'text', label: 'Site name' }, logo: { kind: 'image', label: 'Logo' },
    links: { kind: 'list', label: 'Links', max: 8, of: { label: { kind: 'text', label: 'Label' }, href: { kind: 'url', label: 'Link' } } },
    cta: { kind: 'text', label: 'Button' }, ctaHref: { kind: 'url', label: 'Button link' },
  } },
  hero: { name: 'Hero', variants: ['centered', 'split', 'image-background'], fields: {
    eyebrow: { kind: 'text', label: 'Eyebrow' }, heading: { kind: 'text', label: 'Heading' }, subheading: { kind: 'textarea', label: 'Subheading' },
    primaryCta: { kind: 'text', label: 'Primary button' }, primaryHref: { kind: 'url', label: 'Primary link' },
    secondaryCta: { kind: 'text', label: 'Secondary button' }, secondaryHref: { kind: 'url', label: 'Secondary link' },
    image: { kind: 'image', label: 'Image' },
  } },
  features: { name: 'Features', variants: ['grid', 'list'], fields: {
    heading: { kind: 'text', label: 'Heading' }, intro: { kind: 'textarea', label: 'Intro' },
    columns: { kind: 'select', label: 'Columns', options: ['2', '3', '4'] },
    items: { kind: 'list', label: 'Features', max: 12, of: { title: { kind: 'text', label: 'Title' }, text: { kind: 'textarea', label: 'Text' }, image: { kind: 'image', label: 'Image' } } },
  } },
  stats: { name: 'Stats', variants: ['row'], fields: {
    heading: { kind: 'text', label: 'Heading' },
    items: { kind: 'list', label: 'Stats', max: 6, of: { value: { kind: 'text', label: 'Value' }, label: { kind: 'text', label: 'Label' } } },
  } },
  gallery: { name: 'Gallery', variants: ['grid', 'masonry'], fields: {
    heading: { kind: 'text', label: 'Heading' },
    items: { kind: 'list', label: 'Images', max: 24, of: { image: { kind: 'image', label: 'Image' }, caption: { kind: 'text', label: 'Caption' } } },
  } },
  text: { name: 'Text', variants: ['narrow', 'wide'], fields: {
    heading: { kind: 'text', label: 'Heading' }, body: { kind: 'textarea', label: 'Body (blank line between paragraphs)' },
  } },
  testimonials: { name: 'Testimonials', variants: ['cards', 'single'], fields: {
    heading: { kind: 'text', label: 'Heading' },
    items: { kind: 'list', label: 'Quotes', max: 9, of: { quote: { kind: 'textarea', label: 'Quote' }, name: { kind: 'text', label: 'Name' }, role: { kind: 'text', label: 'Role' }, image: { kind: 'image', label: 'Photo' } } },
  } },
  pricing: { name: 'Pricing', variants: ['cards'], fields: {
    heading: { kind: 'text', label: 'Heading' }, intro: { kind: 'textarea', label: 'Intro' },
    items: { kind: 'list', label: 'Plans', max: 4, of: { name: { kind: 'text', label: 'Plan' }, price: { kind: 'text', label: 'Price' }, period: { kind: 'text', label: 'Period' }, features: { kind: 'textarea', label: 'Features (one per line)' }, cta: { kind: 'text', label: 'Button' }, href: { kind: 'url', label: 'Link' }, highlighted: { kind: 'toggle', label: 'Highlight' } } },
  } },
  faq: { name: 'FAQ', variants: ['list'], fields: {
    heading: { kind: 'text', label: 'Heading' },
    items: { kind: 'list', label: 'Questions', max: 20, of: { question: { kind: 'text', label: 'Question' }, answer: { kind: 'textarea', label: 'Answer' } } },
  } },
  cta: { name: 'Call to action', variants: ['band', 'card'], fields: {
    heading: { kind: 'text', label: 'Heading' }, text: { kind: 'textarea', label: 'Text' }, button: { kind: 'text', label: 'Button' }, href: { kind: 'url', label: 'Link' },
  } },
  contact: { name: 'Contact', variants: ['form', 'details'], fields: {
    heading: { kind: 'text', label: 'Heading' }, text: { kind: 'textarea', label: 'Text' }, email: { kind: 'text', label: 'Email' },
    phone: { kind: 'text', label: 'Phone' }, address: { kind: 'textarea', label: 'Address' }, button: { kind: 'text', label: 'Button' },
  } },
  html: { name: 'Custom HTML', variants: ['raw'], fields: { code: { kind: 'code', label: 'HTML' } } },
  footer: { name: 'Footer', variants: ['simple', 'columns'], fields: {
    text: { kind: 'text', label: 'Text' },
    links: { kind: 'list', label: 'Links', max: 12, of: { label: { kind: 'text', label: 'Label' }, href: { kind: 'url', label: 'Link' } } },
  } },
};

const HEX = /^#[0-9a-f]{6}$/i;
const FONT = /^[\w \-]{1,60}$/;
const ID = /^[\w-]{1,64}$/;
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const num = (v, d, min, max) => (Number.isFinite(+v) ? Math.min(max, Math.max(min, +v)) : d);
let seq = 0;
export const uid = (p = 's') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const slugify = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** Links may be relative, anchors, http(s), mailto or tel. Anything else becomes "#". */
export function safeHref(v) {
  const s = String(v ?? '').trim().slice(0, 500);
  if (!s) return '';
  if (/^(https?:\/\/|mailto:|tel:|#|\/(?!\/)|\.{0,2}\/?[\w\-.]+(\.html)?([#?].*)?$)/i.test(s) && !/^\s*javascript:/i.test(s) && !/^data:/i.test(s)) return s;
  return '#';
}

function sanitizeField(spec, v) {
  switch (spec.kind) {
    case 'text': return typeof v === 'string' ? v.slice(0, 300) : '';
    case 'textarea': return typeof v === 'string' ? v.slice(0, 4000) : '';
    case 'code': return typeof v === 'string' ? v.slice(0, 50_000) : '';
    case 'url': return safeHref(v);
    case 'image': return typeof v === 'string' && ID.test(v) ? v : null;
    case 'select': return spec.options.includes(String(v)) ? String(v) : spec.options[Math.min(1, spec.options.length - 1)];
    case 'toggle': return !!v;
    case 'list': return (Array.isArray(v) ? v.slice(0, spec.max ?? 20) : []).map((item) => ({ id: typeof item?.id === 'string' && ID.test(item.id) ? item.id : uid('i'), ...Object.fromEntries(Object.entries(spec.of).map(([k, s]) => [k, sanitizeField(s, item?.[k])])) }));
    default: return null;
  }
}

export function sanitizeSection(s) {
  const def = SECTION_TYPES[s?.type];
  if (!def) return null;
  return {
    id: typeof s.id === 'string' && ID.test(s.id) ? s.id : uid(),
    type: s.type, variant: oneOf(s.variant, def.variants, def.variants[0]), hidden: !!s.hidden, anchor: slugify(s.anchor),
    style: { background: oneOf(s.style?.background, BACKGROUNDS, 'default'), padding: oneOf(s.style?.padding, PADDINGS, 'md') },
    data: Object.fromEntries(Object.entries(def.fields).map(([k, spec]) => [k, sanitizeField(spec, s.data?.[k])])),
  };
}

export function sanitizePage(p, i = 0) {
  const name = typeof p?.name === 'string' && p.name.trim() ? p.name.slice(0, 80) : (i ? `Page ${i + 1}` : 'Home');
  return {
    id: typeof p?.id === 'string' && ID.test(p.id) ? p.id : uid('p'),
    name, path: i === 0 ? 'index' : (slugify(p?.path) || slugify(name) || `page-${i + 1}`),
    title: typeof p?.title === 'string' ? p.title.slice(0, 120) : name,
    description: typeof p?.description === 'string' ? p.description.slice(0, 300) : '',
    sections: (Array.isArray(p?.sections) ? p.sections.slice(0, 60) : []).map(sanitizeSection).filter(Boolean),
  };
}

export function sanitizeSite(input) {
  const d = input && typeof input === 'object' ? input : {};
  const t = d.theme ?? {};
  const theme = {
    brandId: typeof t.brandId === 'string' && ID.test(t.brandId) ? t.brandId : null,
    mode: oneOf(t.mode, ['light', 'dark'], 'light'),
    colors: Object.fromEntries(Object.entries(DEFAULT_THEME.colors).map(([k, v]) => [k, HEX.test(t.colors?.[k] ?? '') ? t.colors[k].toLowerCase() : v])),
    headingFont: FONT.test(t.headingFont ?? '') ? t.headingFont : DEFAULT_THEME.headingFont,
    bodyFont: FONT.test(t.bodyFont ?? '') ? t.bodyFont : DEFAULT_THEME.bodyFont,
    radius: num(t.radius, DEFAULT_THEME.radius, 0, 40), width: num(t.width, DEFAULT_THEME.width, 720, 1600),
  };
  const pages = (Array.isArray(d.pages) ? d.pages.slice(0, 20) : []).map(sanitizePage);
  if (!pages.length) pages.push(sanitizePage({ name: 'Home' }));
  const paths = new Set();
  for (const p of pages) { let base = p.path, n = 2; while (paths.has(p.path)) p.path = `${base}-${n++}`; paths.add(p.path); }
  return { theme, customCss: typeof d.customCss === 'string' ? d.customCss.slice(0, 50_000) : '', pages };
}

/** Every image asset id a site references. */
export function siteImageIds(site) {
  const ids = new Set();
  const walk = (spec, v) => {
    if (spec.kind === 'image' && v) ids.add(v);
    if (spec.kind === 'list') for (const item of v ?? []) for (const [k, s] of Object.entries(spec.of)) walk(s, item[k]);
  };
  for (const p of site.pages) for (const s of p.sections) for (const [k, spec] of Object.entries(SECTION_TYPES[s.type].fields)) walk(spec, s.data[k]);
  return [...ids];
}

export function applyBrandToSite(site, brand) {
  if (!brand) return { ...site, theme: { ...site.theme, brandId: null } };
  const c = brand.colors ?? {};
  const t = brand.typography ?? {};
  return {
    ...site,
    theme: {
      ...site.theme, brandId: brand.id,
      colors: Object.fromEntries(Object.entries(site.theme.colors).map(([k, v]) => [k, HEX.test(c[k] ?? '') ? c[k].toLowerCase() : v])),
      headingFont: t.headingGoogle && FONT.test(t.headingGoogle) ? t.headingGoogle : site.theme.headingFont,
      bodyFont: t.bodyGoogle && FONT.test(t.bodyGoogle) ? t.bodyGoogle : site.theme.bodyFont,
    },
  };
}

// ---------------------------------------------------------------- rendering

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/**
 * Output dialect. "html" writes HTML5; "jsx" writes React JSX from the same templates, so the
 * React export is the same markup as the static site.
 */
function dialect(mode) {
  const jsx = mode === 'jsx';
  return {
    jsx,
    cls: jsx ? 'className' : 'class',
    for: jsx ? 'htmlFor' : 'for',
    // Text content; in JSX braces must be escaped too.
    t: (s) => (jsx ? esc(s).replace(/[{}]/g, (b) => `{'${b}'}`) : esc(s)),
    a: (s) => esc(s), // attribute values
    void: (tag, attrs) => (jsx ? `<${tag}${attrs} />` : `<${tag}${attrs}>`),
  };
}

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Readable text colour for a background. */
export const inkOn = (hex) => (luminance(hex) > 0.4 ? '#111111' : '#ffffff');

export function themeCss(theme) {
  const c = theme.colors;
  const dark = theme.mode === 'dark';
  const bg = dark ? '#0d0f13' : '#ffffff';
  const text = dark ? '#eceef2' : '#16181d';
  const muted = dark ? '#a3a9b4' : '#5b616e';
  const alt = dark ? '#15181e' : c.neutral;
  return `:root{--primary:${c.primary};--secondary:${c.secondary};--accent:${c.accent};--neutral:${c.neutral};--on-primary:${inkOn(c.primary)};--on-accent:${inkOn(c.accent)};--bg:${bg};--bg-alt:${alt};--text:${text};--muted:${muted};--line:${dark ? '#262a33' : 'rgba(0,0,0,.1)'};--radius:${theme.radius}px;--width:${theme.width}px;--heading:'${theme.headingFont}',system-ui,sans-serif;--body:'${theme.bodyFont}',system-ui,sans-serif}
*,*::before,*::after{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font-family:var(--body);color:var(--text);background:var(--bg);line-height:1.6;-webkit-font-smoothing:antialiased}
img{max-width:100%;display:block}a{color:inherit}h1,h2,h3{font-family:var(--heading);line-height:1.1;margin:0 0 .5em;letter-spacing:-.01em}h1{font-size:clamp(2.2rem,5vw,4rem)}h2{font-size:clamp(1.7rem,3.2vw,2.6rem)}h3{font-size:1.2rem}p{margin:0 0 1em}
.wrap{max-width:var(--width);margin:0 auto;padding:0 24px}.section{padding:72px 0}.pad-sm{padding:36px 0}.pad-lg{padding:112px 0}
.bg-alt{background:var(--bg-alt)}.bg-primary{background:var(--primary);color:var(--on-primary)}.bg-accent{background:var(--accent);color:var(--on-accent)}.bg-dark{background:#0b0c0f;color:#f1f2f4}
.bg-primary .muted,.bg-accent .muted,.bg-dark .muted{color:inherit;opacity:.8}.muted{color:var(--muted)}.center{text-align:center}.narrow{max-width:720px;margin-left:auto;margin-right:auto}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 22px;border-radius:var(--radius);font-weight:600;text-decoration:none;border:2px solid transparent;transition:transform .15s,opacity .15s}.btn:hover{transform:translateY(-1px);opacity:.92}
.btn-primary{background:var(--accent);color:var(--on-accent)}.btn-ghost{border-color:currentColor}.actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:28px}.center .actions{justify-content:center}
.eyebrow{display:inline-block;font-size:.8rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);margin-bottom:14px}
.nav{padding:18px 0;border-bottom:1px solid var(--line)}.nav .wrap{display:flex;align-items:center;gap:24px;flex-wrap:wrap}.nav-brand{font-family:var(--heading);font-weight:700;font-size:1.25rem;text-decoration:none;display:flex;align-items:center;gap:10px}.nav-brand img{height:36px;width:auto}
.nav-links{display:flex;gap:22px;flex-wrap:wrap;margin-left:auto;list-style:none;padding:0;margin-top:0;margin-bottom:0}.nav-links a{text-decoration:none;opacity:.85}.nav-links a:hover{opacity:1}.nav-centered .wrap{flex-direction:column}.nav-centered .nav-links{margin-left:0}
.hero h1{max-width:16ch}.hero.center h1{margin-left:auto;margin-right:auto}.hero .lead{font-size:1.2rem;max-width:56ch}.hero.center .lead{margin-left:auto;margin-right:auto}
.split{display:grid;grid-template-columns:1.1fr 1fr;gap:56px;align-items:center}.split img,.media{border-radius:var(--radius);width:100%;aspect-ratio:4/3;object-fit:cover;background:var(--bg-alt)}
.hero-bg{position:relative;color:#fff;background-size:cover;background-position:center;min-height:70vh;display:flex;align-items:center}.hero-bg::before{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgba(0,0,0,.72),rgba(0,0,0,.25))}.hero-bg .wrap{position:relative;width:100%}
.grid{display:grid;gap:28px}.cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}.cols-3{grid-template-columns:repeat(3,minmax(0,1fr))}.cols-4{grid-template-columns:repeat(4,minmax(0,1fr))}
.card{background:var(--bg);color:var(--text);border:1px solid var(--line);border-radius:var(--radius);padding:28px}.bg-alt .card{background:var(--bg)}.card img{border-radius:calc(var(--radius) - 4px);margin-bottom:16px;aspect-ratio:16/10;object-fit:cover;width:100%}
.feature-list .item{display:grid;grid-template-columns:48px 1fr;gap:16px;padding:20px 0;border-bottom:1px solid var(--line)}.dot{width:40px;height:40px;border-radius:50%;background:var(--accent);opacity:.9}
.intro{max-width:60ch;margin-bottom:40px}.center .intro{margin-left:auto;margin-right:auto}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:28px;text-align:center}.stat-value{font-family:var(--heading);font-size:clamp(2rem,4vw,3rem);font-weight:700;line-height:1}.stat-label{margin-top:8px}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px}.gallery figure{margin:0}.gallery img{border-radius:var(--radius);aspect-ratio:1;object-fit:cover;width:100%}.masonry{columns:3 240px;column-gap:16px}.masonry figure{margin:0 0 16px;break-inside:avoid}.masonry img{border-radius:var(--radius);width:100%}figcaption{font-size:.9rem;margin-top:8px}
blockquote{margin:0}.quote{font-size:1.1rem}.single .quote{font-size:clamp(1.3rem,2.4vw,1.8rem);font-family:var(--heading);line-height:1.35}.person{display:flex;align-items:center;gap:12px;margin-top:18px}.person img{width:44px;height:44px;border-radius:50%;object-fit:cover;margin:0;aspect-ratio:1}
.plan{display:flex;flex-direction:column}.plan.featured{border:2px solid var(--accent);box-shadow:0 18px 40px rgba(0,0,0,.12)}.price{font-family:var(--heading);font-size:2.4rem;font-weight:700}.plan ul{list-style:none;padding:0;margin:16px 0 24px;flex:1}.plan li{padding:6px 0;border-bottom:1px solid var(--line)}.plan .btn{margin-top:auto}
details{border-bottom:1px solid var(--line);padding:18px 0}summary{cursor:pointer;font-weight:600;font-size:1.05rem}details p{margin:12px 0 0}
.cta-card{border-radius:calc(var(--radius) * 1.5);padding:56px;background:var(--primary);color:var(--on-primary)}
form.contact{display:grid;gap:14px}label{display:grid;gap:6px;font-weight:600;font-size:.95rem}input,textarea{font:inherit;padding:12px 14px;border-radius:calc(var(--radius) / 1.5);border:1px solid var(--line);background:var(--bg);color:var(--text)}textarea{min-height:140px}
.footer{padding:40px 0;border-top:1px solid var(--line);font-size:.95rem}.footer .wrap{display:flex;gap:24px;flex-wrap:wrap;align-items:center;justify-content:space-between}.footer ul{list-style:none;display:flex;gap:18px;flex-wrap:wrap;padding:0;margin:0}.footer a{text-decoration:none;opacity:.8}
@media (max-width:900px){.cols-3,.cols-4{grid-template-columns:repeat(2,minmax(0,1fr))}.split{grid-template-columns:1fr;gap:32px}.section{padding:56px 0}.pad-lg{padding:80px 0}}
@media (max-width:600px){.cols-2,.cols-3,.cols-4{grid-template-columns:1fr}.nav .wrap{gap:12px}.nav-links{margin-left:0;gap:14px;width:100%}.cta-card{padding:32px}.hero-bg{min-height:60vh}}`;
}

/**
 * Renders the sections of one page. ctx: { mode: 'html'|'jsx', imageUrl(assetId) => url|null, editor }
 * editor adds data-section attributes so the preview can be clicked.
 */
export function renderSections(site, page, ctx = {}) {
  const D = dialect(ctx.mode);
  const { cls, t, a } = D;
  const img = (id, alt, extra = '') => {
    const u = id ? ctx.imageUrl?.(id) : null;
    return u ? D.void('img', ` src="${a(u)}" alt="${a(alt ?? '')}" loading="lazy"${extra}`) : '';
  };
  const link = (href) => a(pageHref(site, href));
  const paras = (s) => String(s ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${t(p).replace(/\n/g, D.jsx ? '<br />' : '<br>')}</p>`).join('');
  const btn = (label, href, kind = 'primary') => (label ? `<a ${cls}="btn btn-${kind}" href="${link(href || '#')}">${t(label)}</a>` : '');
  const head = (h, intro) => (h ? `<h2>${t(h)}</h2>` : '') + (intro ? `<p ${cls}="intro muted">${t(intro)}</p>` : '');

  const out = [];
  const usedAnchors = new Set();
  for (const s of page.sections) {
    if (s.hidden) continue;
    // Anchor for in-page links: the section's own anchor, else its type for the first of each type.
    let anchor = s.anchor || (['nav', 'footer', 'html'].includes(s.type) ? '' : s.type);
    if (usedAnchors.has(anchor)) anchor = s.anchor ? `${s.anchor}-${s.id.slice(-4)}` : '';
    if (anchor) usedAnchors.add(anchor);
    const idAttr = anchor ? ` id="${a(anchor)}"` : '';
    const d = s.data;
    const bg = s.style.background === 'default' ? '' : ` bg-${s.style.background}`;
    const pad = s.style.padding === 'md' ? '' : ` pad-${s.style.padding}`;
    const dataAttr = ctx.editor ? ` data-section="${a(s.id)}"` : '';
    const sec = (inner, extraCls = '', tag = 'section') => `<${tag}${idAttr} ${cls}="section ${s.type}${bg}${pad}${extraCls}"${dataAttr}><div ${cls}="wrap">${inner}</div></${tag}>`;
    switch (s.type) {
      case 'nav': {
        const links = d.links.map((l) => `<li><a href="${link(l.href)}">${t(l.label)}</a></li>`).join('');
        out.push(`<header ${cls}="nav nav-${s.variant}${bg}"${dataAttr}><div ${cls}="wrap"><a ${cls}="nav-brand" href="${link('index')}">${img(d.logo, d.brand)}${d.brand ? `<span>${t(d.brand)}</span>` : ''}</a><nav aria-label="Main"><ul ${cls}="nav-links">${links}</ul></nav>${btn(d.cta, d.ctaHref)}</div></header>`);
        break;
      }
      case 'hero': {
        const text = `${d.eyebrow ? `<span ${cls}="eyebrow">${t(d.eyebrow)}</span>` : ''}<h1>${t(d.heading)}</h1>${d.subheading ? `<p ${cls}="lead muted">${t(d.subheading)}</p>` : ''}<div ${cls}="actions">${btn(d.primaryCta, d.primaryHref)}${btn(d.secondaryCta, d.secondaryHref, 'ghost')}</div>`;
        if (s.variant === 'split') out.push(sec(`<div ${cls}="split"><div>${text}</div><div>${img(d.image, d.heading) || `<div ${cls}="media"></div>`}</div></div>`));
        else if (s.variant === 'image-background') {
          const u = d.image ? ctx.imageUrl?.(d.image) : null;
          const style = u ? (D.jsx ? ` style={{ backgroundImage: ${JSON.stringify(`url(${u})`)} }}` : ` style="background-image:url('${a(u)}')"`) : '';
          out.push(`<section${idAttr} ${cls}="section hero hero-bg${pad}"${style}${dataAttr}><div ${cls}="wrap">${text}</div></section>`);
        } else out.push(sec(text, ' center'));
        break;
      }
      case 'features': {
        const items = d.items.map((i) => (s.variant === 'list'
          ? `<div ${cls}="item"><span ${cls}="dot" aria-hidden="true"></span><div><h3>${t(i.title)}</h3><p ${cls}="muted">${t(i.text)}</p></div></div>`
          : `<div ${cls}="card">${img(i.image, i.title)}<h3>${t(i.title)}</h3><p ${cls}="muted">${t(i.text)}</p></div>`)).join('');
        out.push(sec(head(d.heading, d.intro) + (s.variant === 'list' ? `<div ${cls}="feature-list">${items}</div>` : `<div ${cls}="grid cols-${d.columns}">${items}</div>`)));
        break;
      }
      case 'stats':
        out.push(sec((d.heading ? `<h2 ${cls}="center">${t(d.heading)}</h2>` : '') + `<div ${cls}="stats">${d.items.map((i) => `<div><div ${cls}="stat-value">${t(i.value)}</div><div ${cls}="stat-label muted">${t(i.label)}</div></div>`).join('')}</div>`));
        break;
      case 'gallery':
        out.push(sec(head(d.heading) + `<div ${cls}="${s.variant === 'masonry' ? 'masonry' : 'gallery'}">${d.items.map((i) => `<figure>${img(i.image, i.caption) || `<div ${cls}="media"></div>`}${i.caption ? `<figcaption ${cls}="muted">${t(i.caption)}</figcaption>` : ''}</figure>`).join('')}</div>`));
        break;
      case 'text':
        out.push(sec(`<div ${cls}="${s.variant === 'narrow' ? 'narrow' : ''}">${d.heading ? `<h2>${t(d.heading)}</h2>` : ''}${paras(d.body)}</div>`));
        break;
      case 'testimonials': {
        const q = (i) => `<blockquote ${cls}="card"><p ${cls}="quote">${t(i.quote)}</p><footer ${cls}="person">${img(i.image, i.name)}<div><strong>${t(i.name)}</strong>${i.role ? `<div ${cls}="muted">${t(i.role)}</div>` : ''}</div></footer></blockquote>`;
        out.push(s.variant === 'single' && d.items[0]
          ? sec(`<div ${cls}="narrow center single">${head(d.heading)}${q(d.items[0])}</div>`)
          : sec(head(d.heading) + `<div ${cls}="grid cols-3">${d.items.map(q).join('')}</div>`));
        break;
      }
      case 'pricing':
        out.push(sec(`<div ${cls}="center">${head(d.heading, d.intro)}</div><div ${cls}="grid cols-${Math.min(Math.max(d.items.length, 1), 4)}">${d.items.map((p) => `<div ${cls}="card plan${p.highlighted ? ' featured' : ''}"><h3>${t(p.name)}</h3><div><span ${cls}="price">${t(p.price)}</span> <span ${cls}="muted">${t(p.period)}</span></div><ul>${String(p.features ?? '').split('\n').map((f) => f.trim()).filter(Boolean).map((f) => `<li>${t(f)}</li>`).join('')}</ul>${btn(p.cta, p.href, p.highlighted ? 'primary' : 'ghost')}</div>`).join('')}</div>`));
        break;
      case 'faq':
        out.push(sec(`<div ${cls}="narrow">${head(d.heading)}${d.items.map((i) => `<details><summary>${t(i.question)}</summary><p ${cls}="muted">${t(i.answer)}</p></details>`).join('')}</div>`));
        break;
      case 'cta': {
        const inner = `<h2>${t(d.heading)}</h2>${d.text ? `<p ${cls}="muted">${t(d.text)}</p>` : ''}<div ${cls}="actions">${btn(d.button, d.href)}</div>`;
        out.push(s.variant === 'card' ? sec(`<div ${cls}="cta-card center">${inner}</div>`) : sec(`<div ${cls}="center narrow">${inner}</div>`));
        break;
      }
      case 'contact': {
        const details = `${d.email ? `<p><strong>Email</strong><br${D.jsx ? ' /' : ''}><a href="mailto:${a(d.email)}">${t(d.email)}</a></p>` : ''}${d.phone ? `<p><strong>Phone</strong><br${D.jsx ? ' /' : ''}><a href="tel:${a(d.phone.replace(/[^\d+]/g, ''))}">${t(d.phone)}</a></p>` : ''}${d.address ? `<p><strong>Address</strong><br${D.jsx ? ' /' : ''}>${t(d.address).replace(/\n/g, D.jsx ? '<br />' : '<br>')}</p>` : ''}`;
        // The form posts by email so the exported site works without a server; swap the action for your form backend.
        const form = `<form ${cls}="contact" action="mailto:${a(d.email)}" method="post" encType="text/plain"><label ${D.for}="cf-name">Name${D.void('input', ` id="cf-name" name="name" required autoComplete="name"`)}</label><label ${D.for}="cf-email">Email${D.void('input', ` id="cf-email" name="email" type="email" required autoComplete="email"`)}</label><label ${D.for}="cf-message">Message<textarea id="cf-message" name="message" required></textarea></label><button ${cls}="btn btn-primary" type="submit">${t(d.button || 'Send message')}</button></form>`;
        out.push(sec(`<div ${cls}="split"><div><h2>${t(d.heading)}</h2>${d.text ? `<p ${cls}="muted">${t(d.text)}</p>` : ''}${details}</div><div>${s.variant === 'form' ? form : ''}</div></div>`));
        break;
      }
      case 'html':
        out.push(D.jsx
          ? `<div ${cls}="custom-html"${dataAttr} dangerouslySetInnerHTML={{ __html: ${JSON.stringify(d.code)} }} />`
          : `<div ${cls}="custom-html"${dataAttr}>${d.code}</div>`);
        break;
      case 'footer':
        out.push(`<footer ${cls}="footer${bg}"${dataAttr}><div ${cls}="wrap"><span ${cls}="muted">${t(d.text)}</span>${d.links.length ? `<ul>${d.links.map((l) => `<li><a href="${link(l.href)}">${t(l.label)}</a></li>`).join('')}</ul>` : ''}</div></footer>`);
        break;
      default:
    }
  }
  return out.join('\n');
}

/** Resolves a link that names a page ("about" or "about.html") to that page's file. */
export function pageHref(site, href) {
  const h = safeHref(href);
  const bare = h.replace(/\.html$/, '').replace(/^\.?\//, '');
  const p = site.pages.find((x) => x.path === bare);
  return p ? `${p.path}.html` : h || '#';
}

export function googleFontsLink(theme) {
  const fams = [...new Set([theme.headingFont, theme.bodyFont])].filter((f) => FONT.test(f));
  return `https://fonts.googleapis.com/css2?${fams.map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@400;600;700`).join('&')}&display=swap`;
}

/** Complete HTML document for a page. opts: { imageUrl, editor, inlineCss (default true), cssHref, extraCss } */
export function renderPageHtml(site, page, opts = {}) {
  const css = themeCss(site.theme) + (site.customCss ? `\n/* Custom CSS */\n${site.customCss.replace(/<\/style/gi, '<\\/style')}` : '') + (opts.extraCss ?? '');
  const style = opts.cssHref ? `<link rel="stylesheet" href="${esc(opts.cssHref)}">` : `<style>${css}</style>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title || page.name)}</title>
${page.description ? `<meta name="description" content="${esc(page.description)}">\n` : ''}<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="${esc(googleFontsLink(site.theme))}">
${style}
</head>
<body>
${renderSections(site, page, opts)}
</body>
</html>
`;
}

/** React component source for a page (same markup as the HTML export). */
export function renderPageJsx(site, page, opts = {}) {
  const name = (page.path === 'index' ? 'Home' : page.name).replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : '')).replace(/^[^A-Za-z]+/, '') || 'Page';
  const comp = name.charAt(0).toUpperCase() + name.slice(1);
  const body = renderSections(site, page, { ...opts, mode: 'jsx' }).replace(/href="([\w-]+)\.html"/g, 'href="/$1"').replace('href="/index"', 'href="/"');
  return { name: comp, code: `// Generated by Creative Studio from "${page.name}". Styles: import './site.css' once in your app.\nexport default function ${comp}() {\n  return (\n    <>\n${body.split('\n').map((l) => `      ${l}`).join('\n')}\n    </>\n  );\n}\n` };
}

// ---------------------------------------------------------------- starting points and AI

const S = (type, variant, data, style = {}, anchor = '') => sanitizeSection({ type, variant, data, style, anchor });

/** Editable starting templates. The copy is placeholder text meant to be replaced. */
export function siteTemplates() {
  return [
    { id: 'landing', name: 'Landing page', description: 'Hero, features, social proof, pricing and a call to action.', pages: [{ name: 'Home', sections: [
      S('nav', 'simple', { brand: 'Your brand', links: [{ label: 'Features', href: '#features' }, { label: 'Pricing', href: '#pricing' }, { label: 'FAQ', href: '#faq' }], cta: 'Get started', ctaHref: '#pricing' }),
      S('hero', 'split', { eyebrow: 'New', heading: 'Say what you do in one clear line', subheading: 'One or two sentences on who it is for and what changes for them.', primaryCta: 'Get started', primaryHref: '#pricing', secondaryCta: 'See features', secondaryHref: '#features' }),
      S('stats', 'row', { items: [{ value: '10k+', label: 'Customers' }, { value: '4.9/5', label: 'Average rating' }, { value: '24/7', label: 'Support' }] }, { background: 'alt', padding: 'sm' }),
      S('features', 'grid', { heading: 'Why people choose it', intro: 'Three reasons, each with a concrete benefit.', columns: '3', items: [{ title: 'Fast to start', text: 'Explain the first benefit.' }, { title: 'Easy to use', text: 'Explain the second benefit.' }, { title: 'Built to last', text: 'Explain the third benefit.' }] }),
      S('testimonials', 'cards', { heading: 'What customers say', items: [{ quote: 'A short, specific quote from a real customer.', name: 'Customer name', role: 'Role, Company' }, { quote: 'Another short quote.', name: 'Customer name', role: 'Role, Company' }, { quote: 'A third quote.', name: 'Customer name', role: 'Role, Company' }] }, { background: 'alt' }),
      S('pricing', 'cards', { heading: 'Simple pricing', intro: 'Pick the plan that fits.', items: [{ name: 'Starter', price: '$0', period: '/month', features: 'Core features\nEmail support', cta: 'Start free', href: '#' }, { name: 'Pro', price: '$19', period: '/month', features: 'Everything in Starter\nPriority support\nAdvanced features', cta: 'Choose Pro', href: '#', highlighted: true }, { name: 'Team', price: '$49', period: '/month', features: 'Everything in Pro\nTeam management', cta: 'Contact us', href: '#' }] }),
      S('faq', 'list', { heading: 'Questions', items: [{ question: 'How does it work?', answer: 'Answer the most common question.' }, { question: 'Can I cancel any time?', answer: 'Answer clearly.' }] }),
      S('cta', 'card', { heading: 'Ready to start?', text: 'Repeat the main promise in one line.', button: 'Get started', href: '#pricing' }),
      S('footer', 'simple', { text: '© Your brand', links: [{ label: 'Privacy', href: '#' }, { label: 'Terms', href: '#' }] }),
    ] }] },
    { id: 'portfolio', name: 'Portfolio', description: 'Intro, selected work, about and contact pages.', pages: [
      { name: 'Home', sections: [
        S('nav', 'simple', { brand: 'Your name', links: [{ label: 'Work', href: 'index' }, { label: 'About', href: 'about' }, { label: 'Contact', href: 'contact' }] }),
        S('hero', 'centered', { eyebrow: 'Designer and illustrator', heading: 'I make bold work for brave brands', subheading: 'A sentence about your focus and who you work with.', primaryCta: 'Get in touch', primaryHref: 'contact' }, { padding: 'lg' }),
        S('gallery', 'grid', { heading: 'Selected work', items: [{ caption: 'Project one' }, { caption: 'Project two' }, { caption: 'Project three' }, { caption: 'Project four' }, { caption: 'Project five' }, { caption: 'Project six' }] }),
        S('footer', 'simple', { text: '© Your name', links: [{ label: 'Instagram', href: 'https://instagram.com' }] }),
      ] },
      { name: 'About', sections: [
        S('nav', 'simple', { brand: 'Your name', links: [{ label: 'Work', href: 'index' }, { label: 'About', href: 'about' }, { label: 'Contact', href: 'contact' }] }),
        S('text', 'narrow', { heading: 'About me', body: 'Write a short introduction.\n\nAdd a second paragraph about your process and clients.' }),
        S('footer', 'simple', { text: '© Your name' }),
      ] },
      { name: 'Contact', sections: [
        S('nav', 'simple', { brand: 'Your name', links: [{ label: 'Work', href: 'index' }, { label: 'About', href: 'about' }, { label: 'Contact', href: 'contact' }] }),
        S('contact', 'form', { heading: 'Let’s work together', text: 'Tell me about your project.', email: 'hello@example.com', button: 'Send' }),
        S('footer', 'simple', { text: '© Your name' }),
      ] },
    ] },
    { id: 'launch', name: 'Product launch', description: 'Full-bleed image hero, story, gallery and sign-up.', pages: [{ name: 'Home', sections: [
      S('nav', 'centered', { brand: 'Product name', links: [{ label: 'Story', href: '#story' }, { label: 'Gallery', href: '#gallery' }] }),
      S('hero', 'image-background', { eyebrow: 'Coming soon', heading: 'The launch headline goes here', subheading: 'What it is and when it lands.', primaryCta: 'Join the list', primaryHref: '#join' }),
      S('text', 'narrow', { heading: 'The story', body: 'Why it exists and what makes it different.' }, {}, 'story'),
      S('gallery', 'masonry', { heading: 'Look closer', items: [{ caption: '' }, { caption: '' }, { caption: '' }] }, { background: 'alt' }),
      S('cta', 'band', { heading: 'Be first to know', text: 'Join the list for launch news.', button: 'Join the list', href: 'mailto:hello@example.com' }, { background: 'primary' }, 'join'),
      S('footer', 'simple', { text: '© Product name' }),
    ] }] },
    { id: 'blank', name: 'Blank', description: 'Navigation and footer only.', pages: [{ name: 'Home', sections: [
      S('nav', 'simple', { brand: 'Site name', links: [] }), S('footer', 'simple', { text: '© Site name' }),
    ] }] },
  ];
}

/** Default data for a newly added section. */
export function newSection(type) {
  const t = siteTemplates();
  for (const tpl of t) for (const p of tpl.pages) { const s = p.sections.find((x) => x.type === type); if (s) return sanitizeSection({ ...s, id: undefined, data: JSON.parse(JSON.stringify(s.data)) }); }
  const defaults = { html: { code: '<div class="wrap section">\n  <h2>Custom block</h2>\n  <p>Write your own HTML here.</p>\n</div>' }, contact: { heading: 'Get in touch', email: 'hello@example.com', button: 'Send' } };
  return sanitizeSection({ type, data: defaults[type] ?? {} });
}

/** Instructions for a text model to write a page as JSON in this component library. */
export function pageGenerationPrompt({ brief, siteName, brand, existingPages = [] }) {
  const schema = Object.entries(SECTION_TYPES).filter(([k]) => k !== 'html').map(([type, def]) => {
    const fields = Object.entries(def.fields).filter(([, s]) => s.kind !== 'image').map(([k, s]) => (s.kind === 'list'
      ? `${k}: [{ ${Object.entries(s.of).filter(([, x]) => x.kind !== 'image').map(([ik, x]) => `${ik}: ${x.kind === 'toggle' ? 'boolean' : 'string'}`).join(', ')} }] (max ${s.max})`
      : `${k}: ${s.kind === 'select' ? s.options.map((o) => JSON.stringify(o)).join(' | ') : s.kind === 'toggle' ? 'boolean' : 'string'}`)).join('; ');
    return `- ${type} (variants: ${def.variants.join(', ')}): ${fields}`;
  }).join('\n');
  return `Write the content and structure for one web page as JSON.

Brief from the creator:
${brief}

Site name: ${siteName}
${brand ? `Brand: ${brand.name}. ${brand.visualStyle?.summary ?? ''} ${brand.guidelines ? `Guidelines: ${String(brand.guidelines).slice(0, 1500)}` : ''}` : ''}
${existingPages.length ? `Other pages on the site (you may link to them by path): ${existingPages.map((p) => `${p.name} (${p.path})`).join(', ')}` : ''}

Use only these section types and fields:
${schema}

Optional section "anchor": a short slug used as its HTML id for "#anchor" links (by default a section's type is its anchor).
Section style: { background: one of ${BACKGROUNDS.join(', ')}; padding: one of ${PADDINGS.join(', ')} }.
Links: use "#section-name", a page path, "mailto:", "tel:" or a full https URL.

Rules:
- Start with a nav section and end with a footer section. Use 5 to 9 sections in total.
- Write specific, concrete copy for the brief. No lorem ipsum. Do not invent statistics, prices, reviews or customer names; if the brief does not give them, leave those sections out.
- Do not reference real brands or people unless the brief names them.

Reply with only this JSON object and nothing else:
{"name": "page name", "title": "browser title", "description": "meta description", "sections": [{"type": "...", "variant": "...", "style": {"background": "...", "padding": "..."}, "data": { ... }}]}`;
}

/** Extracts and validates a generated page. Throws when the text is not usable. */
export function parseGeneratedPage(text) {
  const raw = String(text ?? '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The model did not return JSON.');
  let obj;
  try { obj = JSON.parse(raw.slice(start, end + 1)); } catch { throw new Error('The model returned malformed JSON.'); }
  const page = sanitizePage({ name: obj.name, title: obj.title, description: obj.description, sections: (obj.sections ?? []).filter((s) => s?.type !== 'html') });
  if (page.sections.length < 2) throw new Error('The generated page had too few usable sections.');
  return page;
}
