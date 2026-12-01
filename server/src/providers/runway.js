import { ProviderError, httpFailure, wrapNetworkError } from './base.js';

/**
 * Runway: video clips from text or from a first-frame image. Request shapes follow the API
 * reference at https://docs.dev.runwayml.com/api.md, checked 2026-11-30:
 *   POST /v1/text_to_video   { model, promptText (<= 1000), ratio, duration }
 *   POST /v1/image_to_video  { model, promptText, promptImage: [{ uri, position: 'first' }], ratio, duration }
 *   GET  /v1/tasks/{id}      status PENDING | THROTTLED | RUNNING | SUCCEEDED | FAILED | CANCELLED;
 *                            output: [url] (expires in 24-48 h, so the file is downloaded and stored)
 * Auth is a bearer key plus the required X-Runway-Version header. Output is H.264 MP4.
 * OpenAI's Sora video API and the Gemini API Veo 3.1 previews were both shut down in 2026, so
 * Veo 3.1 is reached through Runway here.
 */
const BASE = 'https://api.dev.runwayml.com';
const VERSION = '2024-11-06';
const POLL_MS = 5000; // the docs ask for no more than one poll every 5 seconds

const RATIOS = {
  'gen4.5': { text: { '16:9': '1280:720', '9:16': '720:1280' }, image: { '16:9': '1280:720', '9:16': '720:1280', '1:1': '960:960', '4:3': '1104:832', '3:4': '832:1104', '21:9': '1584:672' } },
  'veo3.1': { text: { '16:9': '1920:1080', '9:16': '1080:1920' }, image: { '16:9': '1920:1080', '9:16': '1080:1920' } },
  'veo3.1_fast': { text: { '16:9': '1280:720', '9:16': '720:1280' }, image: { '16:9': '1280:720', '9:16': '720:1280' } },
};
const DURATIONS = { 'gen4.5': { min: 2, max: 10 }, 'veo3.1': { list: [4, 6, 8] }, 'veo3.1_fast': { list: [4, 6, 8] } };
const common = {
  tasks: ['video'], inputFormats: ['text', 'image'], outputFormats: ['video/mp4'], editing: ['image-to-video'],
  pricing: 'Credits per second of video, by model. See https://docs.dev.runwayml.com/guides/pricing',
  apiRequirements: 'RUNWAY_API_KEY', licensing: 'Per Runway API terms for your account.',
};

export const runway = {
  id: 'runway',
  name: 'Runway',
  docs: 'https://docs.dev.runwayml.com/api.md',
  envKeys: ['RUNWAY_API_KEY'],
  models: [
    { ...common, id: 'gen4.5', label: 'Gen-4.5', resolution: '1280x720', aspects: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'], duration: { minSeconds: 2, maxSeconds: 10 }, typicalSeconds: 90, audio: false },
    { ...common, id: 'veo3.1', label: 'Veo 3.1 (with sound)', resolution: '1920x1080', aspects: ['16:9', '9:16'], duration: { allowed: [4, 6, 8] }, typicalSeconds: 120, audio: true },
    { ...common, id: 'veo3.1_fast', label: 'Veo 3.1 Fast (with sound)', resolution: '1280x720', aspects: ['16:9', '9:16'], duration: { allowed: [4, 6, 8] }, typicalSeconds: 60, audio: true },
  ],
  isConfigured: (env) => !!env.RUNWAY_API_KEY,

  async run(req, { env, signal }) {
    if (req.task !== 'video') throw new ProviderError('unsupported', `Runway does not support ${req.task} here.`);
    const model = RATIOS[req.model] ? req.model : 'gen4.5';
    const image = req.referenceImages?.[0];
    const mode = image ? 'image' : 'text';
    const aspect = req.aspect ?? '16:9';
    const ratio = RATIOS[model][mode][aspect];
    if (!ratio) throw new ProviderError('invalid_input', `${model} ${mode === 'image' ? 'image-to-video' : 'text-to-video'} supports ${Object.keys(RATIOS[model][mode]).join(', ')}, not ${aspect}.`);
    const d = DURATIONS[model];
    const want = Math.round(Number(req.options?.durationSec) || 5);
    const duration = d.list ? d.list.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)) : Math.min(d.max, Math.max(d.min, want));
    const promptText = String(req.prompt ?? '').slice(0, 1000);
    if (!promptText.trim() && !image) throw new ProviderError('invalid_input', 'Describe the shot.');
    const body = { model, ratio, duration, promptText };
    if (image) body.promptImage = [{ uri: `data:${image.mime};base64,${image.buffer.toString('base64')}`, position: 'first' }];
    const headers = { Authorization: `Bearer ${env.RUNWAY_API_KEY}`, 'X-Runway-Version': VERSION, 'Content-Type': 'application/json' };

    const call = async (path, init) => {
      let res;
      try { res = await fetch(`${BASE}${path}`, { ...init, headers, signal }); } catch (err) { throw wrapNetworkError(this.name, err); }
      if (!res.ok) throw await httpFailure(this.name, res);
      return res.json();
    };
    const task = await call(mode === 'image' ? '/v1/image_to_video' : '/v1/text_to_video', { method: 'POST', body: JSON.stringify(body) });
    if (!task.id) throw new ProviderError('provider_error', 'Runway did not return a task id.');
    let t;
    for (;;) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, this.pollMs ?? POLL_MS);
        signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason ?? new DOMException('Aborted', 'AbortError')); }, { once: true });
      }).catch((err) => { throw wrapNetworkError(this.name, err); });
      t = await call(`/v1/tasks/${encodeURIComponent(task.id)}`, { method: 'GET' });
      if (t.status === 'SUCCEEDED') break;
      if (t.status === 'FAILED' || t.status === 'CANCELLED') {
        const policy = /safety|moderation|policy|content/i.test(`${t.failureCode ?? ''} ${t.failure ?? ''}`);
        throw new ProviderError(policy ? 'content_policy' : 'provider_error', policy ? 'Runway declined this prompt under its content policy. Adjust the description and try again.' : `Runway could not generate the clip: ${t.failure || t.status.toLowerCase()}`, { retryable: !policy, details: t.failureCode });
      }
    }
    const url = t.output?.[0];
    if (!url) throw new ProviderError('empty_result', 'Runway returned no video.');
    let res;
    try { res = await fetch(url, { signal }); } catch (err) { throw wrapNetworkError(this.name, err); }
    if (!res.ok) throw new ProviderError('provider_error', `Could not download the Runway video (${res.status}).`, { retryable: true });
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length) throw new ProviderError('empty_result', 'Runway returned an empty video.');
    return { video: [{ buffer, mime: 'video/mp4' }], usage: { seconds: duration }, cost: t.cost?.credits != null ? { amount: null, currency: 'credits', credits: t.cost.credits } : null, model };
  },
};
