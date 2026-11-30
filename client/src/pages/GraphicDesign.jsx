import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { fontsReady, withLines, previewDataUrl } from '../lib/designRaster.js';
import { CANVAS_PRESETS, DEFAULT_COLORS, blankDesign, starterLayouts, applyBrand } from '../../../shared/design.js';
import Icon from '../components/Icon.jsx';
import { api, fmtDate } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { Spinner, Field, AssetPicker, UploadButton, Thumb, Modal, ErrorNote } from '../components/ui.jsx';
import { StylePicker, PalettePicker } from '../components/StylePicker.jsx';
import NeedProject from '../components/NeedProject.jsx';

const FIELDS = ['name', 'logoAssetId', 'colors', 'typography', 'visualStyle', 'graphicElements', 'guidelines'];
const pick = (b) => Object.fromEntries(FIELDS.map((k) => [k, b[k]]));

function BrandPreview({ brand, logo }) {
  const c = brand.colors ?? {};
  const t = brand.typography ?? {};
  return (
    <div className="stage" style={{ background: c.neutral ?? '#f4f4f4', minHeight: 420, placeItems: 'stretch' }}>
      {t.headingGoogle && <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?family=${encodeURIComponent(t.headingGoogle)}&display=swap`} />}
      {t.bodyGoogle && <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?family=${encodeURIComponent(t.bodyGoogle)}&display=swap`} />}
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', height: '100%' }}>
        <div style={{ background: c.primary ?? '#111', color: c.neutral ?? '#fff', padding: 40, display: 'grid', alignContent: 'space-between', gap: 24 }}>
          {logo?.previewUrl ? <img src={logo.previewUrl} alt="Logo" style={{ maxWidth: 140, maxHeight: 90, objectFit: 'contain' }} /> : <div style={{ fontFamily: t.heading, fontSize: 22, fontWeight: 700 }}>{brand.name}</div>}
          <div>
            <div style={{ fontFamily: t.heading, fontSize: 52, lineHeight: 1, fontWeight: 800, color: c.accent ?? '#ff6a13' }}>{brand.name}</div>
            <p style={{ fontFamily: t.body, marginTop: 14, maxWidth: 380, opacity: 0.85 }}>{brand.visualStyle?.summary || 'Add a one-line visual summary in the brand settings.'}</p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}><span style={{ background: c.accent, color: c.primary, padding: '8px 14px', borderRadius: 6, fontFamily: t.body, fontWeight: 700 }}>Primary action</span><span style={{ border: `1px solid ${c.secondary ?? '#888'}`, padding: '8px 14px', borderRadius: 6, fontFamily: t.body }}>Secondary</span></div>
        </div>
        <div style={{ display: 'grid', gridTemplateRows: 'repeat(4, 1fr)' }}>
          {['primary', 'secondary', 'accent', 'neutral'].map((r) => (
            <div key={r} style={{ background: c[r] ?? '#ccc', padding: 14, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', color: r === 'neutral' ? (c.primary ?? '#111') : (c.neutral ?? '#fff'), fontFamily: 'Inter, sans-serif', fontSize: 12 }}>
              <span style={{ textTransform: 'uppercase', letterSpacing: '.08em' }}>{r}</span><span className="mono">{c[r]}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function BrandIdentities() {
  const { projectId, project, catalog, toast } = useApp();
  const [search, setSearch] = useSearchParams();
  const [brands, setBrands] = useState(null);
  const [brand, setBrand] = useState(null);
  const [draft, setDraft] = useState(null);
  const [versions, setVersions] = useState([]);
  const [picker, setPicker] = useState(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState(null);

  const loadList = () => projectId && api.get('/brands', { projectId }).then((b) => { setBrands(b); return b; });
  const open = async (id) => {
    const b = await api.get(`/brands/${id}`);
    setBrand(b); setDraft(b); setSearch({ tab: 'brands', brand: id }, { replace: true });
    setVersions(await api.get(`/brands/${id}/versions`));
  };
  useEffect(() => { setBrands(null); setBrand(null); loadList()?.then((b) => { const want = search.get('brand'); const first = b.find((x) => x.id === want) ?? b[0]; if (first) open(first.id); }); /* eslint-disable-next-line */ }, [projectId]);
  const dirty = useMemo(() => brand && draft && JSON.stringify(pick(brand)) !== JSON.stringify(pick(draft)), [brand, draft]);
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const save = async (version) => {
    try {
      const b = await api.patch(`/brands/${brand.id}`, { ...pick(draft), saveVersion: version, changes: version ? 'Saved brand version' : undefined });
      setBrand(b); setDraft(b); loadList();
      if (version) setVersions(await api.get(`/brands/${b.id}/versions`));
      toast(version ? `Brand saved as version ${b.currentVersion}` : 'Saved', 'ok');
    } catch (e) { toast(e.message, 'error'); }
  };
  const create = async () => {
    try { const b = await api.post('/brands', { projectId, name: newName, colors: { primary: '#111111', secondary: '#555555', accent: '#ff6a13', neutral: '#f4f1ea' } }); setCreating(false); setNewName(''); await loadList(); open(b.id); } catch (e) { setError(e); }
  };
  const link = async (assetId, role) => { await api.post(`/brands/${brand.id}/assets`, { assetId, role }); const b = await api.get(`/brands/${brand.id}`); setBrand(b); setDraft((d) => ({ ...d, assets: b.assets })); };

  if (!catalog) return <Spinner />;
  const fonts = catalog.typography.flatMap((g) => g.fonts.map((f) => ({ ...f, group: g.group })));
  const logo = brand?.assets.logo[0] ?? null;

  return (
    <div>
      <div className="row between section">
        <p className="muted" style={{ margin: 0 }}>Reusable brand identities. Designs in any workspace can apply their colours, fonts and logo.</p>
        {brand && <div className="row">{dirty && <span className="pill warn">Unsaved changes</span>}<button className="btn" disabled={!dirty} onClick={() => save(false)}>Save</button><button className="btn primary" onClick={() => save(true)}><Icon name="history" /> Save version</button></div>}
      </div>

      <div className="workspace">
        <aside className="card stack">
          <div className="row between"><div className="panel-title" style={{ margin: 0 }}>{project?.name} brands</div><button className="btn sm" onClick={() => setCreating(true)}><Icon name="plus" size={14} /> New</button></div>
          {!brands ? <Spinner /> : brands.length ? brands.map((b) => (
            <button key={b.id} className={`list-item ${brand?.id === b.id ? 'on' : ''}`} onClick={() => open(b.id)}>
              <span className="swatches">{['primary', 'secondary', 'accent', 'neutral'].map((r) => <span key={r} className="swatch" style={{ background: b.colors[r] ?? '#333', width: 12 }} />)}</span>
              <div><strong>{b.name}</strong><div className="faint small">v{b.currentVersion} · {fmtDate(b.updatedAt)}</div></div>
            </button>
          )) : <p className="muted small">No brands in this project yet.</p>}
        </aside>

        <div className="stack">
          {draft ? <BrandPreview brand={draft} logo={logo} /> : <div className="stage"><div className="empty" style={{ border: 0 }}><Icon name="graphic" size={28} /><h2>Create a brand identity</h2><button className="btn primary" onClick={() => setCreating(true)}>New brand</button></div></div>}
          {brand && (
            <div className="card stack">
              <div className="panel-title" style={{ margin: 0 }}>Brand assets</div>
              <div className="grid cols-2">
                {[['logo', 'Logo'], ['element', 'Graphic elements'], ['approved', 'Approved assets']].map(([role, label]) => (
                  <div key={role} className="stack tight">
                    <div className="row between"><strong className="small">{label}</strong><div className="row"><button className="btn sm ghost" onClick={() => setPicker(role)}>Library</button><UploadButton className="btn sm ghost" projectId={projectId} workspace="graphic" type={role === 'logo' ? 'logo' : 'image'} label="Upload" onUploaded={(a) => link(a.id, role)} /></div></div>
                    {brand.assets[role].length ? <div className="grid cols-3">{brand.assets[role].map((a) => <div key={a.id} className="stack tight"><Thumb asset={a} rounded /><button className="btn sm ghost" onClick={async () => { await api.del(`/brands/${brand.id}/assets/${a.id}/${role}`); open(brand.id); }}>Remove</button></div>)}</div> : <p className="faint small">None yet.</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {draft && (
          <aside className="card stack right">
            <Field label="Brand name"><input className="input" value={draft.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <div className="panel-title" style={{ marginBottom: 0 }}>Colours</div>
            <PalettePicker value={{ paletteId: draft.colors.paletteId, colors: draft.colors }} onChange={(v) => set({ colors: { ...v.colors } })} />
            <div className="panel-title" style={{ marginBottom: 0 }}>Typography</div>
            {[['heading', 'Headings'], ['body', 'Body']].map(([k, label]) => (
              <Field key={k} label={label}>
                <select className="input" value={draft.typography[`${k}Google`] ?? ''} onChange={(e) => { const f = fonts.find((x) => x.google === e.target.value); set({ typography: { ...draft.typography, [k]: f?.css, [`${k}Google`]: f?.google } }); }}>
                  <option value="">Default</option>{catalog.typography.map((g) => <optgroup key={g.group} label={g.group}>{g.fonts.map((f) => <option key={f.google} value={f.google}>{f.name} ({f.google})</option>)}</optgroup>)}
                </select>
              </Field>
            ))}
            <div className="panel-title" style={{ marginBottom: 0 }}>Visual style</div>
            <Field label="One-line summary"><input className="input" value={draft.visualStyle.summary ?? ''} onChange={(e) => set({ visualStyle: { ...draft.visualStyle, summary: e.target.value } })} placeholder="Bold, minimal, lots of negative space" /></Field>
            <StylePicker value={draft.visualStyle} onChange={(v) => set({ visualStyle: { ...draft.visualStyle, ...v } })} allowInfluences={false} />
            <Field label="Brand guidelines"><textarea className="input" style={{ minHeight: 140 }} value={draft.guidelines} onChange={(e) => set({ guidelines: e.target.value })} placeholder="Logo clear space, colour usage, tone of voice, do and don't…" /></Field>
            <div className="panel-title" style={{ marginBottom: 0 }}>Versions</div>
            {versions.map((v) => (
              <div key={v.id} className="row" style={{ borderBottom: '1px solid var(--border)', padding: '4px 0' }}>
                <span style={{ flex: 1 }}><strong>v{v.versionNumber}</strong> <span className="faint small">{v.changes} · {fmtDate(v.createdAt)}</span></span>
                {v.versionNumber !== brand.currentVersion && <button className="btn sm ghost" onClick={async () => { const b = await api.post(`/brands/${brand.id}/versions/${v.versionNumber}/restore`); setBrand(b); setDraft(b); setVersions(await api.get(`/brands/${b.id}/versions`)); }}>Restore</button>}
              </div>
            ))}
          </aside>
        )}
      </div>

      {creating && (
        <Modal title="New brand identity" onClose={() => setCreating(false)} footer={<><button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button><button className="btn primary" disabled={!newName.trim()} onClick={create}>Create brand</button></>}>
          <ErrorNote error={error} /><Field label="Brand name"><input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} /></Field>
        </Modal>
      )}
      {picker && <AssetPicker projectId={projectId} onClose={() => setPicker(null)} onPick={async ([a]) => { const role = picker; setPicker(null); await link(a.id, role); if (role === 'logo') set({ logoAssetId: a.id }); }} />}
    </div>
  );
}


function DesignsList() {
  const { projectId, project, toast } = useApp();
  const navigate = useNavigate();
  const [designs, setDesigns] = useState(null);
  const [brands, setBrands] = useState([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', preset: 'square', width: 1080, height: 1080, layout: 'announcement', brandId: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setDesigns(null);
    api.get('/designs', { projectId }).then(setDesigns).catch((e) => toast(e.message, 'error'));
    api.get('/brands', { projectId }).then((b) => { setBrands(b); setForm((f) => ({ ...f, brandId: b[0]?.id ?? '' })); }).catch(() => {});
  }, [projectId, toast]);
  const preset = CANVAS_PRESETS.find((p) => p.id === form.preset);
  const width = preset ? preset.width : form.width;
  const height = preset ? preset.height : form.height;
  const create = async () => {
    setBusy(true);
    try {
      const brand = brands.find((b) => b.id === form.brandId);
      let doc = blankDesign({ width, height });
      const layout = starterLayouts(doc).find((l) => l.id === form.layout);
      doc = { ...doc, layers: layout.layers, backgroundRole: layout.background ?? 'neutral' };
      doc = applyBrand(doc, brand ?? { id: null, colors: DEFAULT_COLORS });
      if (layout.id === 'blank') doc = { ...doc, background: '#ffffff', backgroundRole: null };
      await fontsReady(doc);
      doc = withLines(doc);
      let preview;
      try { preview = await previewDataUrl(doc); } catch { /* preview is optional */ }
      const d = await api.post('/designs', { projectId, name: form.name.trim(), doc, preview });
      navigate(`/studio/graphic/design/${d.id}`);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const duplicate = async (d) => {
    try { const c = await api.post(`/assets/${d.id}/duplicate`, {}); setDesigns((x) => [c, ...x]); toast(`Duplicated ${d.name}`, 'ok'); } catch (e) { toast(e.message, 'error'); }
  };
  const remove = async (d) => {
    if (!window.confirm(`Delete "${d.name}"? Its exports stay in export history.`)) return;
    try { await api.del(`/assets/${d.id}`); setDesigns((x) => x.filter((y) => y.id !== d.id)); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div>
      <div className="row between section">
        <p className="muted" style={{ margin: 0 }}>Layered designs for {project?.name}: text, shapes, images, masks and brand styling.</p>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> New design</button>
      </div>
      {!designs ? <Spinner /> : designs.length ? (
        <div className="grid auto">
          {designs.map((d) => (
            <div key={d.id} className="card flush design-card">
              <Link to={`/studio/graphic/design/${d.id}`} aria-label={`Open ${d.name}`}><Thumb asset={d} /></Link>
              <div style={{ padding: 10 }} className="stack tight">
                <Link to={`/studio/graphic/design/${d.id}`}><strong>{d.name}</strong></Link>
                <span className="faint small">{d.metadata.width} × {d.metadata.height} · v{d.currentVersion} · {fmtDate(d.updatedAt)}</span>
                <div className="row" style={{ gap: 4 }}>
                  <button className="btn ghost xs" onClick={() => duplicate(d)} title="Duplicate"><Icon name="copy" size={14} /> Duplicate</button>
                  <button className="btn ghost xs" onClick={() => remove(d)} title="Delete"><Icon name="trash" size={14} /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty"><Icon name="graphic" size={28} /><h2>No designs yet</h2><p className="muted">Start from a size and a layout. Brand colours and fonts are applied automatically.</p><button className="btn primary" onClick={() => setCreating(true)}>New design</button></div>
      )}
      {creating && (
        <Modal title="New design" onClose={() => setCreating(false)} footer={<><button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button><button className="btn primary" disabled={!form.name.trim() || busy} onClick={create}>{busy ? <Spinner /> : null}Create design</button></>}>
          <div className="stack">
            <Field label="Name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Spring launch poster" /></Field>
            <Field label="Size">
              <select className="input" value={form.preset} onChange={(e) => setForm({ ...form, preset: e.target.value })}>
                {CANVAS_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.width} × {p.height})</option>)}
                <option value="custom">Custom size</option>
              </select>
            </Field>
            {form.preset === 'custom' && (
              <div className="grid cols-2">
                <Field label="Width (px)"><input className="input" type="number" min={16} max={8000} value={form.width} onChange={(e) => setForm({ ...form, width: Math.max(16, Math.min(8000, +e.target.value || 16)) })} /></Field>
                <Field label="Height (px)"><input className="input" type="number" min={16} max={8000} value={form.height} onChange={(e) => setForm({ ...form, height: Math.max(16, Math.min(8000, +e.target.value || 16)) })} /></Field>
              </div>
            )}
            <div className="field">Starting layout
              <div className="row wrap">{starterLayouts(blankDesign()).map((l) => <button type="button" key={l.id} className={`chip ${form.layout === l.id ? 'on' : ''}`} onClick={() => setForm({ ...form, layout: l.id })}>{l.name}</button>)}</div>
            </div>
            <Field label="Brand" hint={brands.length ? 'Colours and fonts linked to the brand update when you change it later.' : 'No brands in this project yet. You can add one on the Brand identities tab.'}>
              <select className="input" value={form.brandId} onChange={(e) => setForm({ ...form, brandId: e.target.value })}>
                <option value="">No brand</option>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function GraphicDesign() {
  const { projectId, catalog } = useApp();
  const [search, setSearch] = useSearchParams();
  const tab = search.get('tab') === 'brands' ? 'brands' : 'designs';
  if (!catalog) return <div className="page"><Spinner /></div>;
  if (!projectId) return <NeedProject workspace="graphic" title="Graphic Design & Branding" />;
  return (
    <div className="page" style={{ maxWidth: 1680 }}>
      <div className="page-head"><div><h1>Graphic Design & Branding</h1><p className="muted">Design on a layered canvas and keep brand identities consistent across every workspace.</p></div></div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'designs'} className={`tab ${tab === 'designs' ? 'on' : ''}`} onClick={() => setSearch({}, { replace: true })}>Designs</button>
        <button role="tab" aria-selected={tab === 'brands'} className={`tab ${tab === 'brands' ? 'on' : ''}`} onClick={() => setSearch({ tab: 'brands' }, { replace: true })}>Brand identities</button>
      </div>
      {tab === 'designs' ? <DesignsList key={projectId} /> : <BrandIdentities key={projectId} />}
    </div>
  );
}
