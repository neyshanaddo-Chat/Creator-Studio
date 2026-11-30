import { useState } from 'react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { Field, ErrorNote } from '../components/ui.jsx';

export default function Login() {
  const { setUser } = useApp();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ email: '', name: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = mode === 'login'
        ? await api.post('/auth/login', { email: form.email, password: form.password })
        : await api.post('/auth/register', form);
      setUser(r.user);
    } catch (err) { setError(err); setBusy(false); }
  };

  return (
    <div className="auth-wrap">
      <form className="card auth-card stack" onSubmit={submit} style={{ padding: 28 }}>
        <div className="brand" style={{ padding: 0 }}><span className="brand-mark" aria-hidden /> Creative Studio</div>
        <div>
          <h1>{mode === 'login' ? 'Welcome back' : 'Create your studio'}</h1>
          <p className="muted" style={{ marginTop: 6 }}>One environment for characters, brands, sites, music, video and campaigns.</p>
        </div>
        <ErrorNote error={error} />
        {mode === 'register' && <Field label="Name"><input className="input" value={form.name} onChange={set('name')} required autoComplete="name" /></Field>}
        <Field label="Email"><input className="input" type="email" value={form.email} onChange={set('email')} required autoComplete="email" /></Field>
        <Field label="Password" hint={mode === 'register' ? 'At least 8 characters.' : undefined}>
          <input className="input" type="password" value={form.password} onChange={set('password')} required minLength={mode === 'register' ? 8 : undefined} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        </Field>
        <button className="btn primary" disabled={busy}>{mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <button type="button" className="btn ghost" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null); }}>
          {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in'}
        </button>
      </form>
    </div>
  );
}
