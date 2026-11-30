import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';

let providerCache = null;
export const loadProviders = async () => (providerCache ??= (await api.get('/providers')).providers);

/** Manual provider/model selection for a task, with capability filtering. Empty = automatic. */
export function ProviderSelect({ task, value, onChange }) {
  const [providers, setProviders] = useState(null);
  useEffect(() => { loadProviders().then(setProviders); }, []);
  if (!providers) return null;
  const options = providers.flatMap((p) => p.models.filter((m) => m.tasks.includes(task)).map((m) => ({ p, m })));
  return (
    <label className="field">Provider and model
      <select className="input" value={value?.providerId ? `${value.providerId}::${value.modelId}` : ''} onChange={(e) => { const [providerId, modelId] = e.target.value.split('::'); onChange(e.target.value ? { providerId, modelId } : {}); }}>
        <option value="">Automatic (first connected provider that supports this)</option>
        {options.map(({ p, m }) => <option key={`${p.id}${m.id}`} value={`${p.id}::${m.id}`}>{p.name} · {m.label}{p.configured ? '' : ' (not connected)'}</option>)}
      </select>
    </label>
  );
}

/** Shows the state of a running or finished generation with clear errors. */
export function GenerationStatus({ g, onRetry }) {
  if (!g) return null;
  if (g.status === 'pending' || g.status === 'processing') {
    return <div className="notice"><span className="spinner" /><div><strong>{g.status === 'pending' ? 'Queued' : 'Generating'}…</strong><div className="muted small">{g.provider} · {g.model}. You can keep working; results appear here when ready.</div></div></div>;
  }
  if (g.status === 'failed') {
    const notConfigured = g.error?.code === 'provider_not_configured';
    return (
      <div className={`notice ${notConfigured ? 'warn' : 'danger'}`} role="alert">
        <Icon name="alert" />
        <div className="stack tight">
          <strong>{notConfigured ? 'No AI provider connected' : 'Generation failed'}</strong>
          <span className="small">{g.error?.message}</span>
          {g.error?.action && <span className="small muted">{g.error.action}</span>}
          {!notConfigured && g.error?.retryable && onRetry && <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => onRetry(g)}>Retry</button>}
        </div>
      </div>
    );
  }
  if (g.status === 'completed') return <div className="notice"><Icon name="check" /><div className="small">Done. {g.outputAssetIds.length ? `${g.outputAssetIds.length} asset${g.outputAssetIds.length > 1 ? 's' : ''} saved to the project.` : 'Text ready.'}{g.cost?.amount != null ? ` Estimated cost $${g.cost.amount.toFixed(4)}.` : ''}</div></div>;
  return null;
}
