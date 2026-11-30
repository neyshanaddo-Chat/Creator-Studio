import { ProviderError, httpFailure, wrapNetworkError } from './base.js';

/**
 * ElevenLabs audio: music (complete tracks), sound effects and voice (text to speech).
 * Request shapes follow the API reference, checked 2026-11-30:
 *   POST /v1/music                    https://elevenlabs.io/docs/api-reference/music/compose
 *   POST /v1/sound-generation         https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert
 *   POST /v1/text-to-speech/{voice}   https://elevenlabs.io/docs/api-reference/text-to-speech/convert
 * All three return binary audio in the requested output_format; MP3 44.1 kHz 128 kbps is
 * available on every plan, so it is used here.
 */
const BASE = 'https://api.elevenlabs.io';
const FORMAT = 'mp3_44100_128';
const common = {
  inputFormats: ['text'], outputFormats: ['audio/mpeg'], resolution: null, editing: [],
  pricing: 'Credit-based per character or per generated second, depending on plan. See https://elevenlabs.io/pricing',
  apiRequirements: 'ELEVENLABS_API_KEY',
};

export const elevenlabs = {
  id: 'elevenlabs',
  name: 'ElevenLabs',
  docs: 'https://elevenlabs.io/docs/api-reference',
  envKeys: ['ELEVENLABS_API_KEY'],
  models: [
    { ...common, id: 'music_v1', label: 'Eleven Music v1', tasks: ['music'], duration: { minSeconds: 3, maxSeconds: 600 }, typicalSeconds: 60, licensing: 'Commercial use of generated music depends on your ElevenLabs plan. Check the Eleven Music terms before publishing.' },
    { ...common, id: 'eleven_text_to_sound_v2', label: 'Sound effects v2', tasks: ['audio'], duration: { minSeconds: 0.5, maxSeconds: 30 }, typicalSeconds: 10, licensing: 'Per ElevenLabs terms for your plan.' },
    { ...common, id: 'eleven_multilingual_v2', label: 'Multilingual v2 (speech)', tasks: ['voice'], duration: null, typicalSeconds: 8, apiRequirements: 'ELEVENLABS_API_KEY and a voice id (ELEVENLABS_VOICE_ID or chosen per request)', licensing: 'Per ElevenLabs terms; only use voices you have the right to use.' },
  ],
  isConfigured: (env) => !!env.ELEVENLABS_API_KEY,

  async run(req, { env, signal }) {
    const o = req.options ?? {};
    let path, body;
    if (req.task === 'music') {
      path = '/v1/music';
      body = { prompt: req.prompt.slice(0, 4000), model_id: req.model || 'music_v1', force_instrumental: !!o.instrumental };
      if (o.durationSec) body.music_length_ms = Math.round(Math.min(600, Math.max(3, o.durationSec)) * 1000);
    } else if (req.task === 'audio') {
      path = '/v1/sound-generation';
      body = { text: req.prompt.slice(0, 1000), model_id: req.model || 'eleven_text_to_sound_v2', loop: !!o.loop };
      if (o.durationSec) body.duration_seconds = Math.min(30, Math.max(0.5, o.durationSec));
    } else if (req.task === 'voice') {
      const voice = o.voiceId || env.ELEVENLABS_VOICE_ID;
      if (!voice) throw new ProviderError('invalid_input', 'Choose a voice: set ELEVENLABS_VOICE_ID in the server environment or pass a voice id.');
      path = `/v1/text-to-speech/${encodeURIComponent(voice)}`;
      body = { text: req.prompt.slice(0, 5000), model_id: req.model || 'eleven_multilingual_v2' };
    } else throw new ProviderError('unsupported', `ElevenLabs does not support ${req.task} here.`);
    let res;
    try {
      res = await fetch(`${BASE}${path}?output_format=${FORMAT}`, { method: 'POST', headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' }, body: JSON.stringify(body), signal });
    } catch (err) { throw wrapNetworkError(this.name, err); }
    if (!res.ok) throw await httpFailure(this.name, res);
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length) throw new ProviderError('empty_result', 'ElevenLabs returned no audio.');
    return { audio: [{ buffer, mime: 'audio/mpeg' }], usage: { characters: req.task === 'voice' ? body.text.length : undefined, seconds: o.durationSec ?? null }, cost: null };
  },
};
