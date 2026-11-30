import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../lib/api.js';
import { useApp, useLoad } from '../lib/store.jsx';
import { Spinner, Field } from '../components/ui.jsx';

export default function Settings() {
  const { user, setUser, toast } = useApp();
  const providers = useLoad(() => api.get('/providers'), []);
  const [name, setName] = useState(user.name);
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('cs.theme') || 'dark'; } catch { return 'dark'; } });
  const [pw, setPw] = useState({ current: '', next: '' });

  const saveProfile = async (patch) => {
    try { const r = await api.patch('/me', patch); setUser(r.user); toast('Settings saved', 'ok'); } catch (e) { toast(e.message, 'error'); }
  };
  const applyTheme = (t) => { setTheme(t); document.documentElement.dataset.theme = t; try { localStorage.setItem('cs.theme', t); } catch { /* ignore */ } };
  const changePw = async () => {
    try { await api.post('/me/password', pw); toast('Password changed. Please sign in again.', 'ok'); setUser(null); } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="page">
      <div className="page-head"><div><h1>Settings</h1><p className="muted">Account, preferences and AI provider status.</p></div></div>
      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="card stack">
          <div className="panel-title">Profile</div>
          <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Email"><input className="input" value={user.email} disabled /></Field>
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={() => saveProfile({ name })}>Save profile</button></div>
          <div className="divider" />
          <div className="panel-title">Preferences</div>
          <div className="row wrap"><span className="muted" style={{ width: 120 }}>Theme</span>{['dark', 'light'].map((t) => <button key={t} className={`chip ${theme === t ? 'on' : ''}`} onClick={() => applyTheme(t)}>{t}</button>)}</div>
          <div className="row wrap"><span className="muted" style={{ width: 120 }}>Editing mode</span>{['simple', 'advanced'].map((m) => <button key={m} className={`chip ${user.preferences.mode === m ? 'on' : ''}`} onClick={() => saveProfile({ preferences: { mode: m } })}>{m}</button>)}</div>
          <p className="faint small">Simple mode keeps advanced controls collapsed in workspaces. Advanced mode opens them by default.</p>
          <div className="divider" />
          <div className="panel-title">Password</div>
          <div className="grid cols-2">
            <Field label="Current"><input className="input" type="password" value={pw.current} onChange={(e) => setPw((p) => ({ ...p, current: e.target.value }))} autoComplete="current-password" /></Field>
            <Field label="New (8+ characters)"><input className="input" type="password" value={pw.next} onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))} autoComplete="new-password" /></Field>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" disabled={!pw.current || pw.next.length < 8} onClick={changePw}>Change password</button></div>
        </section>

        <section className="card stack">
          <div className="panel-title">AI providers</div>
          <p className="muted small">Keys are read from the server environment only and are never sent to the browser. Add a key to the server's <span className="mono">.env</span> file and restart to activate a provider.</p>
          {!providers.data ? <Spinner /> : providers.data.providers.map((p) => (
            <details key={p.id} className="card adv" style={{ padding: 12 }}>
              <summary>
                <span style={{ flex: 1 }}>{p.name}</span>
                {p.configured ? <span className="pill ok"><Icon name="check" size={11} /> Connected</span> : <span className="pill warn">Needs {p.missing.join(', ')}</span>}
              </summary>
              <div className="stack" style={{ paddingTop: 8 }}>
                <a className="small" style={{ color: 'var(--accent)' }} href={p.docs} target="_blank" rel="noreferrer">Provider documentation</a>
                {p.models.map((m) => (
                  <dl key={m.id} className="kv small">
                    <dt>Model</dt><dd className="mono">{m.id}</dd>
                    <dt>Tasks</dt><dd>{m.tasks.join(', ')}</dd>
                    <dt>Inputs</dt><dd>{m.inputFormats?.join(', ')}</dd>
                    <dt>Outputs</dt><dd>{m.outputFormats?.join(', ')}</dd>
                    {m.resolution && <><dt>Resolution</dt><dd>{m.resolution.sizes?.join(', ') ?? m.resolution.aspectRatios?.join(', ')}{m.resolution.approx ? ` (${m.resolution.approx})` : ''}</dd></>}
                    {m.editing?.length > 0 && <><dt>Editing</dt><dd>{m.editing.join(', ')}</dd></>}
                    <dt>Pricing</dt><dd>{m.pricing}</dd>
                    <dt>Typical time</dt><dd>~{m.typicalSeconds}s</dd>
                    <dt>Requirements</dt><dd>{m.apiRequirements}</dd>
                    <dt>Licensing</dt><dd>{m.licensing}</dd>
                  </dl>
                ))}
              </div>
            </details>
          ))}
          {providers.data && (
            <>
              <div className="panel-title" style={{ marginTop: 8 }}>Usage</div>
              <p className="small muted">Estimated spend from completed generations: ${Number(providers.data.usage.estimatedSpendUsd ?? 0).toFixed(4)} (only providers that report usage are counted).</p>
              <table className="table"><tbody>{providers.data.usage.byProvider.map((r, i) => <tr key={i}><td>{r.provider ?? 'none'}</td><td>{r.status}</td><td>{r.count}</td></tr>)}</tbody></table>
            </>
          )}
          <div className="notice"><Icon name="lock" /><div className="small muted">Planned providers (video, music, voice, 3D) will be added through the same interface once their APIs are chosen and verified. Nothing is simulated in the meantime.</div></div>
        </section>
      </div>
    </div>
  );
}
