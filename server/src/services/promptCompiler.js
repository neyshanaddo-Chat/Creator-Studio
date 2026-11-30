import { PRESENTATIONS } from '../catalog/character.js';

const clean = (s) => String(s ?? '').trim();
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
export function identityAnchors(ch) {
  const a = ch.appearance ?? {};
  const markings = (a.markings ?? []).join(', ');
  const mods = (a.modifications ?? []).join(', ');
  const anchors = [
    a.age && `${a.age}`, a.build && `${a.build} build`, a.height && `${a.height}`,
    a.skin, a.faceShape && `${a.faceShape} face`, a.hairStyle && `${a.hairColour ?? ''} ${a.hairStyle} hair`.trim(),
    a.eyes && `${a.eyes} eyes`, markings, mods, a.notes,
  ].filter(Boolean);
  const outfit = (ch.clothing ?? []).map((g) => join([g.colour && `${g.colourName || g.colour}`, g.material, g.item, g.details && `(${g.details})`], ' '));
  const gear = (ch.equipment ?? []).map((e) => join([e.colour && `${e.colourName || e.colour}`, e.material, e.item, e.attachments && `with ${e.attachments}`, e.details && `(${e.details})`], ' '));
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
