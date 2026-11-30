import { useState } from 'react';
import Icon from './Icon.jsx';
import { useApp } from '../lib/store.jsx';
import NewProjectModal from './NewProjectModal.jsx';

/** Workspaces save into a project; this prompts the user to pick or create one. */
export default function NeedProject({ workspace, title }) {
  const { setProjectId } = useApp();
  const [creating, setCreating] = useState(false);
  return (
    <div className="page">
      <div className="empty" style={{ maxWidth: 560, margin: '60px auto' }}>
        <Icon name="projects" size={28} />
        <h2>{title}</h2>
        <p className="muted">Choose a project in the bar above, or create one. Everything you make here is saved into that project and its shared asset library.</p>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> New project</button>
      </div>
      {creating && <NewProjectModal initialWorkspace={workspace} onClose={() => setCreating(false)} onCreated={(p) => { setCreating(false); setProjectId(p.id); }} />}
    </div>
  );
}
