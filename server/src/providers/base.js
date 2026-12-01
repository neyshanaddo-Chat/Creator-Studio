/**
 * Common provider contract. Every provider module exports an object with:
 *   id, name, docs, envKeys[], models[] (capability profiles),
 *   isConfigured(env) -> boolean,
 *   run(request, { env, signal }) -> { images?: [{ buffer, mime }], audio?: [...], video?: [...], text?: string, usage?, cost? }
 *
 * request: { task, model, prompt, negativePrompt, aspect, count, referenceImages: [{ buffer, mime, name }], system, maxTokens, options }
 * options: task-specific settings such as { durationSec, instrumental, voiceId } for audio.
 * Providers throw ProviderError so failures reach the user with a clear, safe message.
 */
export class ProviderError extends Error {
  constructor(code, message, { retryable = false, status, details } = {}) {
    super(message);
    this.code = code;
    this.retryable = retryable;
    this.status = status;
    this.details = details;
  }
}

export const TASKS = ['text-to-image', 'image-edit', 'text', 'image-analysis', 'video', 'audio', 'music', 'voice', '3d', 'code'];

/** Maps an HTTP failure from a provider to a ProviderError. */
export async function httpFailure(providerName, res) {
  let detail = '';
  try {
    const body = await res.text();
    try {
      const j = JSON.parse(body);
      detail = j.error?.message || j.message || j.errors?.join?.('; ') || j.name || '';
    } catch { detail = body.slice(0, 300); }
  } catch { /* ignore */ }
  const s = res.status;
  if (s === 401 || s === 403) return new ProviderError('auth', `${providerName} rejected the API key. Check the key in the server configuration.`, { status: s, details: detail });
  if (s === 429) return new ProviderError('rate_limited', `${providerName} is rate limiting requests or the account is out of credit. Try again shortly.`, { retryable: true, status: s, details: detail });
  if (s === 400 || s === 422) {
    const policy = /safety|moderation|policy|content/i.test(detail);
    return new ProviderError(policy ? 'content_policy' : 'invalid_input', policy ? `${providerName} declined this prompt under its content policy. Adjust the description and try again.` : `${providerName} could not process the request: ${detail || 'invalid input'}`, { status: s, details: detail });
  }
  if (s === 402) return new ProviderError('billing', `${providerName} reports insufficient credit on the account.`, { status: s, details: detail });
  return new ProviderError('provider_error', `${providerName} returned an error (${s}). ${detail}`.trim(), { retryable: s >= 500, status: s, details: detail });
}

export function wrapNetworkError(providerName, err) {
  if (err instanceof ProviderError) return err;
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError') return new ProviderError('timeout', `${providerName} did not respond in time. The generation was stopped.`, { retryable: true });
  return new ProviderError('network', `Could not reach ${providerName}: ${err?.message ?? 'network error'}`, { retryable: true });
}
