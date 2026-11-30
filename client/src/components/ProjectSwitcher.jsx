import { useEffect, useState } from 'react';
import { useApp } from '../lib/store.jsx';
import { api } from '../lib/api.js';
import Icon from './Icon.jsx';
import NewProjectModal from './NewProjectModal.jsx';

/** Picks the project every workspace saves into. */
export default function ProjectSwitcher() {
  const { projectId, setProjectId, project } = useApp();
  const [projects, setProjects] = useState([]);
  const [creating, setCreating] = useState(false);

  const load = () => api.get('/projects', { limit: 100 }).then((r) => setProjects(r.items)).catch(() => {});
  useEffect(() => { load(); }, [projectId]);

  return (
    <div className="row" style={{ minWidth: 0 }}>
      <Icon name="projects" className="faint" />
      <select
        className="input" style={{ maxWidth: 280, height: 32 }} aria-label="Current project"
        value={projectId ?? ''} onChange={(e) => (e.target.value === '__new' ? setCreating(true) : setProjectId(e.target.value || null))}
      >
        <option value="">No project selected</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        {project && !projects.some((p) => p.id === project.id) && <option value={project.id}>{project.name}</option>}
        <option value="__new">+ New project…</option>
      </select>
      {creating && <NewProjectModal onClose={() => setCreating(false)} onCreated={(p) => { setCreating(false); setProjectId(p.id); load(); }} />}
    </div>
  );
}
