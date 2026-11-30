import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, fmtDate, fmtBytes, downloadUrl } from '../lib/api.js';
import { useApp, useLoad } from '../lib/store.jsx';
import { AssetCard, Spinner, ErrorNote, GenerationRow, Field, Empty } from '../components/ui.jsx';
import { CATEGORY_LABELS } from '../components/NewProjectModal.jsx';
import { WORKSPACE_NAV } from '../components/Layout.jsx';
import AssetDetail from '../components/AssetDetail.jsx';

function Diff({ changes }) {
  return (
    <table className="table"><tbody>{changes.map((c) => (
      <tr key={c.path}><td className="mono">{c.path}</td><td><span className="diff-from">{JSON.stringify(c.from)}</span></td><td><span className="diff-to">{JSON.stringify(c.to)}</span></td></tr>
    ))}</tbody></table>
  );
}

export default function ProjectDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { setProjectId, toast, refreshProject } = useApp();
  const { data: p, error, reload, setData } = useLoad(() => api.get(`/projects/${id}`), [id]);
  const assets = useLoad(() => api.get('/assets', { projectId: id, limit: 24 }), [id]);
  const versions = useLoad(() => api.get(`/projects/${id}/versions`), [id]);
  const [tab, setTab] = useState('overview');
  const [form, setForm] = useState(null);
  const [diff, setDiff] = useState(null);
  const [openAsset, setOpenAsset] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setProjectId(id); }, [id, setProjectId]);
  useEffect(() => { if (p) setForm({ name: p.name, description: p.description, category: p.category, goal: p.brief.goal ?? '', audience: p.brief.audience ?? '', tone: p.brief.tone ?? '', deliverables: p.brief.deliverables ?? '' }); }, [p]);

  if (error) return <div className="page"><ErrorNote error={error} /></div>;
  if (!p || !form) return <div className="page"><Spinner /></div>;

  const save = async () => {
    try {
      const u = await api.patch(`/projects/${id}`, { name: form.name, description: form.description, category: form.category, brief: { goal: form.goal, audience: form.audience, tone: form.tone, deliverables: form.deliverables } });
      setData((d) => ({ ...d, ...u })); versions.reload(); refreshProject(); toast('Project saved; a version was recorded', 'ok');
    } catch (e) { toast(e.message, 'error'); }
  };
  const duplicate = async () => {
    setBusy(true);
    try { const c = await api.post(`/projects/${id}/duplicate`); toast('Project duplicated with its characters, brands and assets', 'ok'); nav(`/projects/${c.id}`); } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  const exportZip = async () => {
    setBusy(true);
    try { const e = await api.post(`/projects/${id}/export`); downloadUrl(e.downloadUrl, e.name); toast(`Exported ${e.name} (${fmtBytes(e.size)})`, 'ok'); reload(); } catch (e) { toast(e.message, 'error'); }
    setBusy(false);
  };
  const toggleArchive = async () => { const u = await api.patch(`/projects/${id}`, { status: p.status === 'active' ? 'archived' : 'active' }); setData((d) => ({ ...d, ...u })); };
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="row"><span className="pill">{CATEGORY_LABELS[p.category] ?? p.category}</span>{p.status === 'archived' && <span className="pill warn">Archived</span>}</div>
          <h1 style={{ marginTop: 8 }}>{p.name}</h1>
          <p className="muted">{p.description || 'No description yet.'}</p>
        </div>
        <div className="row wrap">
          <button className="btn" onClick={duplicate} disabled={busy}><Icon name="copy" /> Duplicate</button>
          <button className="btn" onClick={exportZip} disabled={busy}><Icon name="download" /> Export project</button>
          <button className="btn ghost" onClick={toggleArchive}>{p.status === 'active' ? 'Archive' : 'Unarchive'}</button>
        </div>
      </div>

      <div className="tabs">
        {['overview', 'brief', 'assets', 'history'].map((t) => <button key={t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>{{ overview: 'Overview', brief: 'Brief & details', assets: `Assets (${p.assetCount})`, history: 'Versions & exports' }[t]}</button>)}
      </div>

      {tab === 'overview' && (
        <div className="stack" style={{ gap: 28 }}>
          <section>
            <div className="section-head"><h2>Workspaces</h2></div>
            <div className="grid cols-4">
              {WORKSPACE_NAV.map((w) => (
                <Link key={w.id} to={`/studio/${w.id}`} className="hero-tile" style={p.workspaces.includes(w.id) ? { borderColor: 'var(--accent)' } : undefined}>
                  <div className="row between"><span className="icon-wrap"><Icon name={w.icon} /></span>{p.workspaces.includes(w.id) && <span className="pill accent">In use</span>}</div>
                  <h3>{w.label}</h3>
                </Link>
              ))}
            </div>
          </section>
          <div className="grid cols-2" style={{ alignItems: 'start' }}>
            <section>
              <div className="section-head"><h2>Characters</h2><Link className="btn sm" to="/studio/character"><Icon name="plus" size={14} /> New</Link></div>
              {p.characters.length ? <div className="stack tight">{p.characters.map((c) => (
                <Link key={c.id} to={`/studio/character/${c.id}`} className="list-item card"><Icon name="character" /><div style={{ flex: 1 }}><strong>{c.name}</strong><div className="faint small">{c.kind} · identity v{c.currentVersion}</div></div><Icon name="chevron" className="faint" /></Link>
              ))}</div> : <p className="muted">No characters yet.</p>}
              <div className="section-head" style={{ marginTop: 20 }}><h2>Brands</h2><Link className="btn sm" to="/studio/graphic"><Icon name="plus" size={14} /> New</Link></div>
              {p.brands.length ? <div className="stack tight">{p.brands.map((b) => (
                <Link key={b.id} to={`/studio/graphic?brand=${b.id}`} className="list-item card"><div className="swatches">{Object.values(b.colors).filter((x) => typeof x === 'string').slice(0, 4).map((c, i) => <span key={i} className="swatch" style={{ background: c }} />)}</div><strong style={{ flex: 1 }}>{b.name}</strong><Icon name="chevron" className="faint" /></Link>
              ))}</div> : <p className="muted">No brand identities yet.</p>}
            </section>
            <section>
              <div className="section-head"><h2>Generation history</h2></div>
              <div className="card">{p.generations.length ? p.generations.map((g) => <GenerationRow key={g.id} g={g} />) : <p className="muted">No generations in this project yet.</p>}</div>
            </section>
          </div>
        </div>
      )}

      {tab === 'brief' && (
        <div className="card stack" style={{ maxWidth: 760 }}>
          <Field label="Name"><input className="input" value={form.name} onChange={set('name')} /></Field>
          <Field label="Description"><textarea className="input" value={form.description} onChange={set('description')} /></Field>
          <Field label="Category"><select className="input" value={form.category} onChange={set('category')}>{Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <div className="panel-title" style={{ marginTop: 8 }}>Creative brief</div>
          <Field label="Goal"><textarea className="input" value={form.goal} onChange={set('goal')} /></Field>
          <div className="grid cols-2"><Field label="Audience"><input className="input" value={form.audience} onChange={set('audience')} /></Field><Field label="Tone"><input className="input" value={form.tone} onChange={set('tone')} placeholder="e.g. bold, playful, gritty" /></Field></div>
          <Field label="Deliverables"><textarea className="input" value={form.deliverables} onChange={set('deliverables')} placeholder="Poster, logo, theme music, landing page…" /></Field>
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary" onClick={save}>Save project</button></div>
          <dl className="kv faint"><dt>Project ID</dt><dd className="mono">{p.id}</dd><dt>Created</dt><dd>{new Date(p.createdAt).toLocaleString()}</dd><dt>Modified</dt><dd>{new Date(p.updatedAt).toLocaleString()}</dd></dl>
        </div>
      )}

      {tab === 'assets' && (assets.data?.items.length
        ? <div className="grid auto">{assets.data.items.map((a) => <AssetCard key={a.id} asset={a} onClick={() => setOpenAsset(a.id)} />)}</div>
        : <Empty icon="assets" title="No assets in this project">Create work in a workspace or upload files from the Asset Library.</Empty>)}

      {tab === 'history' && (
        <div className="grid cols-2" style={{ alignItems: 'start' }}>
          <section className="card">
            <div className="panel-title">Project versions</div>
            {versions.data?.map((v, i) => (
              <div key={v.id} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                <div style={{ flex: 1 }}><strong>v{v.versionNumber}</strong> <span className="muted">{v.changes}</span><div className="faint small">{fmtDate(v.createdAt)}</div></div>
                {versions.data[i + 1] && <button className="btn sm ghost" onClick={async () => setDiff(await api.get(`/projects/${id}/versions/compare`, { a: versions.data[i + 1].versionNumber, b: v.versionNumber }))}><Icon name="compare" size={14} /> Changes</button>}
                {i > 0 && <button className="btn sm ghost" onClick={async () => { const u = await api.post(`/projects/${id}/versions/${v.versionNumber}/restore`); setData((d) => ({ ...d, ...u })); versions.reload(); toast(`Restored v${v.versionNumber}`, 'ok'); }}><Icon name="restore" size={14} /> Restore</button>}
              </div>
            ))}
            {diff && <div style={{ marginTop: 12 }}><div className="row between"><strong>v{diff.from.versionNumber} → v{diff.to.versionNumber}</strong><button className="btn sm ghost" onClick={() => setDiff(null)}>Hide</button></div><Diff changes={diff.changes} /></div>}
          </section>
          <section className="card">
            <div className="panel-title">Export history</div>
            {p.exports.length ? <table className="table"><tbody>{p.exports.map((e) => <tr key={e.id}><td>{e.name}</td><td className="faint">{fmtBytes(e.size)}</td><td className="faint">{fmtDate(e.createdAt)}</td><td><a className="btn sm" href={e.downloadUrl}><Icon name="download" size={14} /></a></td></tr>)}</tbody></table> : <p className="muted">No exports yet.</p>}
          </section>
        </div>
      )}
      {openAsset && <AssetDetail id={openAsset} onClose={() => { setOpenAsset(null); assets.reload(); }} />}
    </div>
  );
}
