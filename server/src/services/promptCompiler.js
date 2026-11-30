import { PRESENTATIONS } from '../catalog/character.js';

const clean = (s) => String(s ?? '').trim();

const NAMED = {
  black: '#0d0d0d', charcoal: '#36393f', 'dark grey': '#555555', grey: '#8a8a8a', silver: '#c0c6cc', white: '#f7f7f7', cream: '#f3e9d2',
  beige: '#d8c3a5', sand: '#c2b280', tan: '#b5895b', brown: '#6b4423', 'dark brown': '#3b2a1e', rust: '#b7410e', 'burnt orange': '#cc5500',
  orange: '#ff7a1a', gold: '#d4af37', yellow: '#ffd400', olive: '#4b5320', 'army green': '#5b6236', green: '#2e8b57', 'acid green': '#a6ff00',
  teal: '#008080', 'ice blue': '#9fd8ef', 'electric blue': '#00a3ff', blue: '#1f5fbf', navy: '#14213d', purple: '#5b2a86', magenta: '#ff1fa6',
  pink: '#f4a6c0', crimson: '#b0172b', red: '#d62828', maroon: '#5c1a1b', gunmetal: '#53565a', bronze: '#8c6239',
};
/** Nearest human colour name for a HEX value, so prompts and sheets read naturally. */
export function colourName(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex ?? '')) return '';
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [r, g, b] = rgb(hex);
  let best = '', dist = Infinity;
  for (const [name, h] of Object.entries(NAMED)) {
    const [r2, g2, b2] = rgb(h);
    const d = 2 * (r - r2) ** 2 + 4 * (g - g2) ** 2 + 3 * (b - b2) ** 2;
    if (d < dist) { dist = d; best = name; }
  }
  return best;
}
const colourPhrase = (hex, forPrompt) => (hex ? (forPrompt ? `${colourName(hex)} (${hex})` : colourName(hex)) : '');
const join = (parts, sep = ', ') => parts.map(clean).filter(Boolean).join(sep);

/** Describes a palette as role: hex pairs so providers keep exact colours. */
export function describePalette(palette) {
  const c = palette?.colors ?? palette ?? {};
  const roles = ['primary', 'secondary', 'accent', 'neutral'].filter((r) => c[r]);
  return roles.length ? `colour palette: ${roles.map((r) => `${r} ${c[r]}`).join(', ')}${palette?.finish ? `, ${palette.finish} finish` : ''}` : '';
}

export function describeStyle(resolved) {
  if (!resolved) return '';
  const d = resolved.definition;
  return join([
    `art direction: ${resolved.name}`,
    d.visual, d.linework && `linework: ${d.linework}`, d.shading && `shading: ${d.shading}`,
    d.lighting && `lighting: ${d.lighting}`, d.colour && `colour treatment: ${d.colour}`,
    d.texture && `texture: ${d.texture}`, d.proportions && `proportions: ${d.proportions}`,
    d.materials && `materials: ${d.materials}`, d.background && `background: ${d.background}`,
  ].filter((x) => x && !/n\/a/.test(x)), '; ');
}

/** The character's fixed identity, in a stable order so regenerations stay recognisable. */
export function identityAnchors(ch, { forPrompt = true } = {}) {
  const a = ch.appearance ?? {};
  const markings = (a.markings ?? []).join(', ');
  const mods = (a.modifications ?? []).join(', ');
  const anchors = [
    a.age && `${a.age}`, a.build && `${a.build} build`, a.height && `${a.height}`,
    a.skin, a.faceShape && `${a.faceShape} face`, a.hairStyle && `${a.hairColour ?? ''} ${a.hairStyle} hair`.trim(),
    a.eyes && `${a.eyes} eyes`, markings, mods, a.notes,
  ].filter(Boolean);
  const outfit = (ch.clothing ?? []).map((g) => join([colourPhrase(g.colour, forPrompt), g.material, g.item, g.details && `(${g.details})`], ' '));
  const gear = (ch.equipment ?? []).map((e) => join([colourPhrase(e.colour, forPrompt), e.material, e.item, e.attachments && `with ${e.attachments}`, e.details && `(${e.details})`], ' '));
  return { body: anchors, outfit, gear, locked: ch.lockedFeatures ?? [] };
}

/**
 * Compiles a structured character + style + palette into a provider prompt.
 * Same character inputs always produce the same identity section; only style and framing change.
 */
export function compileCharacterPrompt(ch, { style, palette, presentation, extra } = {}) {
  const pres = { ...(ch.presentation ?? {}), ...(presentation ?? {}) };
  const layout = PRESENTATIONS.find((p) => p.id === pres.layout) ?? PRESENTATIONS[0];
  const { body, outfit, gear, locked } = identityAnchors(ch);
  const sections = [
    `Character illustration of ${ch.name}, ${ch.kind === 'world' ? 'a fictional world or environment' : `a ${ch.kind} character`}.`,
    ch.description && `Concept: ${clean(ch.description)}.`,
    body.length && `Appearance (keep exactly): ${body.join(', ')}.`,
    outfit.length && `Outfit (each piece must appear): ${outfit.join('; ')}.`,
    gear.length && `Equipment: ${gear.join('; ')}.`,
    locked.length && `Consistency anchors, do not change: ${locked.join('; ')}.`,
    `Framing: ${layout.framing}. Pose: ${pres.pose ?? 'standing relaxed'}. Expression: ${pres.expression ?? ch.appearance?.expression ?? 'neutral'}. Camera: ${pres.camera ?? 'eye level'}.`,
    describeStyle(style) && `${describeStyle(style)}.`,
    describePalette(palette) && `${describePalette(palette)}.`,
    extra && clean(extra),
    'Original character design. Do not depict existing copyrighted characters or imitate a specific living artist.',
  ].filter(Boolean);
  return {
    prompt: sections.join('\n'),
    negativePrompt: 'extra limbs, distorted hands, text artifacts, watermark, logo, signature, cropped head, inconsistent outfit',
    anchors: { body, outfit, gear, locked },
  };
}

/** Generic prompt for image studio and other workspaces. */
export function compileImagePrompt({ prompt, style, palette, brand, extra }) {
  return [
    clean(prompt),
    describeStyle(style) && `${describeStyle(style)}.`,
    describePalette(palette) && `${describePalette(palette)}.`,
    brand && `Brand: ${brand.name}. ${describePalette({ colors: brand.colors })}. ${brand.visualStyle?.summary ?? ''}`,
    extra && clean(extra),
  ].filter(Boolean).join('\n');
}
