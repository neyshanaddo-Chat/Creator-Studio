import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { useApp } from '../lib/store.jsx';
import { api } from '../lib/api.js';
import ProjectSwitcher from './ProjectSwitcher.jsx';

export const WORKSPACE_NAV = [
  { id: 'character', label: 'Character Design', icon: 'character' },
  { id: 'graphic', label: 'Graphic Design', icon: 'graphic' },
  { id: 'website', label: 'Website Design', icon: 'website' },
  { id: 'app', label: 'App Design', icon: 'app' },
  { id: 'music', label: 'Music Studio', icon: 'music' },
  { id: 'video', label: 'Video Studio', icon: 'video' },
  { id: 'image', label: 'Image Studio', icon: 'image' },
  { id: 'marketing', label: 'Marketing Studio', icon: 'marketing' },
  { id: 'game', label: 'Game Studio', icon: 'game' },
];

const STATUS_PILL = { available: null, 'identity-only': 'Brands', 'generation-only': 'Generate', planned: 'Soon' };

export default function Layout({ children }) {
  const { user, setUser, toasts, catalog } = useApp();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => setOpen(false), [loc.pathname]);

  const status = (id) => catalog?.workspaces.find((w) => w.id === id)?.status;
  const logout = async () => { await api.post('/auth/logout'); setUser(null); nav('/'); };

  return (
    <div className={`shell ${open ? 'nav-open' : ''}`}>
      <nav className="sidebar" aria-label="Main navigation">
        <div className="brand"><span className="brand-mark" aria-hidden /> Creative Studio</div>
        <NavLink end to="/" className="nav-link"><Icon name="dashboard" /> Dashboard</NavLink>
        <div className="nav-label">Workspaces</div>
        {WORKSPACE_NAV.map((w) => (
          <NavLink key={w.id} to={`/studio/${w.id}`} className="nav-link">
            <Icon name={w.icon} /> {w.label}
            {STATUS_PILL[status(w.id)] && <span className="pill">{STATUS_PILL[status(w.id)]}</span>}
          </NavLink>
        ))}
        <div className="nav-label">Library</div>
        <NavLink to="/projects" className="nav-link"><Icon name="projects" /> Projects</NavLink>
        <NavLink to="/assets" className="nav-link"><Icon name="assets" /> Asset Library</NavLink>
        <NavLink to="/styles" className="nav-link"><Icon name="styles" /> Style Library</NavLink>
        <NavLink to="/settings" className="nav-link"><Icon name="settings" /> Settings</NavLink>
        <div className="sidebar-foot">
          <div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name}</div>
            <div className="faint small" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.email}</div>
          </div>
          <button className="btn ghost sm icon-only" onClick={logout} aria-label="Sign out" title="Sign out"><Icon name="logout" /></button>
        </div>
      </nav>
      <div className="main">
        <header className="topbar">
          <button className="btn ghost icon-only menu-btn" onClick={() => setOpen((o) => !o)} aria-label="Open navigation"><Icon name="menu" /></button>
          <ProjectSwitcher />
          <div className="spacer" />
        </header>
        {open && <div className="modal-back" style={{ zIndex: 30, background: 'rgba(0,0,0,.4)' }} onClick={() => setOpen(false)} />}
        {children}
      </div>
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.message}</div>)}
      </div>
    </div>
  );
}
