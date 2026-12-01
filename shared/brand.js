/** One-paragraph brand description for AI prompts: name, visual summary and guidelines. */
export function brandBrief(brand, { guidelines = 500 } = {}) {
  if (!brand) return '';
  const vs = brand.visualStyle;
  const visual = typeof vs === 'string' ? vs : [vs?.summary, vs?.styleName ?? vs?.name].filter((x) => typeof x === 'string' && x.trim()).join('; ');
  return [
    `Brand: ${brand.name}.`,
    visual ? `Visual style: ${visual.slice(0, 300)}.` : '',
    brand.guidelines ? `Guidelines: ${String(brand.guidelines).slice(0, guidelines)}` : '',
  ].filter(Boolean).join(' ');
}
