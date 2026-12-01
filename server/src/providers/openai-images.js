import { ProviderError, httpFailure, wrapNetworkError } from './base.js';

const SIZES = { square: '1024x1024', portrait: '1024x1536', landscape: '1536x1024' };

/** OpenAI Images API. Docs: https://platform.openai.com/docs/api-reference/images */
export const openaiImages = {
  id: 'openai',
  name: 'OpenAI Images',
  docs: 'https://platform.openai.com/docs/guides/image-generation',
  envKeys: ['OPENAI_API_KEY'],
  // gpt-image-1 was shut down on 2026-10-23 (OpenAI deprecations page, checked 2026-11-30); the
  // image generation guide's examples use gpt-image-2.5-sunburst, and GPT-Image-2.6 Sunburst is
  // the newer model. Both take the same /v1/images/generations and /v1/images/edits requests.
  models: ['gpt-image-2.5-sunburst', 'gpt-image-2.6-sunburst'].map((id) => ({
    id,
    label: id === 'gpt-image-2.5-sunburst' ? 'GPT-Image-2.5 Sunburst' : 'GPT-Image-2.6 Sunburst',
    tasks: ['text-to-image', 'image-edit'],
    inputFormats: ['text', 'image/png', 'image/jpeg', 'image/webp'],
    outputFormats: ['image/png'],
    resolution: { sizes: Object.values(SIZES) },
    duration: null,
    editing: ['reference images (up to 16)', 'instruction-based edit'],
    pricing: 'Billed per token (text input, image input and image output). See https://openai.com/api/pricing',
    typicalSeconds: 30,
    apiRequirements: 'OPENAI_API_KEY with Images access.',
    licensing: 'Per OpenAI terms, you own the outputs you create, subject to their usage policies.',
  })),
  isConfigured: (env) => !!env.OPENAI_API_KEY,

  async run(req, { env, signal }) {
    const size = SIZES[req.aspect] ?? SIZES.square;
    const n = Math.min(Math.max(req.count ?? 1, 1), 4);
    const headers = { Authorization: `Bearer ${env.OPENAI_API_KEY}` };
    let res;
    try {
      if (req.task === 'image-edit' || req.referenceImages?.length) {
        if (!req.referenceImages?.length) throw new ProviderError('invalid_input', 'Image editing needs at least one reference image.');
        const form = new FormData();
        form.append('model', req.model || 'gpt-image-2.5-sunburst');
        form.append('prompt', req.prompt);
        form.append('size', size);
        form.append('n', String(n));
        req.referenceImages.slice(0, 16).forEach((img, i) => form.append('image[]', new Blob([img.buffer], { type: img.mime }), img.name || `reference-${i}.png`));
        res = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers, body: form, signal });
      } else {
        res = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, signal,
          body: JSON.stringify({ model: req.model || 'gpt-image-2.5-sunburst', prompt: req.prompt, size, n }),
        });
      }
    } catch (err) { throw wrapNetworkError(this.name, err); }
    if (!res.ok) throw await httpFailure(this.name, res);
    const body = await res.json();
    const images = (body.data ?? []).filter((d) => d.b64_json).map((d) => ({ buffer: Buffer.from(d.b64_json, 'base64'), mime: 'image/png' }));
    if (!images.length) throw new ProviderError('empty_result', 'OpenAI returned no images for this request.');
    return { images, usage: body.usage ?? null, cost: null };
  },
};
