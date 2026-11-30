import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, fmtDate, fmtBytes } from '../lib/api.js';
import { useApp, useLoad } from '../lib/store.jsx';
import { AssetCard, Empty, Spinner, GenerationRow, ErrorNote } from '../components/ui.jsx';
import NewProjectModal, { CATEGORY_LABELS } from '../components/NewProjectModal.jsx';
import { WORKSPACE_NAV } from '../components/Layout.jsx';
import AssetDetail from '../components/AssetDetail.jsx';

export default function Dashboard() {
  const { user, setProjectId, catalog } = useApp();
  const nav = useNavigate();
  const { data, error, reload } = useLoad(() => api.get('/dashboard'), []);
  const [creating, setCreating] = useState(false);
  const [openAsset, setOpenAsset] = useState(null);

  if (error) return <div className="page"><ErrorNote error={error} /></div>;
  if (!data) return <div className="page"><Spinner /></div>;
  const connected = data.providers.filter((p) => p.configured);
  const statusOf = (id) => catalog?.workspaces.find((w) => w.id === id)?.status;
  const STATUS_TEXT = { available: 'Ready', 'identity-only': 'Brand identities', 'generation-only': 'Image generation', planned: 'Coming next' };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Good to see you, {user.name.split(' ')[0]}</h1>
          <p className="muted">Pick up a project or start something new.</p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> Create project</button>
      </div>

      {!connected.length && (
        <div className="notice warn section">
          <Icon name="alert" />
          <div className="stack tight">
            <strong>No AI providers are connected yet</strong>
            <span className="muted">Everything else works now. To turn on generation, add an API key on the server. <Link to="/settings" style={{ color: 'var(--accent)' }}>See what's needed</Link>.</span>
          </div>
        </div>
      )}

      <section className="section">
        <div className="section-head"><h2>Workspaces</h2></div>
        <div className="grid cols-4">
          {WORKSPACE_NAV.map((w) => (
            <Link key={w.id} to={`/studio/${w.id}`} className="hero-tile">
              <div className="row between"><span className="icon-wrap"><Icon name={w.icon} /></span><span className={`pill ${statusOf(w.id) === 'available' ? 'ok' : ''}`}>{STATUS_TEXT[statusOf(w.id)] ?? ''}</span></div>
              <h3>{w.label}</h3>
            </Link>
          ))}
        </div>
      </section>

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="section">
          <div className="section-head"><h2>Recent projects</h2><Link to="/projects" className="btn ghost sm">All projects</Link></div>
          {data.recentProjects.length ? (
            <div className="stack tight">
              {data.recentProjects.map((p) => (
                <button key={p.id} className="list-item card" onClick={() => { setProjectId(p.id); nav(`/projects/${p.id}`); }}>
                  <span className="icon-wrap" style={{ width: 36, height: 36, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--accent-soft)', color: 'var(--accent)' }}><Icon name="projects" /></span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{p.name}</div>
                    <div className="faint small">{CATEGORY_LABELS[p.category] ?? p.category} · {p.workspaces.length} workspace{p.workspaces.length === 1 ? '' : 's'} · edited {fmtDate(p.updatedAt)}</div>
                  </div>
                  <Icon name="chevron" className="faint" />
                </button>
              ))}
            </div>
          ) : <Empty icon="projects" title="No projects yet" action={<button className="btn primary" onClick={() => setCreating(true)}>Create your first project</button>}>Projects hold every character, brand, asset and export you make.</Empty>}
        </section>

        <section className="section">
          <div className="section-head"><h2>Generation history</h2></div>
          <div className="card">
            {data.generations.length ? data.generations.map((g) => <GenerationRow key={g.id} g={g} />) : <p className="muted">Generations from every workspace appear here with their status.</p>}
          </div>
        </section>
      </div>

      <section className="section">
        <div className="section-head"><h2>Recently edited assets</h2><Link to="/assets" className="btn ghost sm">Asset library</Link></div>
        {data.recentAssets.length ? <div className="grid auto">{data.recentAssets.map((a) => <AssetCard key={a.id} asset={a} onClick={() => setOpenAsset(a.id)} />)}</div>
          : <Empty icon="assets" title="No assets yet">Uploads and generated work from every workspace land in one shared library.</Empty>}
      </section>

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="section">
          <div className="section-head"><h2>Favourite assets</h2></div>
          {data.favouriteAssets.length ? <div className="grid auto">{data.favouriteAssets.map((a) => <AssetCard key={a.id} asset={a} onClick={() => setOpenAsset(a.id)} />)}</div>
            : <p className="muted">Star an asset to keep it here.</p>}
        </section>
        <section className="section">
          <div className="section-head"><h2>Saved templates</h2></div>
          <div className="stack tight">
            {data.templates.map((t) => (
              <Link key={t.id} to={`/studio/${t.workspace}?template=${t.id}`} className="list-item card">
                <Icon name={WORKSPACE_NAV.find((w) => w.id === t.workspace)?.icon} />
                <div style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{t.name}</div><div className="faint small">{t.description}</div></div>
                {t.builtIn ? <span className="pill">Built-in</span> : <span className="pill accent">Yours</span>}
              </Link>
            ))}
          </div>
          <div className="section-head" style={{ marginTop: 24 }}><h2>Recent exports</h2></div>
          <div className="card">
            {data.recentExports.length ? (
              <table className="table"><tbody>{data.recentExports.map((e) => (
                <tr key={e.id}><td>{e.name}</td><td className="faint">{e.format.toUpperCase()} · {fmtBytes(e.size)}</td><td className="faint">{fmtDate(e.createdAt)}</td><td><a className="btn sm" href={e.downloadUrl}><Icon name="download" size={14} /></a></td></tr>
              ))}</tbody></table>
            ) : <p className="muted">Exports you create are kept here so you can download them again.</p>}
          </div>
        </section>
      </div>

      {creating && <NewProjectModal onClose={() => setCreating(false)} onCreated={(p) => { setCreating(false); setProjectId(p.id); nav(`/projects/${p.id}`); }} />}
      {openAsset && <AssetDetail id={openAsset} onClose={() => { setOpenAsset(null); reload(); }} />}
    </div>
  );
}
