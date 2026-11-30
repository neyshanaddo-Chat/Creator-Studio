import { Fragment, useMemo, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { api } from '../lib/api.js';
import { useApp, useLoad } from '../lib/store.jsx';
import { Spinner, ColourField, Field, Modal, ErrorNote } from '../components/ui.jsx';
import { adjust, ROLES } from '../lib/color.js';

const FIELDS = [['visual', 'Visual characteristics'], ['colour', 'Colour behaviour'], ['linework', 'Linework'], ['shading', 'Shading'], ['lighting', 'Lighting'], ['texture', 'Texture'], ['composition', 'Composition'], ['typography', 'Typography'], ['proportions', 'Character proportions'], ['materials', 'Material rendering'], ['background', 'Background treatment'], ['animation', 'Animation characteristics']];

export function StyleDefinition({ def }) {
  return <dl className="kv">{FIELDS.filter(([k]) => def[k]).map(([k, label]) => <Fragment key={k}><dt>{label}</dt><dd>{def[k]}</dd></Fragment>)}{def.useCases && <><dt>Use cases</dt><dd>{def.useCases.join(', ')}</dd></>}</dl>;
}

function StyleEditor({ base, styles, onClose, onSaved }) {
  const { toast } = useApp();
  const [name, setName] = useState(base ? `${base.name} (custom)` : 'My style');
  const [description, setDescription] = useState(base?.description ?? '');
  const [def, setDef] = useState(() => Object.fromEntries(FIELDS.map(([k]) => [k, base?.definition[k] ?? ''])));
  const [influences, setInfluences] = useState([]);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);
  const all = styles.flatMap((s) => [s, ...s.substyles]);

  const previewMix = async () => {
    if (!base) return;
    try { setPreview(await api.post('/styles/resolve', { styleId: base.parentId ?? base.id, substyleId: base.parentId ? base.id : undefined, influences })); } catch (e) { setError(e); }
  };
  const save = async () => {
    try {
      const definition = Object.fromEntries(Object.entries(preview?.definition ?? def).filter(([k, v]) => v && FIELDS.some(([f]) => f === k)));
      const s = await api.post('/styles', { name, description, category: base?.category ?? 'custom', definition, influences });
      toast(`Saved “${s.name}” to your style library`, 'ok'); onSaved(s);
    } catch (e) { setError(e); }
  };
  return (
    <Modal title={base ? `Customise ${base.name}` : 'New custom style'} onClose={onClose} wide footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save style</button></>}>
      <div className="stack">
        <ErrorNote error={error} />
        <div className="grid cols-2"><Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Description"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field></div>
        {base && (
          <div className="card stack">
            <div className="panel-title" style={{ margin: 0 }}>Combine influences (up to 3)</div>
            {influences.map((inf, i) => (
              <div key={i} className="row">
                <select className="input" value={inf.styleId} onChange={(e) => setInfluences((x) => x.map((y, j) => (j === i ? { ...y, styleId: e.target.value } : y)))}>{all.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                <input type="range" min="0.1" max="0.9" step="0.1" value={inf.weight} onChange={(e) => setInfluences((x) => x.map((y, j) => (j === i ? { ...y, weight: +e.target.value } : y)))} aria-label="Influence strength" />
                <span className="small faint" style={{ width: 54 }}>{inf.weight >= 0.5 ? 'Strong' : 'Subtle'}</span>
                <button className="btn sm ghost icon-only" onClick={() => setInfluences((x) => x.filter((_, j) => j !== i))} aria-label="Remove influence"><Icon name="close" size={14} /></button>
              </div>
            ))}
            <div className="row">
              {influences.length < 3 && <button className="btn sm" onClick={() => setInfluences((x) => [...x, { styleId: all.find((s) => s.id !== base.id)?.id, weight: 0.3 }])}><Icon name="plus" size={14} /> Add influence</button>}
              {influences.length > 0 && <button className="btn sm" onClick={previewMix}>Preview combined definition</button>}
            </div>
            {preview && <StyleDefinition def={preview.definition} />}
          </div>
        )}
        {!preview && <div className="grid cols-2">{FIELDS.map(([k, label]) => <Field key={k} label={label}><textarea className="input" style={{ minHeight: 56 }} value={def[k]} onChange={(e) => setDef((d) => ({ ...d, [k]: e.target.value }))} /></Field>)}</div>}
      </div>
    </Modal>
  );
}

function PaletteEditor({ base, onClose, onSaved }) {
  const { toast, catalog } = useApp();
  const [name, setName] = useState(base ? `${base.name} (custom)` : 'My palette');
  const [colors, setColors] = useState(base?.colors ?? { primary: '#111111', secondary: '#444444', accent: '#ff6a13', neutral: '#eeeeee' });
  const [adj, setAdj] = useState({ saturation: 0, brightness: 0, contrast: 0 });
  const [finish, setFinish] = useState(base?.finish ?? 'matte');
  const [error, setError] = useState(null);
  const adjusted = useMemo(() => Object.fromEntries(ROLES.map((r) => [r, adjust(colors[r], adj)])), [colors, adj]);
  const save = async () => {
    try { const p = await api.post('/palettes', { name, colors: adjusted, adjustments: adj, finish }); toast(`Palette “${p.name}” saved`, 'ok'); onSaved(p); } catch (e) { setError(e); }
  };
  return (
    <Modal title={base ? `Customise ${base.name}` : 'New palette'} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save palette</button></>}>
      <div className="stack">
        <ErrorNote error={error} />
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="grid cols-2">{ROLES.map((r) => <ColourField key={r} label={r[0].toUpperCase() + r.slice(1)} value={colors[r]} onChange={(v) => setColors((c) => ({ ...c, [r]: v }))} />)}</div>
        {['saturation', 'brightness', 'contrast'].map((k) => (
          <label key={k} className="field">{k[0].toUpperCase() + k.slice(1)} ({adj[k] > 0 ? '+' : ''}{adj[k]})
            <input type="range" min="-50" max="50" value={adj[k]} onChange={(e) => setAdj((a) => ({ ...a, [k]: +e.target.value }))} />
          </label>
        ))}
        <Field label="Material finish"><select className="input" value={finish} onChange={(e) => setFinish(e.target.value)}>{catalog?.finishes.map((f) => <option key={f}>{f}</option>)}</select></Field>
        <div className="row">{ROLES.map((r) => <div key={r} className="stack tight" style={{ flex: 1 }}><div style={{ height: 56, borderRadius: 10, background: adjusted[r], border: '1px solid var(--border)' }} /><span className="mono faint">{adjusted[r]}</span></div>)}</div>
      </div>
    </Modal>
  );
}

export default function StyleLibrary() {
  const { catalog } = useApp();
  const [tab, setTab] = useState('styles');
  const styles = useLoad(() => api.get('/styles'), []);
  const palettes = useLoad(() => api.get('/palettes'), []);
  const [selected, setSelected] = useState(null);
  const [editStyle, setEditStyle] = useState(null);
  const [editPalette, setEditPalette] = useState(null);

  const current = selected && styles.data?.flatMap((s) => [s, ...s.substyles]).find((s) => s.id === selected);
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Style Library</h1><p className="muted">Structured art direction, colour, typography and materials, reusable in every workspace.</p></div>
        {tab === 'styles' && <button className="btn primary" onClick={() => setEditStyle({ base: null })}><Icon name="plus" /> Custom style</button>}
        {tab === 'palettes' && <button className="btn primary" onClick={() => setEditPalette({ base: null })}><Icon name="plus" /> New palette</button>}
      </div>
      <div className="tabs">{['styles', 'palettes', 'typography', 'materials'].map((t) => <button key={t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>{{ styles: 'Art styles', palettes: 'Colour palettes', typography: 'Typography', materials: 'Materials' }[t]}</button>)}</div>

      {tab === 'styles' && (!styles.data ? <Spinner /> : (
        <div className="workspace" style={{ gridTemplateColumns: 'minmax(0, 1fr) 380px' }}>
          <div className="grid auto-lg">
            {styles.data.map((s) => (
              <button key={s.id} className={`card hover stack tight ${selected === s.id || current?.parentId === s.id ? 'selected' : ''}`} style={{ textAlign: 'left', cursor: 'pointer', ...(selected === s.id || current?.parentId === s.id ? { borderColor: 'var(--accent)' } : {}) }} onClick={() => setSelected(s.id)}>
                <div className="row between"><span className="pill">{s.category}</span>{!s.builtIn && <span className="pill accent">Custom</span>}</div>
                <h3>{s.name}</h3>
                <p className="muted small">{s.description}</p>
                {s.substyles.length > 0 && <span className="faint small">{s.substyles.length} substyles</span>}
              </button>
            ))}
          </div>
          <aside className="card stack right">
            {current ? (
              <>
                <div className="row between"><h2>{current.name}</h2>{!current.builtIn && <button className="btn sm ghost danger" onClick={async () => { await api.del(`/styles/${current.id}`); setSelected(null); styles.reload(); }}><Icon name="trash" size={14} /></button>}</div>
                <p className="muted">{current.description}</p>
                {(() => { const parent = styles.data.find((s) => s.id === (current.parentId ?? current.id)); return parent?.substyles.length ? (
                  <div className="row wrap"><button className={`chip ${current.id === parent.id ? 'on' : ''}`} onClick={() => setSelected(parent.id)}>Base</button>{parent.substyles.map((sub) => <button key={sub.id} className={`chip ${current.id === sub.id ? 'on' : ''}`} onClick={() => setSelected(sub.id)}>{sub.name}</button>)}</div>
                ) : null; })()}
                <StyleDefinition def={current.definition} />
                <button className="btn" onClick={() => setEditStyle({ base: current })}><Icon name="styles" /> Customise or combine</button>
                <p className="faint small">Styles describe broad visual traits. They never instruct a model to copy a specific franchise, character or artist.</p>
              </>
            ) : <p className="muted">Select a style to see its full definition and substyles.</p>}
          </aside>
        </div>
      ))}

      {tab === 'palettes' && (!palettes.data ? <Spinner /> : (
        <div className="grid auto-lg">
          {palettes.data.map((p) => (
            <div key={p.id} className="card stack">
              <div className="row" style={{ gap: 0, borderRadius: 10, overflow: 'hidden', height: 64 }}>{ROLES.map((r) => <div key={r} style={{ flex: r === 'primary' ? 2 : 1, background: p.colors[r] }} title={`${r} ${p.colors[r]}`} />)}</div>
              <div className="row between"><h3>{p.name}</h3>{p.builtIn ? <span className="pill">Preset</span> : <span className="pill accent">Custom</span>}</div>
              <div className="faint small mono">{ROLES.map((r) => p.colors[r]).join('  ')}</div>
              <div className="row"><span className="pill">{p.finish}</span><div style={{ flex: 1 }} /><button className="btn sm" onClick={() => setEditPalette({ base: p })}>Customise</button>{!p.builtIn && <button className="btn sm ghost danger" onClick={async () => { await api.del(`/palettes/${p.id}`); palettes.reload(); }}><Icon name="trash" size={14} /></button>}</div>
            </div>
          ))}
        </div>
      ))}

      {tab === 'typography' && (
        <div className="grid cols-2">
          {catalog?.typography.map((g) => (
            <div key={g.group} className="card stack">
              <div className="panel-title" style={{ margin: 0 }}>{g.group}</div>
              {g.fonts.map((f) => (
                <div key={f.name} className="row between" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                  <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?family=${encodeURIComponent(f.google)}&display=swap`} />
                  <span style={{ fontFamily: f.css, fontSize: 24 }}>{f.name}</span><span className="faint small">{f.google}</span>
                </div>
              ))}
            </div>
          ))}
          <div className="card"><p className="muted">Typography controls (weight, size, colour, letter spacing, alignment, rotation, outline, shadow, texture, opacity and position) are applied per element inside the Graphic Design canvas, which is the next workspace milestone.</p></div>
        </div>
      )}

      {tab === 'materials' && (
        <div className="card stack">
          <div className="row wrap">{catalog?.materials.map((m) => <span key={m} className="chip">{m}</span>)}</div>
          <div className="panel-title" style={{ marginTop: 10 }}>Finishes</div>
          <div className="row wrap">{catalog?.finishes.map((m) => <span key={m} className="chip">{m}</span>)}</div>
          <p className="muted small">Materials are used by character garments and equipment, and by palettes as a finish.</p>
        </div>
      )}

      {editStyle && <StyleEditor base={editStyle.base} styles={styles.data ?? []} onClose={() => setEditStyle(null)} onSaved={(s) => { setEditStyle(null); styles.reload(); setSelected(s.id); }} />}
      {editPalette && <PaletteEditor base={editPalette.base} onClose={() => setEditPalette(null)} onSaved={() => { setEditPalette(null); palettes.reload(); }} />}
    </div>
  );
}
