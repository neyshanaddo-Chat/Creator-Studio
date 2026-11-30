import { useState } from 'react';
import { Modal, Field, ErrorNote } from './ui.jsx';
import { api } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { WORKSPACE_NAV } from './Layout.jsx';

const CATEGORY_LABELS = {
  general: 'General', 'character-franchise': 'Character franchise', 'business-brand': 'Business brand', 'game-concept': 'Game concept',
  'music-release': 'Music release', campaign: 'Marketing campaign', website: 'Website', app: 'Application', film: 'Film or video',
};

export default function NewProjectModal({ onClose, onCreated, initialWorkspace }) {
  const { toast } = useApp();
  const [form, setForm] = useState({ name: '', description: '', category: 'general', workspaces: initialWorkspace ? [initialWorkspace] : [], goal: '', audience: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleWs = (id) => setForm((f) => ({ ...f, workspaces: f.workspaces.includes(id) ? f.workspaces.filter((x) => x !== id) : [...f.workspaces, id] }));

  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true); setError(null);
    try {
      const p = await api.post('/projects', { name: form.name, description: form.description, category: form.category, workspaces: form.workspaces, brief: { goal: form.goal, audience: form.audience } });
      toast(`Project “${p.name}” created`, 'ok');
      onCreated(p);
    } catch (err) { setError(err); setBusy(false); }
  };

  return (
    <Modal title="New project" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit} disabled={busy || !form.name.trim()}>Create project</button></>}>
      <form className="stack" onSubmit={submit}>
        <ErrorNote error={error} />
        <Field label="Name"><input className="input" value={form.name} onChange={set('name')} placeholder="e.g. Nightfall franchise" required maxLength={120} /></Field>
        <Field label="Description"><textarea className="input" value={form.description} onChange={set('description')} placeholder="What are you making?" /></Field>
        <Field label="Category">
          <select className="input" value={form.category} onChange={set('category')}>{Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        <div className="field">Workspaces
          <div className="row wrap">{WORKSPACE_NAV.map((w) => <button type="button" key={w.id} className={`chip ${form.workspaces.includes(w.id) ? 'on' : ''}`} onClick={() => toggleWs(w.id)}>{w.label}</button>)}</div>
        </div>
        <details className="adv"><summary>Creative brief</summary>
          <div className="stack" style={{ paddingTop: 8 }}>
            <Field label="Goal"><input className="input" value={form.goal} onChange={set('goal')} placeholder="What should this project achieve?" /></Field>
            <Field label="Audience"><input className="input" value={form.audience} onChange={set('audience')} placeholder="Who is it for?" /></Field>
          </div>
        </details>
      </form>
    </Modal>
  );
}

export { CATEGORY_LABELS };
