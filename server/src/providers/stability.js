import { ProviderError, httpFailure, wrapNetworkError } from './base.js';

const ASPECTS = { square: '1:1', portrait: '2:3', landscape: '3:2', wide: '16:9', tall: '9:16' };
const ENDPOINTS = { 'stable-image-core': 'core', 'stable-image-ultra': 'ultra' };

/** Stability AI Stable Image API. Docs: https://platform.stability.ai/docs/api-reference */
export const stability = {
  id: 'stability',
  name: 'Stability AI',
  docs: 'https://platform.stability.ai/docs/api-reference#tag/Generate',
  envKeys: ['STABILITY_API_KEY'],
  models: [
    {
      id: 'stable-image-core', label: 'Stable Image Core', tasks: ['text-to-image'],
      inputFormats: ['text'], outputFormats: ['image/png'], resolution: { aspectRatios: Object.values(ASPECTS), approx: '1.5 megapixels' },
      duration: null, editing: ['negative prompt'], pricing: 'Credit-based per image. See https://platform.stability.ai/pricing',
      typicalSeconds: 10, apiRequirements: 'STABILITY_API_KEY', licensing: 'Stability AI community or enterprise licence terms apply.',
    },
    {
      id: 'stable-image-ultra', label: 'Stable Image Ultra', tasks: ['text-to-image'],
      inputFormats: ['text'], outputFormats: ['image/png'], resolution: { aspectRatios: Object.values(ASPECTS), approx: '1 megapixel, highest quality' },
      duration: null, editing: ['negative prompt'], pricing: 'Credit-based per image (higher than Core). See https://platform.stability.ai/pricing',
      typicalSeconds: 20, apiRequirements: 'STABILITY_API_KEY', licensing: 'Stability AI community or enterprise licence terms apply.',
    },
  ],
  isConfigured: (env) => !!env.STABILITY_API_KEY,

  async run(req, { env, signal }) {
    if (req.task !== 'text-to-image') throw new ProviderError('unsupported', 'This Stability model only supports text-to-image here.');
    const endpoint = ENDPOINTS[req.model] ?? 'core';
    const count = Math.min(Math.max(req.count ?? 1, 1), 4);
    const images = [];
    for (let i = 0; i < count; i++) {
      const form = new FormData();
      form.append('prompt', req.prompt.slice(0, 10000));
      if (req.negativePrompt) form.append('negative_prompt', req.negativePrompt.slice(0, 10000));
      form.append('aspect_ratio', ASPECTS[req.aspect] ?? '1:1');
      form.append('output_format', 'png');
      let res;
      try {
        res = await fetch(`https://api.stability.ai/v2beta/stable-image/generate/${endpoint}`, {
          method: 'POST', headers: { Authorization: `Bearer ${env.STABILITY_API_KEY}`, Accept: 'image/*' }, body: form, signal,
        });
      } catch (err) { throw wrapNetworkError(this.name, err); }
      if (!res.ok) throw await httpFailure(this.name, res);
      images.push({ buffer: Buffer.from(await res.arrayBuffer()), mime: 'image/png' });
    }
    return { images, usage: { images: count }, cost: null };
  },
};
