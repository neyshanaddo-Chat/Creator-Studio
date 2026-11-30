import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, pollGeneration, fmtDate } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { Field, AssetCard, AssetPicker, Thumb, GenerationRow, Spinner, Modal } from '../components/ui.jsx';
import PhotoEditor from './PhotoEditor.jsx';
import { newPhoto, LOOKS } from '../../../shared/photo.js';
import { StylePicker } from '../components/StylePicker.jsx';
import { ProviderSelect, GenerationStatus } from '../components/GenerateControls.jsx';
import AssetDetail from '../components/AssetDetail.jsx';
import NeedProject from '../components/NeedProject.jsx';

function Generator() {
  const { projectId, toast } = useApp();
  const [form, setForm] = useState({ prompt: '', aspect: 'square', count: 1, style: {}, paletteId: '', brandId: '', refs: [] });
  const [palettes, setPalettes] = useState([]);
  const [brands, setBrands] = useState([]);
  const [gen, setGen] = useState(null);
  const [results, setResults] = useState(null);
  const [history, setHistory] = useState([]);
  const [picker, setPicker] = useState(false);
  const [open, setOpen] = useState(null);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const load = () => {
    if (!projectId) return;
    api.get('/assets', { projectId, workspace: 'image', limit: 24 }).then((r) => setResults(r.items));
    api.get('/generations', { projectId, workspace: 'image', limit: 10 }).then((r) => setHistory(r.items));
    api.get('/brands', { projectId }).then(setBrands);
  };
  useEffect(() => { api.get('/palettes').then(setPalettes); }, []);
  useEffect(load, [projectId]);

  const generate = async () => {
    try {
      const g = await api.post('/generations', {
        projectId, workspace: 'image', task: form.refs.length ? 'image-edit' : 'text-to-image', prompt: form.prompt, aspect: form.aspect, count: form.count,
        style: form.style.styleId ? form.style : undefined, paletteId: form.paletteId || undefined, brandId: form.brandId || undefined,
        referenceAssetIds: form.refs.map((r) => r.id), providerId: form.providerId, modelId: form.modelId,
      });
      setGen(g);
      const final = await pollGeneration(g.id, setGen);
      if (final.status === 'completed') load(); else setHistory((h) => [final, ...h]);
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="workspace" style={{ gridTemplateColumns: '360px minmax(0, 1fr)' }}>
        <aside className="card stack">
          <Field label="Describe the image"><textarea className="input" style={{ minHeight: 120 }} value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} placeholder="Product shot of a matte black sneaker on wet concrete, low angle, rim light" /></Field>
          <div className="grid cols-2">
            <Field label="Format"><select className="input" value={form.aspect} onChange={(e) => set({ aspect: e.target.value })}>{['square', 'portrait', 'landscape'].map((a) => <option key={a}>{a}</option>)}</select></Field>
            <Field label="Images"><select className="input" value={form.count} onChange={(e) => set({ count: +e.target.value })}>{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></Field>
          </div>
          <StylePicker value={form.style} onChange={(v) => set({ style: v })} />
          <Field label="Colour palette"><select className="input" value={form.paletteId} onChange={(e) => set({ paletteId: e.target.value })}><option value="">None</option>{palettes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Apply brand identity"><select className="input" value={form.brandId} onChange={(e) => set({ brandId: e.target.value })}><option value="">None</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
          <div className="field">Reference images
            <div className="row wrap">{form.refs.map((r) => <div key={r.id} style={{ width: 56 }}><Thumb asset={r} rounded /></div>)}<button className="btn sm" onClick={() => setPicker(true)}><Icon name="assets" size={14} /> {form.refs.length ? 'Change' : 'Add'}</button></div>
          </div>
          <details className="adv"><summary>Provider</summary><div style={{ paddingTop: 6 }}><ProviderSelect task={form.refs.length ? 'image-edit' : 'text-to-image'} value={form} onChange={(v) => set(v)} /></div></details>
          <button className="btn primary" disabled={form.prompt.trim().length < 3 || ['pending', 'processing'].includes(gen?.status)} onClick={generate}><Icon name="sparkle" /> Generate</button>
          <GenerationStatus g={gen} onRetry={generate} />
        </aside>
        <div className="stack">
          <h2>Results in this project</h2>
          {!results ? <Spinner /> : results.length ? <div className="grid auto">{results.map((a) => <AssetCard key={a.id} asset={a} onClick={() => setOpen(a.id)} />)}</div> : <div className="empty"><Icon name="image" size={26} /><p className="muted">Generated images appear here and in the shared Asset Library.</p></div>}
          <div className="card"><div className="panel-title">Generation history</div>{history.length ? history.map((g) => <GenerationRow key={g.id} g={g} />) : <p className="muted small">No generations yet.</p>}</div>
        </div>
      </div>
      {picker && <AssetPicker projectId={projectId} types={['image', 'illustration', 'character', 'logo', 'background', 'texture']} multiple onClose={() => setPicker(false)} onPick={(as) => { set({ refs: as }); setPicker(false); }} />}
      {open && <AssetDetail id={open} onClose={() => { setOpen(null); load(); }} />}
    </>
  );
}

const CANVASES = { 'post-4:5': ['Social post 4:5', 1080, 1350], square: ['Square', 1080, 1080], story: ['Story 9:16', 1080, 1920], wide: ['Wide 16:9', 1920, 1080], print: ['A4 print (150 dpi)', 1240, 1754] };

function Edits() {
  const { projectId, toast } = useApp();
  const navigate = useNavigate();
  const [edits, setEdits] = useState(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', photo: null, canvas: 'post-4:5', background: '#ffffff' });
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/photos', { projectId }).then(setEdits).catch((e) => toast(e.message, 'error')); }, [projectId, toast]);
  const create = async () => {
    setBusy(true);
    try {
      const [, w, h] = CANVASES[form.canvas];
      const body = form.photo ? { projectId, fromAssetId: form.photo.id, name: form.name.trim() || undefined } : { projectId, name: form.name.trim() || 'Untitled edit', photo: newPhoto({ w, h, background: form.background }) };
      const a = await api.post('/photos', body);
      navigate(`/studio/image/${a.id}`);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const remove = async (a) => {
    if (!window.confirm(`Delete "${a.name}"? The photos it uses and its exports stay in the library.`)) return;
    try { await api.del(`/assets/${a.id}`); setEdits((x) => x.filter((y) => y.id !== a.id)); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="stack">
      <div className="row between wrap">
        <p className="muted" style={{ margin: 0 }}>Non-destructive editing: layers, masks, blend modes, crop and straighten, colour grading and AI edits. Your original photos are never changed.</p>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> New edit</button>
      </div>
      {!edits ? <Spinner /> : edits.length ? (
        <div className="grid auto-lg">
          {edits.map((a) => (
            <div key={a.id} className="card stack tight">
              <Link to={`/studio/image/${a.id}`} className="row" style={{ gap: 10 }}><span className="music-badge"><Icon name="image" size={20} /></span><strong>{a.name}</strong></Link>
              <span className="faint small">{a.metadata?.width}×{a.metadata?.height} · {a.metadata?.layers ?? 0} layers{a.metadata?.look && a.metadata.look !== 'none' ? ` · ${LOOKS[a.metadata.look]?.label}` : ''} · v{a.currentVersion} · {fmtDate(a.updatedAt)}</span>
              <div className="row" style={{ gap: 4 }}>{a.metadata?.renderAssetId && <span className="pill ok small">Export in library</span>}<button className="btn ghost xs" onClick={() => remove(a)} title="Delete" aria-label={`Delete ${a.name}`}><Icon name="trash" size={14} /></button></div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty"><Icon name="image" size={28} /><h2>No photo edits yet</h2><p className="muted">Open a photo from the library, or start a blank canvas for a composite.</p><button className="btn primary" onClick={() => setCreating(true)}>New edit</button></div>
      )}
      {creating && (
        <Modal title="New photo edit" onClose={() => setCreating(false)} footer={<><button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button><button className="btn primary" disabled={busy} onClick={create}>{busy ? <Spinner /> : null}Create edit</button></>}>
          <div className="stack">
            <Field label="Name (optional)"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={form.photo ? `${form.photo.name} (edit)` : 'Spring campaign composite'} /></Field>
            <div className="field">Start from
              <div className="row wrap" style={{ gap: 8 }}>
                {form.photo ? <div style={{ width: 72 }}><Thumb asset={form.photo} rounded /></div> : null}
                <button className="btn sm" onClick={() => setPicker(true)}><Icon name="assets" size={14} /> {form.photo ? 'Change photo' : 'Choose a photo'}</button>
                {form.photo && <button className="btn sm ghost" onClick={() => setForm({ ...form, photo: null })}>Use a blank canvas</button>}
              </div>
            </div>
            {!form.photo && (
              <>
                <div className="row wrap" style={{ gap: 6 }}>{Object.entries(CANVASES).map(([k, [l, w, h]]) => <button key={k} type="button" className={`chip ${form.canvas === k ? 'on' : ''}`} onClick={() => setForm({ ...form, canvas: k })}>{l} <span className="faint">{w}×{h}</span></button>)}</div>
                <label className="field">Background<input type="color" value={form.background} onChange={(e) => setForm({ ...form, background: e.target.value })} aria-label="Background colour" /></label>
              </>
            )}
          </div>
        </Modal>
      )}
      {picker && <AssetPicker title="Choose a photo to edit" projectId={projectId} types={['image', 'illustration', 'character', 'logo', 'background', 'texture']} onClose={() => setPicker(false)} onPick={([x]) => { setPicker(false); setForm((f) => ({ ...f, photo: x })); }} />}
    </div>
  );
}

export default function ImageStudio() {
  const { photoId } = useParams();
  const { projectId } = useApp();
  const [tab, setTab] = useState('edit');
  if (photoId) return <PhotoEditor photoId={photoId} />;
  if (!projectId) return <NeedProject workspace="image" title="Photography & Image Studio" />;
  return (
    <div className="page" style={{ maxWidth: 1680 }}>
      <div className="page-head"><div><h1>Photography & Image Studio</h1><p className="muted">Edit photos without touching the originals, build composites, grade colour, and generate images with shared styles, palettes and brands.</p></div></div>
      <div className="tabs" role="tablist">{[['edit', 'Edit photos'], ['generate', 'Generate']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'edit' ? <Edits key={projectId} /> : <Generator key={projectId} />}
    </div>
  );
}
