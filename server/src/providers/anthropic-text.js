import Anthropic from '@anthropic-ai/sdk';
import { ProviderError, wrapNetworkError } from './base.js';

// Per-million-token list prices used to estimate cost; verify at https://www.anthropic.com/pricing
const PRICES = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] };

/** Anthropic Claude for text tasks (backstories, briefs, copy). Uses the official SDK. */
export const anthropicText = {
  id: 'anthropic',
  name: 'Anthropic Claude',
  docs: 'https://platform.claude.com/docs/en/api/messages',
  envKeys: ['ANTHROPIC_API_KEY'],
  models: Object.keys(PRICES).map((id) => ({
    id, label: id, tasks: ['text', 'image-analysis'], inputFormats: ['text', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'],
    outputFormats: ['text'], resolution: null, duration: null, editing: [],
    pricing: `$${PRICES[id][0]} / $${PRICES[id][1]} per million input/output tokens`, typicalSeconds: 15,
    apiRequirements: 'ANTHROPIC_API_KEY', licensing: 'Per Anthropic commercial terms; you own outputs.',
  })),
  isConfigured: (env) => !!env.ANTHROPIC_API_KEY,

  async run(req, { env, signal }) {
    const model = req.model || env.ANTHROPIC_MODEL || 'claude-opus-5-5';
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1 });
    const content = [];
    for (const img of req.referenceImages ?? []) {
      content.push({ type: 'image', source: { type: 'base64', media_type: img.mime, data: img.buffer.toString('base64') } });
    }
    content.push({ type: 'text', text: req.prompt });
    let response;
    try {
      response = await client.beta.messages.create({
        model,
        max_tokens: req.maxTokens ?? 4000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: req.system,
        messages: [{ role: 'user', content }],
      }, { signal });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) throw new ProviderError('auth', 'Anthropic rejected the API key.', { status: err.status });
      if (err instanceof Anthropic.RateLimitError) throw new ProviderError('rate_limited', 'Anthropic is rate limiting requests. Try again shortly.', { retryable: true, status: 429 });
      if (err instanceof Anthropic.BadRequestError) throw new ProviderError('invalid_input', `Anthropic could not process the request: ${err.message}`, { status: 400 });
      if (err instanceof Anthropic.APIConnectionError) throw wrapNetworkError(this.name, err.cause ?? err);
      if (err instanceof Anthropic.APIError) throw new ProviderError('provider_error', `Anthropic returned an error (${err.status}).`, { retryable: (err.status ?? 0) >= 500, status: err.status });
      throw wrapNetworkError(this.name, err);
    }
    if (response.stop_reason === 'refusal') throw new ProviderError('content_policy', 'Claude declined this request. Adjust the description and try again.');
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (!text) throw new ProviderError('empty_result', 'Claude returned no text.');
    const used = response.model ?? model;
    const price = PRICES[used] ?? PRICES[model];
    const u = response.usage ?? {};
    const cost = price ? { amount: +(((u.input_tokens ?? 0) * price[0] + (u.output_tokens ?? 0) * price[1]) / 1e6).toFixed(6), currency: 'USD', basis: 'estimated from list price' } : null;
    return { text, usage: u, cost, model: used };
  },
};
