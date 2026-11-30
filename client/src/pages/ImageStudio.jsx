import { useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api, pollGeneration } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { Field, AssetCard, AssetPicker, Thumb, GenerationRow, Spinner } from '../components/ui.jsx';
import { StylePicker } from '../components/StylePicker.jsx';
import { ProviderSelect, GenerationStatus } from '../components/GenerateControls.jsx';
import AssetDetail from '../components/AssetDetail.jsx';
import NeedProject from '../components/NeedProject.jsx';

export default function ImageStudio() {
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

  if (!projectId) return <NeedProject workspace="image" title="Photography & Image Studio" />;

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
    <div className="page" style={{ maxWidth: 1680 }}>
      <div className="page-head"><div><h1>Photography & Image Studio</h1><p className="muted">Generate images using shared styles, palettes and brand identities. Masks, compositing and colour grading come next.</p></div></div>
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
    </div>
  );
}
