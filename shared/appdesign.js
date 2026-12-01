/**
 * App Design document model, component library, renderer, flow graph and accessibility audit.
 * Shared by the server (validation, generation parsing, code export) and the browser editor
 * (canvas, prototype, flow view), so what the editor shows is what the export produces.
 *
 * A document:
 *   { platform, frame, fidelity, tokens, startScreenId, screens: [screen], components: [component], journeys: [journey], notes }
 * A screen:
 *   { id, name, height, background, elements: [element] }
 * An element (positioned in the screen's base frame, in px):
 *   { id, type, name, x, y, w, h, constraint: { h, v }, fixed, hidden, locked, props, a11y: { label }, link }
 * A link (prototype interaction on tap):
 *   { action: 'navigate' | 'back' | 'url', target: screenId, url, transition: 'push' | 'fade' | 'modal' | 'none' }
 * A reusable component:
 *   { id, name, w, h, elements: [element] }   rendered through elements of type "instance"
 */

export const PLATFORMS = {
  mobile: { label: 'Mobile app', minTarget: 44, frames: [{ id: 'phone-s', label: 'Small phone', w: 360, h: 760 }, { id: 'phone', label: 'Phone', w: 390, h: 844 }, { id: 'phone-l', label: 'Large phone', w: 430, h: 932 }], base: 'phone' },
  tablet: { label: 'Tablet app', minTarget: 44, frames: [{ id: 'tablet-s', label: 'Small tablet', w: 744, h: 1133 }, { id: 'tablet', label: 'Tablet', w: 820, h: 1180 }, { id: 'tablet-l', label: 'Large tablet', w: 1024, h: 1366 }], base: 'tablet' },
  desktop: { label: 'Desktop app', minTarget: 24, frames: [{ id: 'laptop', label: 'Laptop', w: 1280, h: 800 }, { id: 'desktop', label: 'Desktop', w: 1440, h: 900 }, { id: 'wide', label: 'Wide', w: 1920, h: 1080 }], base: 'desktop' },
  web: { label: 'Web app', minTarget: 24, frames: [{ id: 'web-s', label: 'Small window', w: 1024, h: 768 }, { id: 'web', label: 'Browser', w: 1280, h: 800 }, { id: 'web-l', label: 'Large window', w: 1536, h: 864 }], base: 'web' },
};
export const baseFrame = (doc) => PLATFORMS[doc.platform].frames.find((f) => f.id === PLATFORMS[doc.platform].base);

export const COLOR_ROLES = ['primary', 'onPrimary', 'background', 'surface', 'text', 'muted', 'border', 'accent', 'danger', 'success'];
export const DEFAULT_TOKENS = {
  brandId: null,
  colors: { primary: '#4f46e5', onPrimary: '#ffffff', background: '#ffffff', surface: '#f4f4f7', text: '#111827', muted: '#5b616e', border: '#e5e7eb', accent: '#f59e0b', danger: '#dc2626', success: '#16a34a' },
  headingFont: 'Inter', bodyFont: 'Inter', radius: 12, spacing: 8, baseSize: 16,
};
const WIREFRAME_COLORS = { primary: '#3f3f46', onPrimary: '#ffffff', background: '#ffffff', surface: '#f4f4f5', text: '#18181b', muted: '#71717a', border: '#d4d4d8', accent: '#52525b', danger: '#52525b', success: '#52525b' };

export const ICONS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14zM21 21l-5-5',
  user: 'M12 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  settings: 'M12 15a3 3 0 1 0 0-6a3 3 0 1 0 0 6zM19 12h2M3 12h2M12 3v2M12 19v2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4',
  heart: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z', plus: 'M12 5v14M5 12h14',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0', menu: 'M4 6h16M4 12h16M4 18h16', back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18', cart: 'M3 4h2l2 12h11l2-8H6M9 20h.01M17 20h.01',
  star: 'M12 3l2.7 5.6 6.3.9-4.5 4.4 1 6.1L12 17l-5.5 3 1-6.1L3 9.5l6.3-.9z', chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  mail: 'M3 6h18v12H3zM3 6l9 7 9-7', calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', chevron: 'M9 5l7 7-7 7',
  check: 'M5 12l5 5 9-10', lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3', play: 'M7 4l13 8-13 8z',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', message: 'M4 5h16v11H8l-4 4z',
};
const ICON_NAMES = ['none', ...Object.keys(ICONS)];
const COLOR_OPTIONS = [...COLOR_ROLES];

/**
 * Component library. Prop kinds: text, textarea, number (min, max), select (options), toggle,
 * image (asset id), color (token role or #hex), icon, screen (screen id), list (with `of`).
 * The editor builds its forms from this, the server sanitises against it and the AI prompt
 * describes it, so all three always agree. `interactive` components need a minimum touch target.
 */
export const COMPONENTS = {
  heading: { name: 'Heading', group: 'Content', w: 300, h: 40, props: {
    text: { kind: 'text', label: 'Text', d: 'Heading' }, size: { kind: 'number', label: 'Size', min: 14, max: 96, d: 28 },
    weight: { kind: 'select', label: 'Weight', options: ['500', '600', '700', '800'], d: '700' }, color: { kind: 'color', label: 'Colour', d: 'text' },
    align: { kind: 'select', label: 'Align', options: ['left', 'center', 'right'], d: 'left' } } },
  text: { name: 'Text', group: 'Content', w: 300, h: 48, props: {
    text: { kind: 'textarea', label: 'Text', d: 'Body text that explains this screen.' }, size: { kind: 'number', label: 'Size', min: 9, max: 40, d: 15 },
    weight: { kind: 'select', label: 'Weight', options: ['400', '500', '600', '700'], d: '400' }, color: { kind: 'color', label: 'Colour', d: 'muted' },
    align: { kind: 'select', label: 'Align', options: ['left', 'center', 'right'], d: 'left' } } },
  button: { name: 'Button', group: 'Controls', interactive: true, w: 200, h: 48, props: {
    label: { kind: 'text', label: 'Label', d: 'Continue' }, variant: { kind: 'select', label: 'Style', options: ['primary', 'secondary', 'outline', 'ghost', 'danger'], d: 'primary' },
    icon: { kind: 'icon', label: 'Icon', d: 'none' }, size: { kind: 'number', label: 'Text size', min: 11, max: 24, d: 15 } } },
  input: { name: 'Text field', group: 'Controls', interactive: true, w: 320, h: 72, props: {
    label: { kind: 'text', label: 'Label', d: 'Email' }, placeholder: { kind: 'text', label: 'Placeholder', d: 'you@example.com' },
    kind: { kind: 'select', label: 'Type', options: ['text', 'email', 'password', 'search', 'number'], d: 'text' }, showLabel: { kind: 'toggle', label: 'Show label', d: true } } },
  select: { name: 'Dropdown', group: 'Controls', interactive: true, w: 320, h: 72, props: {
    label: { kind: 'text', label: 'Label', d: 'Country' }, value: { kind: 'text', label: 'Selected value', d: 'United Kingdom' }, showLabel: { kind: 'toggle', label: 'Show label', d: true } } },
  checkbox: { name: 'Checkbox', group: 'Controls', interactive: true, w: 260, h: 44, props: {
    label: { kind: 'text', label: 'Label', d: 'Remember me' }, checked: { kind: 'toggle', label: 'Checked', d: false } } },
  toggle: { name: 'Switch', group: 'Controls', interactive: true, w: 320, h: 44, props: {
    label: { kind: 'text', label: 'Label', d: 'Notifications' }, on: { kind: 'toggle', label: 'On', d: true } } },
  chip: { name: 'Chip', group: 'Controls', interactive: true, w: 96, h: 44, props: {
    label: { kind: 'text', label: 'Label', d: 'Filter' }, selected: { kind: 'toggle', label: 'Selected', d: false } } },
  image: { name: 'Image', group: 'Media', w: 320, h: 200, props: {
    assetId: { kind: 'image', label: 'Image' }, alt: { kind: 'text', label: 'Alt text', d: '' },
    fit: { kind: 'select', label: 'Fit', options: ['cover', 'contain'], d: 'cover' }, radius: { kind: 'number', label: 'Corner radius', min: 0, max: 200, d: 12 } } },
  avatar: { name: 'Avatar', group: 'Media', w: 48, h: 48, props: {
    assetId: { kind: 'image', label: 'Photo' }, initials: { kind: 'text', label: 'Initials', d: 'AB' }, color: { kind: 'color', label: 'Colour', d: 'primary' } } },
  icon: { name: 'Icon', group: 'Media', w: 24, h: 24, props: {
    icon: { kind: 'icon', label: 'Icon', d: 'star' }, color: { kind: 'color', label: 'Colour', d: 'text' } } },
  box: { name: 'Box', group: 'Layout', w: 320, h: 160, props: {
    fill: { kind: 'color', label: 'Fill', d: 'surface' }, radius: { kind: 'number', label: 'Corner radius', min: 0, max: 200, d: 12 },
    border: { kind: 'toggle', label: 'Border', d: false }, shadow: { kind: 'toggle', label: 'Shadow', d: false } } },
  card: { name: 'Card', group: 'Layout', w: 320, h: 120, props: {
    title: { kind: 'text', label: 'Title', d: 'Card title' }, text: { kind: 'textarea', label: 'Text', d: 'Supporting text for this card.' },
    assetId: { kind: 'image', label: 'Image' }, fill: { kind: 'color', label: 'Fill', d: 'surface' } } },
  divider: { name: 'Divider', group: 'Layout', w: 320, h: 1, props: { color: { kind: 'color', label: 'Colour', d: 'border' } } },
  navbar: { name: 'Top bar', group: 'Navigation', w: 390, h: 56, props: {
    title: { kind: 'text', label: 'Title', d: 'Title' }, leading: { kind: 'icon', label: 'Left icon', d: 'back' },
    trailing: { kind: 'icon', label: 'Right icon', d: 'none' }, fill: { kind: 'color', label: 'Fill', d: 'background' }, border: { kind: 'toggle', label: 'Bottom border', d: true } } },
  tabbar: { name: 'Tab bar', group: 'Navigation', w: 390, h: 64, props: {
    items: { kind: 'list', label: 'Tabs', max: 5, of: { label: { kind: 'text', label: 'Label', d: 'Tab' }, icon: { kind: 'icon', label: 'Icon', d: 'home' }, target: { kind: 'screen', label: 'Opens screen' } } },
    active: { kind: 'number', label: 'Active tab (1 = first)', min: 1, max: 5, d: 1 }, fill: { kind: 'color', label: 'Fill', d: 'background' } } },
  sidebar: { name: 'Sidebar', group: 'Navigation', w: 240, h: 800, props: {
    title: { kind: 'text', label: 'Title', d: 'Workspace' },
    items: { kind: 'list', label: 'Items', max: 10, of: { label: { kind: 'text', label: 'Label', d: 'Item' }, icon: { kind: 'icon', label: 'Icon', d: 'grid' }, target: { kind: 'screen', label: 'Opens screen' } } },
    active: { kind: 'number', label: 'Active item (1 = first)', min: 1, max: 10, d: 1 }, fill: { kind: 'color', label: 'Fill', d: 'surface' } } },
  list: { name: 'List', group: 'Data', w: 358, h: 216, props: {
    items: { kind: 'list', label: 'Rows', max: 12, of: { title: { kind: 'text', label: 'Title', d: 'Row title' }, subtitle: { kind: 'text', label: 'Subtitle', d: '' }, trailing: { kind: 'text', label: 'Right text', d: '' }, target: { kind: 'screen', label: 'Opens screen' } } },
    icon: { kind: 'icon', label: 'Row icon', d: 'none' }, dividers: { kind: 'toggle', label: 'Dividers', d: true } } },
  stat: { name: 'Stat', group: 'Data', w: 220, h: 104, props: {
    label: { kind: 'text', label: 'Label', d: 'Revenue' }, value: { kind: 'text', label: 'Value', d: '£12,400' }, delta: { kind: 'text', label: 'Change', d: '+8%' }, fill: { kind: 'color', label: 'Fill', d: 'surface' } } },
  chart: { name: 'Chart', group: 'Data', w: 480, h: 240, props: {
    title: { kind: 'text', label: 'Title', d: 'Weekly activity' }, kind: { kind: 'select', label: 'Type', options: ['bar', 'line'], d: 'bar' },
    values: { kind: 'text', label: 'Values (comma separated)', d: '12, 18, 9, 22, 17, 25, 20' }, color: { kind: 'color', label: 'Colour', d: 'primary' } } },
  table: { name: 'Table', group: 'Data', w: 640, h: 220, props: {
    columns: { kind: 'text', label: 'Columns (comma separated)', d: 'Name, Status, Amount' },
    rows: { kind: 'textarea', label: 'Rows (one per line, comma separated)', d: 'Order 1042, Paid, £120\nOrder 1043, Pending, £64\nOrder 1044, Refunded, £30' } } },
  progress: { name: 'Progress', group: 'Data', w: 320, h: 8, props: { value: { kind: 'number', label: 'Value (%)', min: 0, max: 100, d: 60 }, color: { kind: 'color', label: 'Colour', d: 'primary' } } },
  instance: { name: 'Component instance', group: 'Reusable', hidden: true, w: 320, h: 120, props: { componentId: { kind: 'component', label: 'Component' } } },
};
export const H_CONSTRAINTS = ['left', 'right', 'stretch', 'center', 'scale'];
export const V_CONSTRAINTS = ['top', 'bottom'];
export const TRANSITIONS = ['push', 'fade', 'modal', 'none'];

// ---------- sanitising ----------
const HEX = /^#[0-9a-f]{6}$/i;
const FONT = /^[\w \-]{1,60}$/;
const ID = /^[\w-]{1,64}$/;
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const num = (v, d, min, max) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(max, Math.max(min, +v)) : d);
let seq = 0;
export const uid = (p = 'e') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const cleanColor = (v, d) => (COLOR_ROLES.includes(v) ? v : HEX.test(v ?? '') ? v.toLowerCase() : d);
export const safeUrl = (v) => { const s = String(v ?? '').trim().slice(0, 500); return /^(https:\/\/|mailto:|tel:)/i.test(s) ? s : ''; };

function sanitizeProp(spec, v) {
  switch (spec.kind) {
    case 'text': return typeof v === 'string' ? v.slice(0, 300) : spec.d ?? '';
    case 'textarea': return typeof v === 'string' ? v.slice(0, 4000) : spec.d ?? '';
    case 'number': return Math.round(num(v, spec.d ?? 0, spec.min ?? 0, spec.max ?? 9999) * 100) / 100;
    case 'select': return oneOf(String(v), spec.options, spec.d ?? spec.options[0]);
    case 'toggle': return v === undefined ? !!spec.d : !!v;
    case 'color': return cleanColor(v, spec.d);
    case 'icon': return oneOf(v, ICON_NAMES, spec.d ?? 'none');
    case 'image': case 'screen': case 'component': return typeof v === 'string' && ID.test(v) ? v : null;
    case 'list': return (Array.isArray(v) ? v.slice(0, spec.max ?? 12) : []).map((item) => ({ id: typeof item?.id === 'string' && ID.test(item.id) ? item.id : uid('i'), ...Object.fromEntries(Object.entries(spec.of).map(([k, s]) => [k, sanitizeProp(s, item?.[k])])) }));
    default: return null;
  }
}
export function defaultProps(type) {
  return Object.fromEntries(Object.entries(COMPONENTS[type].props).map(([k, s]) => [k, s.kind === 'list' ? [1, 2, 3].map((n) => ({ id: uid('i'), ...Object.fromEntries(Object.entries(s.of).map(([ik, is]) => [ik, is.kind === 'text' && is.d ? `${is.d} ${n}` : sanitizeProp(is, undefined)])) })) : sanitizeProp(s, undefined)]));
}

export function sanitizeLink(l) {
  if (!l || typeof l !== 'object') return null;
  const action = oneOf(l.action, ['navigate', 'back', 'url'], null);
  if (!action) return null;
  return { action, target: action === 'navigate' && ID.test(l.target ?? '') ? l.target : null, url: action === 'url' ? safeUrl(l.url) : '', transition: oneOf(l.transition, TRANSITIONS, 'push') };
}

export function sanitizeElement(e, i = 0) {
  if (!e || !COMPONENTS[e.type]) return null;
  const def = COMPONENTS[e.type];
  return {
    id: typeof e.id === 'string' && ID.test(e.id) ? e.id : uid(),
    type: e.type,
    name: typeof e.name === 'string' && e.name.trim() ? e.name.slice(0, 80) : `${def.name} ${i + 1}`,
    x: Math.round(num(e.x, 16, -2000, 6000)), y: Math.round(num(e.y, 16, -2000, 20000)),
    w: Math.round(num(e.w, def.w, 1, 6000)), h: Math.round(num(e.h, def.h, 1, 20000)),
    constraint: { h: oneOf(e.constraint?.h, H_CONSTRAINTS, 'left'), v: oneOf(e.constraint?.v, V_CONSTRAINTS, 'top') },
    fixed: !!e.fixed, hidden: !!e.hidden, locked: !!e.locked,
    props: Object.fromEntries(Object.entries(def.props).map(([k, s]) => [k, sanitizeProp(s, e.props?.[k])])),
    a11y: { label: typeof e.a11y?.label === 'string' ? e.a11y.label.slice(0, 200) : '' },
    link: sanitizeLink(e.link),
  };
}

export function sanitizeScreen(s, i = 0, frameH = 844) {
  return {
    id: typeof s?.id === 'string' && ID.test(s.id) ? s.id : uid('scr'),
    name: typeof s?.name === 'string' && s.name.trim() ? s.name.slice(0, 80) : `Screen ${i + 1}`,
    height: Math.round(num(s?.height, frameH, frameH, 20000)),
    background: cleanColor(s?.background, 'background'),
    elements: (Array.isArray(s?.elements) ? s.elements.slice(0, 400) : []).map(sanitizeElement).filter(Boolean),
  };
}

export function sanitizeApp(input) {
  const d = input && typeof input === 'object' ? input : {};
  const platform = oneOf(d.platform, Object.keys(PLATFORMS), 'mobile');
  const frame = PLATFORMS[platform].frames.find((f) => f.id === PLATFORMS[platform].base);
  const t = d.tokens ?? {};
  const tokens = {
    brandId: typeof t.brandId === 'string' && ID.test(t.brandId) ? t.brandId : null,
    colors: Object.fromEntries(COLOR_ROLES.map((r) => [r, HEX.test(t.colors?.[r] ?? '') ? t.colors[r].toLowerCase() : DEFAULT_TOKENS.colors[r]])),
    headingFont: FONT.test(t.headingFont ?? '') ? t.headingFont : DEFAULT_TOKENS.headingFont,
    bodyFont: FONT.test(t.bodyFont ?? '') ? t.bodyFont : DEFAULT_TOKENS.bodyFont,
    radius: Math.round(num(t.radius, DEFAULT_TOKENS.radius, 0, 40)),
    spacing: oneOf(+t.spacing, [4, 8], 8),
    baseSize: Math.round(num(t.baseSize, 16, 12, 22)),
  };
  let screens = (Array.isArray(d.screens) ? d.screens.slice(0, 60) : []).map((s, i) => sanitizeScreen(s, i, frame.h));
  if (!screens.length) screens = [sanitizeScreen({ name: 'Home' }, 0, frame.h)];
  const seen = new Set();
  for (const s of screens) { while (seen.has(s.id)) s.id = uid('scr'); seen.add(s.id); }
  const components = (Array.isArray(d.components) ? d.components.slice(0, 60) : []).map((c, i) => ({
    id: typeof c?.id === 'string' && ID.test(c.id) ? c.id : uid('cmp'),
    name: typeof c?.name === 'string' && c.name.trim() ? c.name.slice(0, 80) : `Component ${i + 1}`,
    w: Math.round(num(c?.w, 320, 1, 6000)), h: Math.round(num(c?.h, 120, 1, 6000)),
    elements: (Array.isArray(c?.elements) ? c.elements.slice(0, 100) : []).filter((e) => e?.type !== 'instance').map(sanitizeElement).filter(Boolean).map((e) => ({ ...e, link: null, fixed: false })),
  }));
  const ids = new Set(screens.map((s) => s.id));
  const cids = new Set(components.map((c) => c.id));
  // Drop links to screens and components that no longer exist.
  for (const s of screens) for (const e of s.elements) {
    if (e.link?.action === 'navigate' && !ids.has(e.link.target)) e.link = { ...e.link, target: null };
    if (e.type === 'instance' && !cids.has(e.props.componentId)) e.props.componentId = null;
    for (const v of Object.values(e.props)) if (Array.isArray(v)) for (const it of v) if ('target' in it && it.target && !ids.has(it.target)) it.target = null;
  }
  const journeys = (Array.isArray(d.journeys) ? d.journeys.slice(0, 30) : []).map((j, i) => ({
    id: typeof j?.id === 'string' && ID.test(j.id) ? j.id : uid('jr'),
    name: typeof j?.name === 'string' && j.name.trim() ? j.name.slice(0, 80) : `Journey ${i + 1}`,
    steps: (Array.isArray(j?.steps) ? j.steps : []).filter((x) => ids.has(x)).slice(0, 30),
  }));
  return {
    platform, frame: frame.id, fidelity: oneOf(d.fidelity, ['hifi', 'wireframe'], 'hifi'), tokens,
    startScreenId: ids.has(d.startScreenId) ? d.startScreenId : screens[0].id,
    screens, components, journeys, notes: typeof d.notes === 'string' ? d.notes.slice(0, 4000) : '',
  };
}

/** Image asset ids referenced anywhere in the document (for ownership checks and export). */
export function appImageIds(doc) {
  const ids = new Set();
  const walk = (els) => { for (const e of els) if (e.props.assetId) ids.add(e.props.assetId); };
  for (const s of doc.screens) walk(s.elements);
  for (const c of doc.components) walk(c.elements);
  return [...ids];
}

export function applyBrandToApp(doc, brand) {
  if (!brand) return { ...doc, tokens: { ...doc.tokens, brandId: null } };
  const c = brand.colors ?? {};
  const t = brand.typography ?? {};
  const colors = { ...doc.tokens.colors };
  if (HEX.test(c.primary ?? '')) { colors.primary = c.primary.toLowerCase(); colors.onPrimary = inkOn(colors.primary); }
  if (HEX.test(c.accent ?? '')) colors.accent = c.accent.toLowerCase();
  if (HEX.test(c.neutral ?? '')) colors.surface = c.neutral.toLowerCase();
  if (HEX.test(c.secondary ?? '')) colors.muted = c.secondary.toLowerCase();
  return {
    ...doc,
    tokens: {
      ...doc.tokens, brandId: brand.id, colors,
      headingFont: t.headingGoogle && FONT.test(t.headingGoogle) ? t.headingGoogle : doc.tokens.headingFont,
      bodyFont: t.bodyGoogle && FONT.test(t.bodyGoogle) ? t.bodyGoogle : doc.tokens.bodyFont,
    },
  };
}

// ---------- colour helpers ----------
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const inkOn = (hex) => (luminance(hex) > 0.4 ? '#111111' : '#ffffff');
export const contrastRatio = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const effectiveColors = (doc) => (doc.fidelity === 'wireframe' ? WIREFRAME_COLORS : doc.tokens.colors);
/** Resolves a colour value (role or hex) to hex. */
export const hexOf = (doc, v) => (COLOR_ROLES.includes(v) ? effectiveColors(doc)[v] : v);
const cssColor = (v) => (COLOR_ROLES.includes(v) ? `var(--${v})` : v);

// ---------- rendering ----------
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

/** HTML or JSX output helpers, so one renderer produces both. */
function dialect(mode) {
  const jsx = mode === 'jsx';
  return {
    jsx,
    cls: (c) => (jsx ? ` className="${c}"` : ` class="${c}"`),
    t: (s) => (jsx ? esc(s).replace(/[{}]/g, (b) => `{'${b}'}`) : esc(s)),
    style: (o) => {
      const entries = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '');
      if (!entries.length) return '';
      return jsx ? ` style={{ ${entries.map(([k, v]) => `${camel(k)}: ${typeof v === 'number' ? v : JSON.stringify(String(v))}`).join(', ')} }}` : ` style="${esc(entries.map(([k, v]) => `${k}:${typeof v === 'number' ? `${v}px` : v}`).join(';'))}"`;
    },
    attr: (k, v) => (v === undefined || v === null || v === false ? '' : v === true ? (jsx ? ` ${k === 'readonly' ? 'readOnly' : k}` : ` ${k}`) : ` ${jsx && k === 'for' ? 'htmlFor' : k}="${esc(v)}"`),
    void: (tag, attrs) => (jsx ? `<${tag}${attrs} />` : `<${tag}${attrs}>`),
  };
}

export function iconSvg(name, size = 24, color = 'currentColor', D = dialect('html')) {
  if (!ICONS[name]) return '';
  return `<svg${D.attr('viewBox', '0 0 24 24')}${D.attr('width', size)}${D.attr('height', size)}${D.attr('fill', 'none')}${D.attr('stroke', color)}${D.attr(D.jsx ? 'strokeWidth' : 'stroke-width', 2)}${D.attr(D.jsx ? 'strokeLinecap' : 'stroke-linecap', 'round')}${D.attr(D.jsx ? 'strokeLinejoin' : 'stroke-linejoin', 'round')}${D.attr('aria-hidden', 'true')}><path${D.attr('d', ICONS[name])} /></svg>`;
}

/** CSS position for an element from its constraints, so exported screens adapt to other sizes. */
export function positionStyle(el, baseW, screenH) {
  const right = baseW - el.x - el.w;
  const s = { position: el.fixed ? 'fixed' : 'absolute' };
  switch (el.constraint.h) {
    case 'right': Object.assign(s, { right, width: el.w }); break;
    case 'stretch': Object.assign(s, { left: el.x, right }); break;
    case 'center': Object.assign(s, { left: `calc(50% + ${el.x + el.w / 2 - baseW / 2}px)`, width: el.w, transform: 'translateX(-50%)' }); break;
    case 'scale': Object.assign(s, { left: `${+(el.x / baseW * 100).toFixed(3)}%`, width: `${+(el.w / baseW * 100).toFixed(3)}%` }); break;
    default: Object.assign(s, { left: el.x, width: el.w });
  }
  if (el.constraint.v === 'bottom') Object.assign(s, { bottom: screenH - el.y - el.h, height: el.h });
  else Object.assign(s, { top: el.y, height: el.h });
  return s;
}

/** Geometry of an element when the screen is shown at width W (base frame width baseW). */
export function resolveRect(el, baseW, W, screenH, H = screenH) {
  let left = el.x, width = el.w;
  if (el.constraint.h === 'right') left = W - (baseW - el.x - el.w) - el.w;
  else if (el.constraint.h === 'stretch') width = Math.max(1, W - el.x - (baseW - el.x - el.w));
  else if (el.constraint.h === 'center') left = el.x + (W - baseW) / 2;
  else if (el.constraint.h === 'scale') { left = el.x * W / baseW; width = el.w * W / baseW; }
  const top = el.constraint.v === 'bottom' ? H - (screenH - el.y - el.h) - el.h : el.y;
  return { left, top, width, height: el.h };
}

const textAlign = (a) => ({ left: 'left', center: 'center', right: 'right' }[a]);

function renderInner(doc, el, ctx) {
  const D = ctx.D;
  const p = el.props;
  const img = (id) => (id ? ctx.imageUrl?.(id) ?? null : null);
  const go = (target) => (target ? ctx.linkAttrs({ action: 'navigate', target, transition: 'push' }) : '');
  switch (el.type) {
    case 'heading': return `<h2${D.cls('ui-heading')}${D.style({ 'font-size': p.size, 'font-weight': p.weight, color: cssColor(p.color), 'text-align': textAlign(p.align) })}>${D.t(p.text)}</h2>`;
    case 'text': return `<p${D.cls('ui-text')}${D.style({ 'font-size': p.size, 'font-weight': p.weight, color: cssColor(p.color), 'text-align': textAlign(p.align) })}>${D.t(p.text)}</p>`;
    case 'button': return `<button${D.attr('type', 'button')}${D.cls(`ui-button ${p.variant}`)}${D.style({ 'font-size': p.size })}${D.attr('aria-label', el.a11y.label || null)}>${p.icon !== 'none' ? iconSvg(p.icon, 18, 'currentColor', D) : ''}${p.label ? `<span>${D.t(p.label)}</span>` : ''}</button>`;
    case 'input': {
      const id = `f-${el.id}`;
      return `<label${D.cls('ui-field')}${D.attr('for', id)}>${p.showLabel ? `<span${D.cls('ui-label')}>${D.t(p.label)}</span>` : ''}${D.void('input', `${D.attr('id', id)}${D.cls('ui-input')}${D.attr('type', p.kind)}${D.attr('placeholder', p.placeholder)}${D.attr('aria-label', p.showLabel ? null : (el.a11y.label || p.label))}`)}</label>`;
    }
    case 'select': return `<label${D.cls('ui-field')}>${p.showLabel ? `<span${D.cls('ui-label')}>${D.t(p.label)}</span>` : ''}<span${D.cls('ui-input ui-select')}${D.attr('role', 'button')}${D.attr('aria-label', el.a11y.label || p.label)}><span>${D.t(p.value)}</span>${iconSvg('chevron', 16, 'currentColor', D).replace('<svg', `<svg${D.cls('down')}`)}</span></label>`;
    case 'checkbox': return `<label${D.cls('ui-check')}>${D.void('input', `${D.attr('type', 'checkbox')}${D.attr(D.jsx ? 'defaultChecked' : 'checked', p.checked)}`)}<span>${D.t(p.label)}</span></label>`;
    case 'toggle': return `<label${D.cls('ui-switch')}><span>${D.t(p.label)}</span>${D.void('input', `${D.attr('type', 'checkbox')}${D.attr('role', 'switch')}${D.attr(D.jsx ? 'defaultChecked' : 'checked', p.on)}`)}<i></i></label>`;
    case 'chip': return `<span${D.cls(`ui-chip${p.selected ? ' on' : ''}`)}>${D.t(p.label)}</span>`;
    case 'image': {
      const src = img(p.assetId);
      return src ? D.void('img', `${D.cls('ui-image')}${D.attr('src', src)}${D.attr('alt', p.alt)}${D.style({ 'object-fit': p.fit, 'border-radius': p.radius })}`) : `<div${D.cls('ui-image placeholder')}${D.style({ 'border-radius': p.radius })}${D.attr('role', 'img')}${D.attr('aria-label', p.alt || 'Image placeholder')}></div>`;
    }
    case 'avatar': {
      const src = img(p.assetId);
      return src ? D.void('img', `${D.cls('ui-avatar')}${D.attr('src', src)}${D.attr('alt', el.a11y.label || p.initials)}`) : `<span${D.cls('ui-avatar')}${D.style({ background: cssColor(p.color), 'font-size': Math.round(el.h * 0.38) })}>${D.t(p.initials)}</span>`;
    }
    case 'icon': return `<span${D.cls('ui-icon')}${D.style({ color: cssColor(p.color) })}${el.a11y.label ? `${D.attr('role', 'img')}${D.attr('aria-label', el.a11y.label)}` : ''}>${iconSvg(p.icon, Math.min(el.w, el.h), 'currentColor', D)}</span>`;
    case 'box': return `<div${D.cls(`ui-box${p.border ? ' bordered' : ''}${p.shadow ? ' shadow' : ''}`)}${D.style({ background: cssColor(p.fill), 'border-radius': p.radius })}></div>`;
    case 'card': {
      const src = img(p.assetId);
      return `<div${D.cls('ui-card')}${D.style({ background: cssColor(p.fill) })}>${src ? D.void('img', `${D.attr('src', src)}${D.attr('alt', '')}`) : ''}<div><strong>${D.t(p.title)}</strong><p>${D.t(p.text)}</p></div></div>`;
    }
    case 'divider': return D.void('hr', `${D.cls('ui-divider')}${D.style({ 'border-color': cssColor(p.color) })}`);
    case 'navbar': return `<header${D.cls(`ui-navbar${p.border ? ' bordered' : ''}`)}${D.style({ background: cssColor(p.fill) })}>${p.leading !== 'none' ? `<span${D.cls('ui-nav-icon')}${p.leading === 'back' ? ctx.linkAttrs({ action: 'back' }) : ''}${D.attr('aria-label', p.leading === 'back' ? 'Back' : p.leading)}>${iconSvg(p.leading, 22, 'currentColor', D)}</span>` : '<span></span>'}<strong>${D.t(p.title)}</strong>${p.trailing !== 'none' ? `<span${D.cls('ui-nav-icon')}${D.attr('aria-label', p.trailing)}>${iconSvg(p.trailing, 22, 'currentColor', D)}</span>` : '<span></span>'}</header>`;
    case 'tabbar': return `<nav${D.cls('ui-tabbar')}${D.style({ background: cssColor(p.fill) })}${D.attr('aria-label', el.a11y.label || 'Tabs')}>${p.items.map((it, i) => `<a${D.cls(`ui-tab${i + 1 === p.active ? ' on' : ''}`)}${go(it.target)}>${iconSvg(it.icon, 22, 'currentColor', D)}<span>${D.t(it.label)}</span></a>`).join('')}</nav>`;
    case 'sidebar': return `<nav${D.cls('ui-sidebar')}${D.style({ background: cssColor(p.fill) })}${D.attr('aria-label', el.a11y.label || p.title)}><strong>${D.t(p.title)}</strong>${p.items.map((it, i) => `<a${D.cls(`ui-side-item${i + 1 === p.active ? ' on' : ''}`)}${go(it.target)}>${iconSvg(it.icon, 18, 'currentColor', D)}<span>${D.t(it.label)}</span></a>`).join('')}</nav>`;
    case 'list': return `<ul${D.cls(`ui-list${p.dividers ? ' dividers' : ''}`)}>${p.items.map((it) => `<li><a${go(it.target)}>${p.icon !== 'none' ? iconSvg(p.icon, 20, 'currentColor', D) : ''}<span${D.cls('ui-list-main')}><strong>${D.t(it.title)}</strong>${it.subtitle ? `<small>${D.t(it.subtitle)}</small>` : ''}</span>${it.trailing ? `<em>${D.t(it.trailing)}</em>` : ''}</a></li>`).join('')}</ul>`;
    case 'stat': return `<div${D.cls('ui-stat')}${D.style({ background: cssColor(p.fill) })}><small>${D.t(p.label)}</small><strong>${D.t(p.value)}</strong>${p.delta ? `<em${D.cls(p.delta.trim().startsWith('-') ? 'down' : 'up')}>${D.t(p.delta)}</em>` : ''}</div>`;
    case 'chart': {
      const vals = String(p.values).split(',').map((v) => parseFloat(v)).filter(Number.isFinite).slice(0, 40);
      const max = Math.max(1, ...vals);
      const W = 100, Hh = 60;
      const col = hexOf(doc, p.color);
      const body = !vals.length ? '' : p.kind === 'line'
        ? `<polyline${D.attr('fill', 'none')}${D.attr('stroke', col)}${D.attr(D.jsx ? 'strokeWidth' : 'stroke-width', 2)}${D.attr(D.jsx ? 'vectorEffect' : 'vector-effect', 'non-scaling-stroke')}${D.attr('points', vals.map((v, i) => `${(i / Math.max(1, vals.length - 1) * W).toFixed(2)},${(Hh - v / max * (Hh - 4)).toFixed(2)}`).join(' '))} />`
        : vals.map((v, i) => `<rect${D.attr('x', (i * W / vals.length + 1).toFixed(2))}${D.attr('y', (Hh - v / max * (Hh - 4)).toFixed(2))}${D.attr('width', Math.max(0.5, W / vals.length - 2).toFixed(2))}${D.attr('height', (v / max * (Hh - 4)).toFixed(2))}${D.attr('rx', 1)}${D.attr('fill', col)} />`).join('');
      return `<figure${D.cls('ui-chart')}><figcaption>${D.t(p.title)}</figcaption><svg${D.attr('viewBox', `0 0 ${W} ${Hh}`)}${D.attr(D.jsx ? 'preserveAspectRatio' : 'preserveAspectRatio', 'none')}${D.attr('role', 'img')}${D.attr('aria-label', `${p.title}: ${vals.join(', ')}`)}>${body}</svg></figure>`;
    }
    case 'table': {
      const cols = String(p.columns).split(',').map((c) => c.trim()).filter(Boolean).slice(0, 12);
      const rows = String(p.rows).split('\n').map((r) => r.split(',').map((c) => c.trim())).filter((r) => r.some(Boolean)).slice(0, 50);
      return `<table${D.cls('ui-table')}><thead><tr>${cols.map((c) => `<th>${D.t(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((_, i) => `<td>${D.t(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }
    case 'progress': return `<div${D.cls('ui-progress')}${D.attr('role', 'progressbar')}${D.attr('aria-valuenow', p.value)}${D.attr('aria-valuemin', 0)}${D.attr('aria-valuemax', 100)}${D.attr('aria-label', el.a11y.label || null)}><i${D.style({ width: `${p.value}%`, background: cssColor(p.color) })}></i></div>`;
    case 'instance': {
      const c = doc.components.find((x) => x.id === p.componentId);
      if (!c) return `<div${D.cls('ui-missing')}>Missing component</div>`;
      return `<div${D.cls('ui-instance')}${D.attr('data-component', c.id)}>${c.elements.filter((e) => !e.hidden).map((e) => renderElement(doc, e, { ...ctx, baseW: c.w, screenH: c.h, inComponent: true })).join('')}</div>`;
    }
    default: return '';
  }
}

function renderElement(doc, el, ctx) {
  const D = ctx.D;
  const pos = positionStyle(el, ctx.baseW, ctx.screenH);
  if (ctx.inComponent) pos.position = 'absolute';
  const link = !ctx.inComponent && el.link ? ctx.linkAttrs(el.link) : '';
  return `<div${D.cls(`el el-${el.type}`)}${ctx.editor ? D.attr('data-el', el.id) : ''}${D.style(pos)}${link}>${renderInner(doc, el, ctx)}</div>`;
}

const fontsOf = (t) => [...new Set([t.headingFont, t.bodyFont])].filter((f) => FONT.test(f));
export function googleFontsLink(tokens) {
  return `https://fonts.googleapis.com/css2?${fontsOf(tokens).map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@400;500;600;700;800`).join('&')}&display=swap`;
}

/** Design tokens and component styles, shared by every screen. */
export function tokensCss(doc) {
  const t = doc.tokens;
  const c = effectiveColors(doc);
  return `:root{${COLOR_ROLES.map((r) => `--${r}:${c[r]}`).join(';')};--radius:${t.radius}px;--space:${t.spacing}px;--heading:'${t.headingFont}',system-ui,sans-serif;--body:'${t.bodyFont}',system-ui,sans-serif;--base:${t.baseSize}px}
*{box-sizing:border-box}html,body{margin:0}body{font-family:var(--body);font-size:var(--base);color:var(--text);background:var(--background);-webkit-font-smoothing:antialiased}
.screen{position:relative;width:100%;min-height:100vh;overflow-x:hidden}
.el{display:flex}.el>*{flex:1;min-width:0;margin:0}
.ui-heading{font-family:var(--heading);line-height:1.15;letter-spacing:-.01em}
.ui-text{line-height:1.5;white-space:pre-wrap}
.ui-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:var(--radius);border:1.5px solid transparent;font:600 15px var(--body);cursor:pointer;padding:0 16px}
.ui-button.primary{background:var(--primary);color:var(--onPrimary)}.ui-button.secondary{background:var(--surface);color:var(--text)}
.ui-button.outline{background:transparent;color:var(--primary);border-color:var(--primary)}.ui-button.ghost{background:transparent;color:var(--primary)}
.ui-button.danger{background:var(--danger);color:#fff}
.ui-field{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--muted)}.ui-label{font-weight:600}
.ui-input{flex:1;min-height:0;width:100%;border:1.5px solid var(--border);border-radius:calc(var(--radius) * .75);padding:0 12px;font:inherit;font-size:15px;color:var(--text);background:var(--background)}
.ui-select{display:flex;align-items:center;justify-content:space-between}.ui-select svg.down{transform:rotate(90deg)}
.ui-check,.ui-switch{display:flex;align-items:center;gap:10px;font-size:15px}.ui-switch{justify-content:space-between}
.ui-check input{width:20px;height:20px;accent-color:var(--primary)}
.ui-switch input{position:absolute;opacity:0;pointer-events:none}.ui-switch i{width:46px;height:28px;border-radius:14px;background:var(--border);position:relative;flex:none}
.ui-switch i::after{content:'';position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:left .15s}
.ui-switch input:checked+i{background:var(--primary)}.ui-switch input:checked+i::after{left:21px}
.ui-chip{display:inline-flex;align-items:center;justify-content:center;border:1.5px solid var(--border);border-radius:999px;font-size:14px;font-weight:500}
.ui-chip.on{background:var(--primary);color:var(--onPrimary);border-color:var(--primary)}
.ui-image{width:100%;height:100%;display:block}.ui-image.placeholder{background:var(--surface) linear-gradient(to top right,transparent 49.5%,var(--border) 49.5%,var(--border) 50.5%,transparent 50.5%)}
.ui-avatar{width:100%;height:100%;border-radius:50%;object-fit:cover;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700}
.ui-icon{display:flex;align-items:center;justify-content:center}
.ui-box.bordered{border:1px solid var(--border)}.ui-box.shadow{box-shadow:0 6px 24px rgba(0,0,0,.08)}
.ui-card{display:flex;gap:12px;border-radius:var(--radius);padding:14px;overflow:hidden}.ui-card img{width:72px;height:72px;border-radius:calc(var(--radius) * .75);object-fit:cover}
.ui-card strong{display:block;font-family:var(--heading);margin-bottom:4px}.ui-card p{margin:0;color:var(--muted);font-size:14px;line-height:1.45}
.ui-divider{border:0;border-top:1px solid;align-self:center}
.ui-navbar{display:grid;grid-template-columns:44px 1fr 44px;align-items:center;padding:0 4px}.ui-navbar.bordered{border-bottom:1px solid var(--border)}
.ui-navbar strong{text-align:center;font-family:var(--heading);font-size:17px}.ui-nav-icon{display:flex;align-items:center;justify-content:center;height:44px;cursor:pointer}
.ui-tabbar{display:flex;border-top:1px solid var(--border)}.ui-tab{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:11px;color:var(--muted);text-decoration:none;cursor:pointer}
.ui-tab.on{color:var(--primary)}
.ui-sidebar{display:flex;flex-direction:column;gap:4px;padding:20px 12px}.ui-sidebar strong{font-family:var(--heading);padding:0 10px 14px;font-size:17px}
.ui-side-item{display:flex;align-items:center;gap:10px;padding:10px;border-radius:calc(var(--radius) * .75);color:var(--muted);text-decoration:none;font-size:14px;cursor:pointer}
.ui-side-item.on{background:var(--background);color:var(--text);font-weight:600}
.ui-list{list-style:none;padding:0;display:flex;flex-direction:column;overflow:hidden}.ui-list li{flex:1;display:flex}
.ui-list a{flex:1;display:flex;align-items:center;gap:12px;color:inherit;text-decoration:none;cursor:pointer;padding:0 4px}
.ui-list.dividers li+li{border-top:1px solid var(--border)}.ui-list-main{flex:1;display:flex;flex-direction:column;min-width:0}
.ui-list small{color:var(--muted)}.ui-list em{font-style:normal;color:var(--muted);font-size:14px}
.ui-stat{display:flex;flex-direction:column;justify-content:center;gap:4px;border-radius:var(--radius);padding:16px}.ui-stat small{color:var(--muted)}
.ui-stat strong{font-family:var(--heading);font-size:26px}.ui-stat em{font-style:normal;font-size:13px;font-weight:600}.ui-stat em.up{color:var(--success)}.ui-stat em.down{color:var(--danger)}
.ui-chart{display:flex;flex-direction:column;gap:8px}.ui-chart figcaption{font-weight:600;font-size:14px}.ui-chart svg{flex:1;width:100%;min-height:0}
.ui-table{border-collapse:collapse;font-size:14px;align-self:start}.ui-table th{text-align:left;color:var(--muted);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.04em}
.ui-table th,.ui-table td{padding:10px 12px;border-bottom:1px solid var(--border)}
.ui-progress{align-self:center;height:100%;border-radius:999px;background:var(--surface);overflow:hidden}.ui-progress i{display:block;height:100%;border-radius:inherit}
.ui-instance{position:relative}.ui-missing{border:1px dashed var(--danger);color:var(--danger);font-size:12px;display:flex;align-items:center;justify-content:center}
[data-goto],[data-back],[data-url]{cursor:pointer}
@keyframes cs-push{from{transform:translateX(30%);opacity:0}}@keyframes cs-fade{from{opacity:0}}@keyframes cs-modal{from{transform:translateY(40%);opacity:0}}
.enter-push .screen{animation:cs-push .28s ease-out}.enter-fade .screen{animation:cs-fade .25s}.enter-modal .screen{animation:cs-modal .3s ease-out}
${doc.fidelity === 'wireframe' ? '.ui-image,.ui-avatar,.ui-card img{filter:grayscale(1)}' : ''}`;
}

export const screenSlug = (doc, screen) => {
  const base = String(screen.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'screen';
  const same = doc.screens.filter((s) => (String(s.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'screen') === base);
  return same.length > 1 ? `${base}-${same.indexOf(screen) + 1}` : base;
};

/**
 * Renders a screen's body markup. Link behaviour depends on the target:
 *   editor / prototype: data attributes the editor handles
 *   html export: real links between screen files; jsx export: onNavigate callbacks
 */
export function renderScreenBody(doc, screen, opts = {}) {
  const D = dialect(opts.mode);
  const frame = baseFrame(doc);
  const slug = (id) => { const s = doc.screens.find((x) => x.id === id); return s ? screenSlug(doc, s) : null; };
  const linkAttrs = (l) => {
    if (opts.mode === 'jsx') {
      if (l.action === 'back') return ' onClick={() => window.history.back()}';
      if (l.action === 'url') return l.url ? ` onClick={() => window.open(${JSON.stringify(l.url)}, '_blank')}` : '';
      return l.target ? ` onClick={() => onNavigate(${JSON.stringify(slug(l.target))})}` : '';
    }
    if (opts.export) {
      if (l.action === 'back') return ` onclick="history.back();return false" data-back="1"`;
      if (l.action === 'url') return l.url ? ` onclick="window.open('${esc(l.url).replace(/'/g, '%27')}','_blank');return false" data-url="1"` : '';
      return l.target ? ` onclick="csGo('${slug(l.target)}.html','${l.transition}');return false" data-goto="${esc(slug(l.target))}"` : '';
    }
    if (l.action === 'back') return ' data-back="1"';
    if (l.action === 'url') return l.url ? ` data-url="${esc(l.url)}"` : '';
    return l.target ? ` data-goto="${esc(l.target)}" data-transition="${l.transition}"` : '';
  };
  const ctx = { D, imageUrl: opts.imageUrl, editor: !!opts.editor, linkAttrs, baseW: frame.w, screenH: screen.height };
  const els = screen.elements.filter((e) => !e.hidden).map((e) => renderElement(doc, e, ctx)).join('\n');
  return `<main${D.cls('screen')}${D.style({ background: cssColor(screen.background), height: screen.height > frame.h ? screen.height : undefined })}${D.attr('aria-label', screen.name)}>\n${els}\n</main>`;
}

const PROTOTYPE_JS = `function csGo(href,t){try{sessionStorage.setItem('cs-transition',t)}catch(e){}location.href=href}
(function(){var t;try{t=sessionStorage.getItem('cs-transition');sessionStorage.removeItem('cs-transition')}catch(e){}if(t&&t!=='none')document.documentElement.className='enter-'+t})();`;

/** A complete HTML document for one screen. */
export function renderScreenHtml(doc, screen, opts = {}) {
  const css = opts.cssHref ? `<link rel="stylesheet" href="${esc(opts.cssHref)}">` : `<style>${tokensCss(doc)}${opts.extraCss ?? ''}</style>`;
  const frame = baseFrame(doc);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(screen.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="${esc(googleFontsLink(doc.tokens))}">
${css}
${opts.export ? `<script>${PROTOTYPE_JS}</script>` : ''}
</head>
<body${opts.editor ? ` style="width:${frame.w}px"` : ''}>
${renderScreenBody(doc, screen, opts)}
</body>
</html>
`;
}

/** React component for a screen (same markup and CSS as the HTML export). */
export function renderScreenJsx(doc, screen, opts = {}) {
  const raw = screenSlug(doc, screen).replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase()).replace(/^[^A-Za-z]+/, '');
  const comp = `${raw || 'Screen'}Screen`;
  const body = renderScreenBody(doc, screen, { ...opts, mode: 'jsx' });
  return { name: comp, code: `// Generated by Creative Studio from the "${screen.name}" screen. Styles: import './tokens.css' once in your app.\nexport default function ${comp}({ onNavigate = () => {} }) {\n  return (\n${body.split('\n').map((l) => `    ${l}`).join('\n')}\n  );\n}\n` };
}

// ---------- flows and journeys ----------
/** Navigation graph: one edge per element (or tab, sidebar item, list row) that opens another screen. */
export function flowGraph(doc) {
  const edges = [];
  for (const s of doc.screens) for (const e of s.elements) {
    if (e.hidden) continue;
    if (e.link?.action === 'navigate' && e.link.target) edges.push({ from: s.id, to: e.link.target, via: e.name, elementId: e.id, transition: e.link.transition });
    for (const v of Object.values(e.props)) if (Array.isArray(v)) for (const it of v) if (it.target && it.target !== s.id) edges.push({ from: s.id, to: it.target, via: `${e.name}: ${it.label ?? it.title ?? ''}`.trim(), elementId: e.id, transition: 'push' });
  }
  return { nodes: doc.screens.map((s) => ({ id: s.id, name: s.name })), edges };
}

/** Columns by distance from the start screen; unreachable screens go in a last column. */
export function flowLayout(doc, { nodeW = 160, nodeH = 64, gapX = 90, gapY = 28 } = {}) {
  const { nodes, edges } = flowGraph(doc);
  const depth = new Map([[doc.startScreenId, 0]]);
  const queue = [doc.startScreenId];
  while (queue.length) {
    const id = queue.shift();
    for (const e of edges) if (e.from === id && !depth.has(e.to)) { depth.set(e.to, depth.get(id) + 1); queue.push(e.to); }
  }
  const maxD = Math.max(0, ...depth.values());
  const cols = [];
  for (const n of nodes) { const d = depth.has(n.id) ? depth.get(n.id) : maxD + 1; (cols[d] ??= []).push(n); }
  const pos = {};
  cols.forEach((col, ci) => (col ?? []).forEach((n, ri) => { pos[n.id] = { x: 20 + ci * (nodeW + gapX), y: 20 + ri * (nodeH + gapY), reachable: depth.has(n.id) }; }));
  const width = 40 + cols.length * (nodeW + gapX) - gapX;
  const height = 40 + Math.max(1, ...cols.map((c) => c?.length ?? 0)) * (nodeH + gapY) - gapY;
  const seen = new Set();
  const uniq = edges.filter((e) => { const k = `${e.from}>${e.to}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return { nodes: nodes.map((n) => ({ ...n, ...pos[n.id] })), edges: uniq, width, height, nodeW, nodeH };
}

/** Standalone SVG of the user-flow diagram (for exports and the flow view). */
export function flowSvg(doc, { highlight = [] } = {}) {
  const L = flowLayout(doc);
  const at = Object.fromEntries(L.nodes.map((n) => [n.id, n]));
  const hl = new Set(highlight.slice(1).map((id, i) => `${highlight[i]}>${id}`));
  const c = effectiveColors(doc);
  const lines = L.edges.map((e) => {
    const a = at[e.from], b = at[e.to];
    if (!a || !b) return '';
    const self = a === b;
    const x1 = a.x + L.nodeW, y1 = a.y + L.nodeH / 2, x2 = b.x, y2 = b.y + L.nodeH / 2;
    const back = x2 <= x1;
    const d = self ? `M${a.x + L.nodeW - 20} ${a.y} c 0 -30 40 -30 20 0` : back ? `M${a.x + L.nodeW / 2} ${a.y + L.nodeH} C ${a.x + L.nodeW / 2} ${Math.max(a.y, b.y) + L.nodeH + 40}, ${b.x + L.nodeW / 2} ${Math.max(a.y, b.y) + L.nodeH + 40}, ${b.x + L.nodeW / 2} ${b.y + L.nodeH}` : `M${x1} ${y1} C ${x1 + 45} ${y1}, ${x2 - 45} ${y2}, ${x2} ${y2}`;
    const on = hl.has(`${e.from}>${e.to}`);
    return `<path d="${d}" fill="none" stroke="${on ? c.accent : '#9ca3af'}" stroke-width="${on ? 3 : 1.5}" marker-end="url(#arrow${on ? '-on' : ''})"><title>${esc(e.via)}</title></path>`;
  }).join('');
  const boxes = L.nodes.map((n) => `<g><rect x="${n.x}" y="${n.y}" width="${L.nodeW}" height="${L.nodeH}" rx="10" fill="${n.id === doc.startScreenId ? c.primary : '#ffffff'}" stroke="${n.reachable ? c.primary : '#dc2626'}" stroke-width="1.5" ${n.reachable ? '' : 'stroke-dasharray="5 4"'}/><text x="${n.x + L.nodeW / 2}" y="${n.y + L.nodeH / 2 + 5}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="${n.id === doc.startScreenId ? c.onPrimary : '#111827'}">${esc(n.name.length > 20 ? `${n.name.slice(0, 19)}…` : n.name)}</text></g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L.width} ${L.height + 60}" width="${L.width}" height="${L.height + 60}"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#9ca3af"/></marker><marker id="arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${c.accent}"/></marker></defs><rect width="100%" height="100%" fill="#fafafa"/>${lines}${boxes}</svg>`;
}

/** Checks that each step of a journey can be reached from the previous one by a tap. */
export function checkJourney(doc, journey) {
  const { edges } = flowGraph(doc);
  return journey.steps.slice(1).map((to, i) => {
    const from = journey.steps[i];
    const via = edges.find((e) => e.from === from && e.to === to);
    return { from, to, ok: !!via, via: via?.via ?? null };
  });
}

// ---------- accessibility ----------
const FILLED = { box: 'fill', card: 'fill', navbar: 'fill', tabbar: 'fill', sidebar: 'fill', stat: 'fill' };
const TEXT_OF = (doc, el) => {
  const p = el.props;
  switch (el.type) {
    case 'heading': case 'text': return { color: p.color, size: p.size, bold: +p.weight >= 700 };
    case 'button': {
      const map = { primary: ['onPrimary', 'primary'], secondary: ['text', 'surface'], danger: ['#ffffff', 'danger'], outline: ['primary', null], ghost: ['primary', null] };
      const [fg, bg] = map[p.variant];
      return { color: fg, bg, size: p.size, bold: true };
    }
    case 'card': return { color: 'muted', bg: p.fill, size: 14 };
    case 'stat': return { color: 'muted', bg: p.fill, size: 14 };
    case 'list': case 'table': return { color: 'muted', size: 14 };
    case 'tabbar': return { color: 'muted', bg: p.fill, size: 11 };
    case 'sidebar': return { color: 'muted', bg: p.fill, size: 14 };
    case 'navbar': return { color: 'text', bg: p.fill, size: 17, bold: true };
    case 'input': case 'select': case 'checkbox': case 'toggle': return { color: 'text', size: 15 };
    default: return null;
  }
};
const contains = (a, b) => b.x + b.w / 2 >= a.x && b.x + b.w / 2 <= a.x + a.w && b.y + b.h / 2 >= a.y && b.y + b.h / 2 <= a.y + a.h;

/**
 * Accessibility audit of a screen: text contrast (WCAG 2.2 AA), touch target size, missing
 * labels and alt text, tiny text, broken links and elements outside the frame.
 */
export function auditScreen(doc, screen) {
  const issues = [];
  const frame = baseFrame(doc);
  const minT = PLATFORMS[doc.platform].minTarget;
  const ids = new Set(doc.screens.map((s) => s.id));
  const els = screen.elements.filter((e) => !e.hidden);
  const add = (el, severity, rule, message) => issues.push({ elementId: el?.id ?? null, element: el?.name ?? screen.name, severity, rule, message });
  els.forEach((el, i) => {
    const t = TEXT_OF(doc, el);
    if (t) {
      let bg = t.bg;
      if (!bg) for (let j = i - 1; j >= 0; j--) { const u = els[j]; if (FILLED[u.type] && contains(u, el)) { bg = u.props[FILLED[u.type]]; break; } }
      const fg = hexOf(doc, t.color), bgHex = hexOf(doc, bg ?? screen.background);
      const ratio = contrastRatio(fg, bgHex);
      const large = t.size >= 24 || (t.bold && t.size >= 18.66);
      const need = large ? 3 : 4.5;
      if (ratio < need) add(el, 'error', 'contrast', `Text contrast is ${ratio.toFixed(2)}:1; WCAG AA needs ${need}:1 for ${large ? 'large' : 'normal'} text.`);
      if (t.size < 12 && !['tabbar'].includes(el.type)) add(el, 'warning', 'text-size', `Text is ${t.size}px; use at least 12px so it stays readable.`);
    }
    const interactive = COMPONENTS[el.type].interactive || !!el.link;
    if (interactive && (el.w < minT || el.h < minT) && !['input', 'select'].includes(el.type)) add(el, 'error', 'target-size', `Tap target is ${el.w}×${el.h}px; ${doc.platform === 'mobile' || doc.platform === 'tablet' ? 'touch' : 'pointer'} targets should be at least ${minT}×${minT}px.`);
    if (['input', 'select'].includes(el.type) && el.h - (el.props.showLabel ? 22 : 0) < Math.min(minT, 40)) add(el, 'warning', 'target-size', 'The field is shorter than a comfortable tap target. Make it taller.');
    if (el.type === 'image' && !el.props.alt.trim()) add(el, 'error', 'alt-text', 'Image has no alt text. Describe it, or note that it is decorative.');
    if (el.type === 'button' && !el.props.label.trim() && !el.a11y.label.trim()) add(el, 'error', 'label', 'Icon-only button has no accessible label.');
    if (el.type === 'icon' && el.link && !el.a11y.label.trim()) add(el, 'error', 'label', 'Tappable icon has no accessible label.');
    if (['input', 'select'].includes(el.type) && !el.props.showLabel && !el.a11y.label.trim()) add(el, 'warning', 'label', 'Field has no visible label; placeholders disappear while typing. Show the label or add an accessible name.');
    if (el.link?.action === 'navigate' && (!el.link.target || !ids.has(el.link.target))) add(el, 'error', 'broken-link', 'This interaction opens a screen that does not exist. Choose a target.');
    if (el.link?.action === 'url' && !el.link.url) add(el, 'error', 'broken-link', 'This interaction has no web address.');
    if (el.x < 0 || el.x + el.w > frame.w + 0.5) add(el, 'warning', 'off-canvas', `Part of this element is outside the ${frame.w}px wide frame.`);
  });
  if (!els.some((e) => e.type === 'heading' || e.type === 'navbar')) add(null, 'warning', 'heading', 'The screen has no heading or top bar, so screen reader users cannot tell where they are.');
  return issues;
}
export const auditApp = (doc) => doc.screens.map((s) => ({ screenId: s.id, screen: s.name, issues: auditScreen(doc, s) }));

// ---------- templates ----------
const E = (type, x, y, w, h, props = {}, extra = {}) => ({ id: uid(), type, x, y, w, h, props: { ...defaultProps(type), ...props }, ...extra });

export function appTemplates() {
  const mobile = () => {
    const [signIn, home, detail, profile] = [uid('scr'), uid('scr'), uid('scr'), uid('scr')];
    const tabs = (active) => E('tabbar', 0, 780, 390, 64, { active, items: [{ label: 'Home', icon: 'home', target: home }, { label: 'Saved', icon: 'heart', target: null }, { label: 'Profile', icon: 'user', target: profile }] }, { constraint: { h: 'stretch', v: 'bottom' }, fixed: true, name: 'Tab bar' });
    return {
      platform: 'mobile', startScreenId: signIn,
      screens: [
        { id: signIn, name: 'Sign in', elements: [
          E('heading', 24, 140, 342, 44, { text: 'Welcome back', size: 30 }, { constraint: { h: 'stretch', v: 'top' } }),
          E('text', 24, 192, 342, 44, { text: 'Sign in to pick up where you left off.' }, { constraint: { h: 'stretch', v: 'top' } }),
          E('input', 24, 268, 342, 72, { label: 'Email', placeholder: 'you@example.com', kind: 'email' }, { constraint: { h: 'stretch', v: 'top' } }),
          E('input', 24, 356, 342, 72, { label: 'Password', placeholder: '••••••••', kind: 'password' }, { constraint: { h: 'stretch', v: 'top' } }),
          E('checkbox', 24, 440, 200, 44, { label: 'Remember me' }),
          E('button', 24, 504, 342, 52, { label: 'Sign in' }, { constraint: { h: 'stretch', v: 'top' }, link: { action: 'navigate', target: home, transition: 'fade' }, name: 'Sign in button' }),
          E('button', 24, 568, 342, 48, { label: 'Create an account', variant: 'ghost' }, { constraint: { h: 'stretch', v: 'top' } }),
        ] },
        { id: home, name: 'Home', elements: [
          E('navbar', 0, 44, 390, 56, { title: 'Discover', leading: 'menu', trailing: 'bell' }, { constraint: { h: 'stretch', v: 'top' } }),
          E('input', 16, 112, 358, 48, { label: 'Search', placeholder: 'Search', kind: 'search', showLabel: false }, { constraint: { h: 'stretch', v: 'top' }, a11y: { label: 'Search' } }),
          E('heading', 16, 180, 358, 30, { text: 'For you', size: 22 }),
          E('card', 16, 222, 358, 104, { title: 'Morning routine', text: 'Ten minutes to set up your day.' }, { constraint: { h: 'stretch', v: 'top' }, link: { action: 'navigate', target: detail, transition: 'push' }, name: 'Featured card' }),
          E('card', 16, 338, 358, 104, { title: 'Focus playlist', text: 'Low-key music for deep work.' }, { constraint: { h: 'stretch', v: 'top' }, link: { action: 'navigate', target: detail, transition: 'push' } }),
          E('card', 16, 454, 358, 104, { title: 'Evening wind-down', text: 'Breathing exercises before bed.' }, { constraint: { h: 'stretch', v: 'top' }, link: { action: 'navigate', target: detail, transition: 'push' } }),
          tabs(1),
        ] },
        { id: detail, name: 'Detail', elements: [
          E('navbar', 0, 44, 390, 56, { title: 'Morning routine', leading: 'back', trailing: 'heart' }, { constraint: { h: 'stretch', v: 'top' } }),
          E('image', 16, 112, 358, 220, { alt: 'Sunrise over a calm lake' }, { constraint: { h: 'stretch', v: 'top' } }),
          E('heading', 16, 348, 358, 36, { text: 'Morning routine', size: 26 }),
          E('text', 16, 392, 358, 72, { text: 'A short guided session: stretch, plan three priorities and start the day with intention.' }, { constraint: { h: 'stretch', v: 'top' } }),
          E('chip', 16, 480, 96, 44, { label: '10 min', selected: true }), E('chip', 120, 480, 110, 44, { label: 'Beginner' }),
          E('button', 16, 700, 358, 52, { label: 'Start session', icon: 'play' }, { constraint: { h: 'stretch', v: 'bottom' } }),
        ] },
        { id: profile, name: 'Profile', elements: [
          E('navbar', 0, 44, 390, 56, { title: 'Profile', leading: 'none', trailing: 'settings' }, { constraint: { h: 'stretch', v: 'top' } }),
          E('avatar', 155, 124, 80, 80, { initials: 'JD' }, { constraint: { h: 'center', v: 'top' } }),
          E('heading', 16, 216, 358, 32, { text: 'Jordan Doe', size: 22, align: 'center' }, { constraint: { h: 'stretch', v: 'top' } }),
          E('toggle', 16, 280, 358, 44, { label: 'Notifications', on: true }, { constraint: { h: 'stretch', v: 'top' } }),
          E('toggle', 16, 332, 358, 44, { label: 'Dark mode', on: false }, { constraint: { h: 'stretch', v: 'top' } }),
          E('divider', 16, 392, 358, 1),
          E('button', 16, 412, 358, 48, { label: 'Sign out', variant: 'outline' }, { constraint: { h: 'stretch', v: 'top' }, link: { action: 'navigate', target: signIn, transition: 'fade' } }),
          tabs(3),
        ] },
      ],
      journeys: [{ id: uid('jr'), name: 'Sign in and open a routine', steps: [signIn, home, detail] }],
    };
  };
  const dashboard = () => {
    const [overview, orders] = [uid('scr'), uid('scr')];
    const side = (active) => E('sidebar', 0, 0, 240, 900, { title: 'Northwind', active, items: [{ label: 'Overview', icon: 'chart', target: overview }, { label: 'Orders', icon: 'cart', target: orders }, { label: 'Customers', icon: 'user', target: null }, { label: 'Settings', icon: 'settings', target: null }] }, { name: 'Sidebar', fixed: true });
    return {
      platform: 'desktop', startScreenId: overview,
      screens: [
        { id: overview, name: 'Overview', elements: [
          side(1),
          E('heading', 280, 36, 600, 40, { text: 'Overview', size: 28 }),
          E('button', 1240, 34, 160, 44, { label: 'New report', icon: 'plus' }, { constraint: { h: 'right', v: 'top' } }),
          E('stat', 280, 100, 260, 110, { label: 'Revenue', value: '£48,210', delta: '+12%' }, { constraint: { h: 'scale', v: 'top' } }),
          E('stat', 560, 100, 260, 110, { label: 'Orders', value: '1,284', delta: '+4%' }, { constraint: { h: 'scale', v: 'top' } }),
          E('stat', 840, 100, 260, 110, { label: 'Refunds', value: '23', delta: '-2%' }, { constraint: { h: 'scale', v: 'top' } }),
          E('stat', 1120, 100, 280, 110, { label: 'Conversion', value: '3.4%', delta: '+0.3%' }, { constraint: { h: 'scale', v: 'top' } }),
          E('box', 280, 236, 1120, 300, { fill: 'background', border: true }, { constraint: { h: 'stretch', v: 'top' } }),
          E('chart', 304, 256, 1072, 260, { title: 'Revenue this month', values: '12, 15, 14, 18, 22, 19, 24, 27, 25, 30, 28, 33' }, { constraint: { h: 'stretch', v: 'top' } }),
          E('heading', 280, 568, 400, 30, { text: 'Recent orders', size: 20 }),
          E('table', 280, 610, 1120, 220, {}, { constraint: { h: 'stretch', v: 'top' }, link: { action: 'navigate', target: orders, transition: 'fade' } }),
        ] },
        { id: orders, name: 'Orders', elements: [
          side(2),
          E('heading', 280, 36, 600, 40, { text: 'Orders', size: 28 }),
          E('input', 280, 96, 360, 48, { label: 'Search orders', placeholder: 'Search orders', kind: 'search', showLabel: false }, { a11y: { label: 'Search orders' } }),
          E('chip', 660, 102, 70, 36, { label: 'All', selected: true }), E('chip', 740, 102, 80, 36, { label: 'Paid' }), E('chip', 830, 102, 96, 36, { label: 'Pending' }),
          E('table', 280, 168, 1120, 400, { rows: 'Order 1042, Paid, £120\nOrder 1043, Pending, £64\nOrder 1044, Refunded, £30\nOrder 1045, Paid, £210\nOrder 1046, Paid, £48\nOrder 1047, Pending, £99' }, { constraint: { h: 'stretch', v: 'top' } }),
        ] },
      ],
      journeys: [],
    };
  };
  const blank = (platform) => () => ({ platform, screens: [{ id: uid('scr'), name: 'Home', elements: [] }] });
  return [
    { id: 'mobile-app', name: 'Mobile app', description: 'Sign in, home feed, detail and profile with a tab bar and working prototype links.', build: mobile },
    { id: 'dashboard', name: 'SaaS dashboard', description: 'Desktop admin with sidebar navigation, stats, a chart and an orders table.', build: dashboard },
    { id: 'blank-mobile', name: 'Blank mobile', description: 'One empty phone screen.', build: blank('mobile') },
    { id: 'blank-tablet', name: 'Blank tablet', description: 'One empty tablet screen.', build: blank('tablet') },
    { id: 'blank-desktop', name: 'Blank desktop', description: 'One empty desktop window.', build: blank('desktop') },
    { id: 'blank-web', name: 'Blank web app', description: 'One empty browser window.', build: blank('web') },
  ];
}

export function newElement(type, doc, at = {}) {
  const def = COMPONENTS[type];
  const f = baseFrame(doc);
  const w = ['navbar', 'tabbar'].includes(type) ? f.w : Math.min(def.w, f.w - 32);
  const h = type === 'sidebar' ? f.h : def.h;
  const x = at.x ?? (['navbar', 'tabbar', 'sidebar'].includes(type) ? 0 : Math.round((f.w - w) / 2));
  const y = at.y ?? (type === 'tabbar' ? f.h - h : type === 'navbar' ? (doc.platform === 'mobile' ? 44 : 0) : type === 'sidebar' ? 0 : 120);
  return sanitizeElement({
    id: uid(), type, name: def.name, x, y, w, h, props: defaultProps(type),
    constraint: { h: ['navbar', 'tabbar', 'divider'].includes(type) || w >= f.w - 40 ? 'stretch' : 'left', v: type === 'tabbar' ? 'bottom' : 'top' },
    fixed: ['navbar', 'tabbar', 'sidebar'].includes(type) && type !== 'navbar' ? true : false,
  });
}

// ---------- generation ----------
export function screenGenerationPrompt({ brief, doc, appName, brand, screenName }) {
  const f = baseFrame(doc);
  const schema = Object.entries(COMPONENTS).filter(([k, d]) => !d.hidden && k !== 'image' && k !== 'avatar').map(([type, def]) => `- ${type}: ${Object.entries(def.props).filter(([, s]) => !['image', 'component'].includes(s.kind)).map(([k, s]) => (s.kind === 'list'
    ? `${k}: [{ ${Object.entries(s.of).map(([ik, x]) => `${ik}: ${x.kind === 'screen' ? 'screen name' : x.kind === 'icon' ? 'icon' : 'string'}`).join(', ')} }] (max ${s.max})`
    : `${k}: ${s.kind === 'select' ? s.options.map((o) => JSON.stringify(o)).join(' | ') : s.kind === 'toggle' ? 'boolean' : s.kind === 'number' ? `number ${s.min}-${s.max}` : s.kind === 'color' ? 'colour role' : s.kind === 'icon' ? 'icon' : 'string'}`)).join('; ')} (default size ${def.w}×${def.h})`).join('\n');
  return `Design one ${PLATFORMS[doc.platform].label.toLowerCase()} screen as JSON. The frame is ${f.w}px wide and ${f.h}px tall; positions are in px from the top left.

Brief from the designer:
${brief}

App: ${appName}${screenName ? `\nScreen to design: ${screenName}` : ''}
${brand ? `Brand: ${brand.name}. ${brand.visualStyle?.summary ?? ''}` : ''}
Other screens in the app (link to them by name): ${doc.screens.map((s) => s.name).join(', ')}

Components and their props:
${schema}
Colour roles: ${COLOR_ROLES.join(', ')}. Icons: ${Object.keys(ICONS).join(', ')}.
Each element: { "type", "name", "x", "y", "w", "h", "constraint": { "h": ${H_CONSTRAINTS.map((c) => `"${c}"`).join(' | ')}, "v": "top" | "bottom" }, "props": {...}, "a11y": { "label": "for icon-only controls" }, "link": { "action": "navigate", "target": "screen name", "transition": "push" | "fade" | "modal" } or null }

Rules:
- Use real layout: 16-24px side margins, consistent spacing in multiples of ${doc.tokens.spacing}px, no overlapping controls, everything inside the frame width.
- ${doc.platform === 'mobile' || doc.platform === 'tablet' ? 'Tap targets at least 44px tall. Use a navbar at y=44 and, if the app has sections, a tabbar pinned to the bottom (constraint v "bottom").' : 'Use a sidebar or top bar for navigation. Controls at least 32px tall.'}
- Full-width elements use constraint h "stretch". Write specific copy for the brief. No lorem ipsum, no invented statistics unless the brief gives them.

Reply with only this JSON object and nothing else:
{"name": "screen name", "background": "background", "elements": [ ... ]}`;
}

export function parseGeneratedScreen(text, doc) {
  const raw = String(text ?? '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The model did not return JSON.');
  let obj;
  try { obj = JSON.parse(raw.slice(start, end + 1)); } catch { throw new Error('The model returned malformed JSON.'); }
  const byName = (n) => doc.screens.find((s) => s.name.toLowerCase() === String(n ?? '').toLowerCase())?.id ?? null;
  const f = baseFrame(doc);
  const elements = (Array.isArray(obj.elements) ? obj.elements : []).filter((e) => COMPONENTS[e?.type] && e.type !== 'instance').map((e) => {
    const props = { ...(e.props ?? {}) };
    delete props.assetId;
    for (const [k, s] of Object.entries(COMPONENTS[e.type].props)) if (s.kind === 'list' && Array.isArray(props[k])) props[k] = props[k].map((it) => ({ ...it, target: byName(it?.target) }));
    return { ...e, props, id: undefined, link: e.link?.action === 'navigate' ? { ...e.link, target: byName(e.link.target) } : e.link?.action === 'back' ? e.link : null };
  });
  const screen = sanitizeScreen({ name: obj.name, background: obj.background, elements }, 0, f.h);
  if (screen.elements.length < 2) throw new Error('The generated screen had too few usable elements.');
  const bottom = Math.max(...screen.elements.map((e) => e.y + e.h));
  if (bottom > f.h) screen.height = Math.min(20000, bottom + 24);
  return screen;
}
