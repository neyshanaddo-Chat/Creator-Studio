import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, fmtDate } from '../lib/api.js';
import { useApp, useLoad } from '../lib/store.jsx';
import { Empty, Spinner, ErrorNote } from '../components/ui.jsx';
import NewProjectModal, { CATEGORY_LABELS } from '../components/NewProjectModal.jsx';

export default function Projects() {
  const { setProjectId } = useApp();
  const nav = useNavigate();
  const [status, setStatus] = useState('active');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const { data, error } = useLoad(() => api.get('/projects', { status, q, limit: 100 }), [status, q]);

  const open = (p) => { setProjectId(p.id); nav(`/projects/${p.id}`); };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Projects</h1><p className="muted">A project can hold deliverables from any number of workspaces.</p></div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> Create project</button>
      </div>
      <div className="row wrap" style={{ marginBottom: 20 }}>
        <input className="input" style={{ maxWidth: 260 }} placeholder="Search projects" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={`chip ${status === 'active' ? 'on' : ''}`} onClick={() => setStatus('active')}>Active</button>
        <button className={`chip ${status === 'archived' ? 'on' : ''}`} onClick={() => setStatus('archived')}>Archived</button>
      </div>
      <ErrorNote error={error} />
      {!data ? <Spinner /> : data.items.length ? (
        <div className="grid auto-lg">
          {data.items.map((p) => (
            <button key={p.id} className="card hover stack" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => open(p)}>
              <div className="row between"><span className="pill">{CATEGORY_LABELS[p.category] ?? p.category}</span>{p.favorite && <Icon name="star" className="faint" />}</div>
              <h3>{p.name}</h3>
              <p className="muted small" style={{ minHeight: 36 }}>{p.description || 'No description'}</p>
              <div className="row wrap">{p.workspaces.map((w) => <span key={w} className="pill">{w}</span>)}</div>
              <span className="faint small">Edited {fmtDate(p.updatedAt)}</span>
            </button>
          ))}
        </div>
      ) : <Empty icon="projects" title={status === 'archived' ? 'No archived projects' : 'No projects yet'} action={status === 'active' && <button className="btn primary" onClick={() => setCreating(true)}>Create project</button>} />}
      {creating && <NewProjectModal onClose={() => setCreating(false)} onCreated={open} />}
    </div>
  );
}
