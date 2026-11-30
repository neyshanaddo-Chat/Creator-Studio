import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { AssetCard, Empty, Spinner, UploadButton, ErrorNote } from '../components/ui.jsx';
import AssetDetail from '../components/AssetDetail.jsx';

const PAGE = 48;

export default function AssetLibrary() {
  const { catalog, projectId, project } = useApp();
  const [filters, setFilters] = useState({ scope: 'all', type: '', workspace: '', q: '', favorite: false, approved: false });
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(null);

  const query = () => ({
    projectId: filters.scope === 'project' ? projectId : undefined, type: filters.type, workspace: filters.workspace, q: filters.q,
    favorite: filters.favorite ? 1 : undefined, approved: filters.approved ? 1 : undefined, limit: PAGE,
  });
  const load = async (append = false) => {
    try {
      const r = await api.get('/assets', { ...query(), offset: append ? offset + PAGE : 0 });
      setData((d) => (append && d ? { ...r, items: [...d.items, ...r.items] } : r));
      setOffset(append ? offset + PAGE : 0);
    } catch (e) { setError(e); }
  };
  useEffect(() => { const t = setTimeout(() => load(false), 200); return () => clearTimeout(t); /* eslint-disable-next-line */ }, [filters, projectId]);
  const set = (k, v) => setFilters((f) => ({ ...f, [k]: v }));

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Asset Library</h1><p className="muted">Every image, character, logo, sound, video and source file, shared across all workspaces.</p></div>
        <UploadButton className="btn primary" projectId={filters.scope === 'project' ? projectId : undefined} onUploaded={() => load(false)} />
      </div>
      <div className="row wrap section" style={{ marginBottom: 20 }}>
        <input className="input" style={{ maxWidth: 240 }} placeholder="Search by name" value={filters.q} onChange={(e) => set('q', e.target.value)} />
        <select className="input" style={{ maxWidth: 170 }} value={filters.type} onChange={(e) => set('type', e.target.value)} aria-label="Asset type">
          <option value="">All types</option>{catalog?.assetTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select className="input" style={{ maxWidth: 190 }} value={filters.workspace} onChange={(e) => set('workspace', e.target.value)} aria-label="Workspace">
          <option value="">All workspaces</option><option value="library">Uploaded to library</option>{catalog?.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        {project && <button className={`chip ${filters.scope === 'project' ? 'on' : ''}`} onClick={() => set('scope', filters.scope === 'project' ? 'all' : 'project')}>Only {project.name}</button>}
        <button className={`chip ${filters.favorite ? 'on' : ''}`} onClick={() => set('favorite', !filters.favorite)}>Favourites</button>
        <button className={`chip ${filters.approved ? 'on' : ''}`} onClick={() => set('approved', !filters.approved)}>Approved</button>
        {data && <span className="faint small" style={{ marginLeft: 'auto' }}>{data.total} asset{data.total === 1 ? '' : 's'}</span>}
      </div>
      <ErrorNote error={error} />
      {!data ? <Spinner /> : data.items.length ? (
        <>
          <div className="grid auto">{data.items.map((a) => <AssetCard key={a.id} asset={a} onClick={() => setOpen(a.id)} />)}</div>
          {data.items.length < data.total && <div className="row" style={{ justifyContent: 'center', marginTop: 20 }}><button className="btn" onClick={() => load(true)}>Load more</button></div>}
        </>
      ) : <Empty icon="assets" title="Nothing here yet">Upload files, or create work in a workspace. Supported: images, SVG, audio (WAV, MP3, FLAC, OGG, MIDI), video (MP4, WebM), fonts, PDF, GLB, ZIP and JSON.</Empty>}
      {open && <AssetDetail id={open} onClose={() => setOpen(null)} onChanged={() => load(false)} />}
    </div>
  );
}
