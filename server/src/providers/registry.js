import { AppError } from '../lib/util.js';
import { openaiImages } from './openai-images.js';
import { stability } from './stability.js';
import { anthropicText } from './anthropic-text.js';
import { elevenlabs } from './elevenlabs.js';
import { runway } from './runway.js';

/**
 * Capability-based provider registry. Workspaces ask for a task (e.g. text-to-image);
 * the registry picks a configured provider whose model profile supports it, or honours
 * a manual provider/model choice after checking the profile.
 */
export function createRegistry(env, providers = [openaiImages, stability, anthropicText, elevenlabs, runway]) {
  const list = [...providers];

  const profiles = () => list.map((p) => ({
    id: p.id, name: p.name, docs: p.docs, configured: p.isConfigured(env),
    missing: p.envKeys.filter((k) => !env[k]), envKeys: p.envKeys, models: p.models,
  }));

  return {
    register(p) { list.unshift(p); },
    profiles,
    get(id) { return list.find((p) => p.id === id); },
    /** Returns { provider, model } or throws an AppError explaining what is needed. */
    select(task, { providerId, modelId } = {}) {
      if (providerId) {
        const p = list.find((x) => x.id === providerId);
        if (!p) throw new AppError(400, 'unknown_provider', `Unknown provider "${providerId}".`);
        const model = modelId ? p.models.find((m) => m.id === modelId) : p.models.find((m) => m.tasks.includes(task));
        if (!model) throw new AppError(400, 'unknown_model', `${p.name} has no model "${modelId ?? ''}" for ${task}.`);
        if (!model.tasks.includes(task)) throw new AppError(400, 'unsupported_task', `${p.name} ${model.label} does not support ${task}.`);
        if (!p.isConfigured(env)) throw notConfigured(task, [p]);
        return { provider: p, model };
      }
      const capable = list.filter((p) => p.models.some((m) => m.tasks.includes(task)));
      const ready = capable.find((p) => p.isConfigured(env));
      if (!ready) throw notConfigured(task, capable);
      return { provider: ready, model: ready.models.find((m) => m.tasks.includes(task)) };
    },
  };
}

function notConfigured(task, candidates) {
  const options = candidates.map((p) => `${p.name} (${p.envKeys.join(', ')})`).join(' or ');
  return new AppError(503, 'provider_not_configured',
    candidates.length
      ? `No AI provider is connected for ${task}. Add ${options} to the server environment to activate it.`
      : `No provider in this build supports ${task} yet.`,
    { action: candidates.length ? `Set ${candidates[0].envKeys[0]} in the server .env file and restart the server.` : 'This capability is planned for a later phase.' });
}
