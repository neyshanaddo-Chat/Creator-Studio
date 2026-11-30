import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, fmtDate, downloadUrl } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { Spinner, Field, AssetPicker, UploadButton, Modal, ErrorNote } from '../components/ui.jsx';
import { layerSvg, newLayer, applyBrand, fontsUsed, sanitizeDesign, COLOR_ROLES, DEFAULT_COLORS, starterLayouts } from '../../../shared/design.js';
import { measureFor, ensureFonts, fontsReady, withLines, rasterise, previewDataUrl } from '../lib/designRaster.js';

const TYPE_ICON = { rect: 'square', ellipse: 'circle', line: 'line', text: 'text', image: 'image' };
const isTyping = (el) => el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
const clampZoom = (z) => Math.min(4, Math.max(0.05, z));

/** Undo/redo history around a document. Rapid edits to the same field coalesce into one step. */
function useHistory(initial) {
  const [state, setState] = useState({ past: [], present: initial, future: [] });
  const last = useRef({ key: null, at: 0 });
  const commit = useCallback((next, coalesceKey) => {
    setState((s) => {
      const value = typeof next === 'function' ? next(s.present) : next;
      if (value === s.present) return s;
      const nowMs = Date.now();
      const merge = coalesceKey && last.current.key === coalesceKey && nowMs - last.current.at < 800;
      last.current = { key: coalesceKey, at: nowMs };
      return { past: merge ? s.past : [...s.past.slice(-99), s.present], present: value, future: [] };
    });
  }, []);
  const undo = useCallback(() => setState((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future] } : s)), []);
  const redo = useCallback(() => setState((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) } : s)), []);
  const reset = useCallback((v) => setState({ past: [], present: v, future: [] }), []);
  return { doc: state.present, commit, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}

/** Colour input with brand swatches. Picking a swatch binds the colour to that brand role. */
function BrandColour({ label, value, role, colors, onChange, allowNone }) {
  return (
    <div className="field">{label}
      <div className="row wrap" style={{ gap: 6 }}>
        {COLOR_ROLES.map((r) => (
          <button key={r} type="button" className={`swatch-btn ${role === r ? 'on' : ''}`} style={{ background: colors[r] }} title={`Brand ${r} (${colors[r]})`} aria-label={`Brand ${r}`} onClick={() => onChange(colors[r], r)} />
        ))}
        <input type="color" value={value ?? '#000000'} onChange={(e) => onChange(e.target.value, null)} aria-label={`${label} custom colour`} />
        {allowNone && <button type="button" className={`chip ${value === null ? 'on' : ''}`} onClick={() => onChange(null, null)}>None</button>}
      </div>
      <span className="faint small">{role ? `Linked to brand ${role}` : value ? `Custom ${value}` : 'No fill'}</span>
    </div>
  );
}

function NumberField({ label, value, onChange, step = 1, min, max, suffix }) {
  return (
    <label className="field">{label}
      <div className="row" style={{ gap: 4 }}>
        <input className="input" type="number" step={step} min={min} max={max} value={Number.isFinite(value) ? Math.round(value * 100) / 100 : ''} onChange={(e) => e.target.value !== '' && onChange(+e.target.value)} />
        {suffix && <span className="faint small">{suffix}</span>}
      </div>
    </label>
  );
}

export default function DesignEditor() {
  const { designId } = useParams();
  const { catalog, projectId, toast } = useApp();
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const [brands, setBrands] = useState([]);
  const [selected, setSelected] = useState(null);
  const [zoom, setZoom] = useState(null);
  const [guides, setGuides] = useState([]);
  const [picker, setPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(null);
  const [versionNote, setVersionNote] = useState(null);
  const [showVersions, setShowVersions] = useState(false);
  const [name, setName] = useState('');
  const [savedJson, setSavedJson] = useState('');
  const [fontTick, setFontTick] = useState(0);
  const { doc, commit, undo, redo, reset, canUndo, canRedo } = useHistory(null);
  const stageRef = useRef(null);
  const svgRef = useRef(null);
  const drag = useRef(null);
  const textRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const a = await api.get(`/designs/${designId}`);
      const d = sanitizeDesign(a.current.source);
      setAsset(a); setName(a.name); reset(d); setSavedJson(JSON.stringify(d));
      if (a.projectId) api.get('/brands', { projectId: a.projectId }).then(setBrands).catch(() => {});
    } catch (e) { setError(e); }
  }, [designId, reset]);
  useEffect(() => { load(); }, [load]);

  // Fonts: load what the document uses, then re-render once they arrive so wrapping uses real widths.
  const fontKey = doc ? fontsUsed(doc).join('|') : '';
  useEffect(() => { if (doc) fontsReady(doc).then(() => setFontTick((t) => t + 1)); /* eslint-disable-next-line */ }, [fontKey]);

  // Fit the canvas to the stage on first load.
  useEffect(() => {
    if (!doc || zoom !== null || !stageRef.current) return;
    const r = stageRef.current.getBoundingClientRect();
    setZoom(clampZoom(Math.min((r.width - 48) / doc.width, (Math.max(r.height, 480) - 48) / doc.height)));
  }, [doc, zoom]);

  const brand = brands.find((b) => b.id === doc?.brandId) ?? null;
  const colors = { ...DEFAULT_COLORS, ...(brand?.colors ?? {}) };
  const layer = doc?.layers.find((l) => l.id === selected) ?? null;
  const dirty = doc && (JSON.stringify(doc) !== savedJson || name !== asset?.name);
  const fonts = useMemo(() => catalog?.typography.flatMap((g) => g.fonts.map((f) => ({ ...f, group: g.group }))) ?? [], [catalog]);

  const setDoc = (patch, key) => commit((d) => ({ ...d, ...(typeof patch === 'function' ? patch(d) : patch) }), key);
  const updateLayer = (id, patch, key) => commit((d) => ({ ...d, layers: d.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }), key);
  const addLayer = (l) => { commit((d) => ({ ...d, layers: [...d.layers, l] })); setSelected(l.id); };
  const removeLayer = (id) => { commit((d) => ({ ...d, layers: d.layers.filter((l) => l.id !== id) })); setSelected(null); };
  const duplicateLayer = (id) => {
    const src = doc.layers.find((l) => l.id === id);
    if (!src) return;
    const copy = { ...newLayer(src.type, doc), ...src, id: newLayer(src.type, doc).id, name: `${src.name} copy`, x: src.x + 20, y: src.y + 20, locked: false };
    commit((d) => { const i = d.layers.findIndex((l) => l.id === id); const layers = [...d.layers]; layers.splice(i + 1, 0, copy); return { ...d, layers }; });
    setSelected(copy.id);
  };
  const reorder = (id, to) => commit((d) => {
    const i = d.layers.findIndex((l) => l.id === id);
    const layers = [...d.layers];
    const [l] = layers.splice(i, 1);
    const j = to === 'front' ? layers.length : to === 'back' ? 0 : Math.max(0, Math.min(layers.length, i + to));
    layers.splice(j, 0, l);
    return { ...d, layers };
  });
  const align = (how) => {
    if (!layer) return;
    const W = doc.width, H = doc.height;
    const p = { left: { x: 0 }, hcenter: { x: (W - layer.w) / 2 }, right: { x: W - layer.w }, top: { y: 0 }, vmiddle: { y: (H - layer.h) / 2 }, bottom: { y: H - layer.h } }[how];
    updateLayer(layer.id, Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Math.round(v)])));
  };

  // ---------- pointer interaction ----------
  const toDoc = (e) => {
    const pt = svgRef.current.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(svgRef.current.getScreenCTM().inverse());
  };
  const snapMove = (l, nx, ny) => {
    const tol = 8 / (zoom || 1);
    const xs = [0, doc.width / 2, doc.width], ys = [0, doc.height / 2, doc.height];
    for (const o of doc.layers) if (o.id !== l.id && !o.hidden) { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); }
    const found = [];
    const snap1 = (pos, size, targets, axis) => {
      for (const off of [0, size / 2, size]) {
        const t = targets.find((v) => Math.abs(pos + off - v) < tol);
        if (t !== undefined) { found.push({ axis, at: t }); return t - off; }
      }
      return pos;
    };
    const sx = snap1(nx, l.w, xs, 'x');
    const sy = snap1(ny, l.h, ys, 'y');
    setGuides(found);
    return { x: Math.round(sx), y: Math.round(sy) };
  };
  const onPointerDown = (e, handle) => {
    if (e.button !== 0) return;
    const p = toDoc(e);
    let target = layer;
    if (!handle) {
      const id = e.target.closest?.('[data-layer]')?.getAttribute('data-layer');
      target = doc.layers.find((l) => l.id === id && !l.locked) ?? null;
      setSelected(target?.id ?? null);
      if (!target) return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id: target.id, handle, start: p, orig: { ...target }, moved: false, base: doc };
  };
  const onPointerMove = (e) => {
    const g = drag.current;
    if (!g) return;
    const p = toDoc(e);
    const dx = p.x - g.start.x, dy = p.y - g.start.y;
    if (!g.moved && Math.hypot(dx, dy) * (zoom || 1) < 2) return;
    const o = g.orig;
    let patch;
    if (!g.handle) patch = e.altKey ? { x: Math.round(o.x + dx), y: Math.round(o.y + dy) } : snapMove(o, o.x + dx, o.y + dy);
    else {
      let { x, y, w, h } = o;
      if (g.handle.includes('e')) w = o.w + dx;
      if (g.handle.includes('s')) h = o.h + dy;
      if (g.handle.includes('w')) { w = o.w - dx; x = o.x + dx; }
      if (g.handle.includes('n')) { h = o.h - dy; y = o.y + dy; }
      if (e.shiftKey && o.w && o.h && g.handle.length === 2) { const ratio = o.w / o.h; if (Math.abs(w / ratio) > Math.abs(h)) h = w / ratio; else w = h * ratio; if (g.handle.includes('w')) x = o.x + o.w - w; if (g.handle.includes('n')) y = o.y + o.h - h; }
      const minSide = o.type === 'line' ? -1e5 : 4;
      if (w < minSide) { w = minSide; }
      if (h < minSide && o.type !== 'line') { h = minSide; }
      patch = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
      if (o.type === 'text' && g.handle.length === 2) patch.lines = null;
    }
    // Live update without stacking history; the step is committed on pointer up.
    g.moved = true;
    commit((d) => ({ ...d, layers: d.layers.map((l) => (l.id === g.id ? { ...l, ...patch } : l)) }), `drag-${g.id}-${g.start.x}`);
  };
  const onPointerUp = () => { drag.current = null; setGuides([]); };

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e) => {
      if (!doc || isTyping(document.activeElement) || document.querySelector('.modal-back')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(false); return; }
      if (!layer) return;
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateLayer(layer.id); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (!layer.locked) removeLayer(layer.id); return; }
      if (e.key === 'Escape') { setSelected(null); return; }
      const step = e.shiftKey ? 10 : 1;
      const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (mv && !layer.locked) { e.preventDefault(); updateLayer(layer.id, { x: layer.x + mv[0], y: layer.y + mv[1] }, `nudge-${layer.id}`); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const h = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  // ---------- save, versions, export ----------
  const save = async (asVersion, note) => {
    if (!doc || saving) return null;
    setSaving(true);
    try {
      await fontsReady(doc);
      const out = withLines(doc);
      let preview;
      try { preview = await previewDataUrl(out); } catch { /* preview is optional */ }
      const a = await api.put(`/designs/${asset.id}`, { doc: out, name: name.trim() || asset.name, preview, changes: note || (asVersion ? 'Saved version' : 'Saved') });
      setAsset(a); setSavedJson(JSON.stringify(doc)); setVersionNote(null);
      toast(`Saved as version ${a.currentVersion}`, 'ok');
      return a;
    } catch (e) { toast(e.message, 'error'); return null; } finally { setSaving(false); }
  };
  const restore = async (n) => {
    try {
      const a = await api.post(`/assets/${asset.id}/versions/${n}/restore`);
      const full = await api.get(`/designs/${a.id}`);
      const d = sanitizeDesign(full.current.source);
      setAsset(full); reset(d); setSavedJson(JSON.stringify(d)); setSelected(null);
      toast(`Restored version ${n} as version ${full.currentVersion}`, 'ok');
    } catch (e) { toast(e.message, 'error'); }
  };
  const runExport = async (fmt) => {
    setExporting(fmt);
    try {
      let a = asset;
      if (dirty) { a = await save(false, 'Saved before export'); if (!a) return; }
      let exp;
      if (fmt === 'svg' || fmt === 'json') exp = await api.post(`/designs/${a.id}/export`, { format: fmt });
      else {
        const mime = fmt === 'pdf' ? 'image/jpeg' : `image/${fmt}`;
        const blob = await rasterise(doc, { mime, scale: 1, quality: fmt === 'pdf' ? 0.95 : 0.92 });
        exp = await api.upload(`/designs/${a.id}/export-upload`, blob, { format: fmt });
      }
      downloadUrl(exp.downloadUrl, exp.name);
      toast(`Exported ${exp.name}`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setExporting(null); }
  };

  const changeBrand = (id) => {
    const b = brands.find((x) => x.id === id);
    if (!b) { setDoc({ brandId: null }); return; }
    commit((d) => applyBrand(d, b));
    toast(`Applied ${b.name}: linked colours and fonts updated`, 'ok');
  };
  const applyLayout = (lay) => {
    const base = { ...doc, layers: [...doc.layers, ...lay.layers], backgroundRole: lay.background ?? doc.backgroundRole };
    commit(applyBrand(base, brand ?? { id: doc.brandId, colors: DEFAULT_COLORS }));
  };
  const placeImage = (a) => {
    const side = Math.round(Math.min(doc.width, doc.height) * 0.5);
    addLayer(newLayer('image', doc, { assetId: a.id, name: a.name, w: side, h: side, x: Math.round((doc.width - side) / 2), y: Math.round((doc.height - side) / 2) }));
  };

  if (error) return <div className="page"><ErrorNote error={error} /><Link className="btn" to="/studio/graphic">Back to designs</Link></div>;
  if (!doc || !catalog) return <div className="page"><Spinner /></div>;
  void fontTick;

  const z = zoom ?? 0.5;
  const imageHref = (id) => `/api/assets/${id}/file`;
  const handles = layer && !layer.locked && !layer.hidden ? (layer.type === 'line' ? ['nw', 'se'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) : [];
  const hpos = (h) => ({ x: layer.x + (h.includes('w') ? 0 : h.includes('e') ? layer.w : layer.w / 2), y: layer.y + (h.includes('n') ? 0 : h.includes('s') ? layer.h : layer.h / 2) });
  const hs = 10 / z;
  const logo = brand?.logoAssetId;

  return (
    <div className="page design-page" style={{ maxWidth: 'none' }}>
      <div className="design-bar card">
        <Link className="btn ghost sm" to="/studio/graphic" onClick={(e) => { if (dirty && !window.confirm('Leave without saving your changes?')) e.preventDefault(); }}><Icon name="chevron" size={14} className="flip" /> Designs</Link>
        <input className="input design-name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Design name" />
        <span className="faint small">{doc.width} × {doc.height} · v{asset.currentVersion}</span>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost icon-only" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" size={16} /></button>
          <button className="btn sm ghost icon-only" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon name="redo" size={16} /></button>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost" onClick={() => setZoom(clampZoom(z / 1.25))} aria-label="Zoom out">−</button>
          <button className="btn sm ghost mono" onClick={() => setZoom(null)} title="Fit to screen">{Math.round(z * 100)}%</button>
          <button className="btn sm ghost" onClick={() => setZoom(clampZoom(z * 1.25))} aria-label="Zoom in">+</button>
        </div>
        <div style={{ flex: 1 }} />
        {dirty && <span className="pill warn">Unsaved</span>}
        <button className="btn sm" onClick={() => setShowVersions(true)}><Icon name="history" size={14} /> Versions</button>
        <button className="btn sm" onClick={() => save(false)} disabled={saving || !dirty}>{saving ? <Spinner /> : null}Save</button>
        <button className="btn sm primary" onClick={() => setVersionNote('')} disabled={saving}>Save version</button>
      </div>

      <div className="design-grid">
        {/* Left: insert and layers */}
        <aside className="card stack design-side">
          <div className="panel-title" style={{ margin: 0 }}>Insert</div>
          <div className="grid cols-2" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => addLayer(newLayer('text', doc, { color: colors.primary, colorRole: 'primary', fontFamily: brand?.typography?.headingGoogle ?? 'Inter' }))}><Icon name="text" size={14} /> Text</button>
            <button className="btn sm" onClick={() => addLayer(newLayer('rect', doc, { fill: colors.accent, fillRole: 'accent' }))}><Icon name="square" size={14} /> Rectangle</button>
            <button className="btn sm" onClick={() => addLayer(newLayer('ellipse', doc, { fill: colors.secondary, fillRole: 'secondary' }))}><Icon name="circle" size={14} /> Ellipse</button>
            <button className="btn sm" onClick={() => addLayer(newLayer('line', doc, { stroke: colors.primary, strokeRole: 'primary' }))}><Icon name="line" size={14} /> Line</button>
            <button className="btn sm" onClick={() => setPicker(true)}><Icon name="image" size={14} /> Image</button>
            <UploadButton className="btn sm" projectId={asset.projectId ?? projectId} workspace="graphic" type="image" label="Upload" accept="image/*" onUploaded={placeImage} />
            {logo && <button className="btn sm" style={{ gridColumn: '1 / -1' }} onClick={() => placeImage({ id: logo, name: `${brand.name} logo` })}><Icon name="graphic" size={14} /> Brand logo</button>}
          </div>
          <div className="panel-title" style={{ margin: '8px 0 0' }}>Starter layouts</div>
          <div className="row wrap" style={{ gap: 6 }}>
            {starterLayouts(doc).filter((l) => l.id !== 'blank').map((l) => <button key={l.id} className="chip" onClick={() => applyLayout(l)}>{l.name}</button>)}
          </div>
          <div className="panel-title" style={{ margin: '8px 0 0' }}>Layers</div>
          {doc.layers.length === 0 && <p className="faint small">No layers yet. Insert text, shapes or images.</p>}
          <div className="stack tight" role="list" aria-label="Layers">
            {[...doc.layers].reverse().map((l) => (
              <div key={l.id} role="listitem" className={`layer-row ${selected === l.id ? 'on' : ''} ${l.hidden ? 'dim' : ''}`} onClick={() => setSelected(l.id)}>
                <Icon name={TYPE_ICON[l.type]} size={14} />
                <span className="layer-name">{l.type === 'text' ? (l.name === 'Text' ? l.text.slice(0, 24) || 'Text' : l.name) : l.name}</span>
                <button className="btn ghost icon-only xs" title={l.hidden ? 'Show' : 'Hide'} aria-label={l.hidden ? `Show ${l.name}` : `Hide ${l.name}`} onClick={(e) => { e.stopPropagation(); updateLayer(l.id, { hidden: !l.hidden }); }}><Icon name={l.hidden ? 'eye-off' : 'eye'} size={13} /></button>
                <button className="btn ghost icon-only xs" title={l.locked ? 'Unlock' : 'Lock'} aria-label={l.locked ? `Unlock ${l.name}` : `Lock ${l.name}`} onClick={(e) => { e.stopPropagation(); updateLayer(l.id, { locked: !l.locked }); }}><Icon name={l.locked ? 'lock' : 'unlock'} size={13} /></button>
              </div>
            ))}
          </div>
        </aside>

        {/* Centre: canvas */}
        <div className="design-stage" ref={stageRef} onPointerDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
          <svg
            ref={svgRef}
            className="design-canvas"
            width={doc.width * z}
            height={doc.height * z}
            viewBox={`0 0 ${doc.width} ${doc.height}`}
            onPointerDown={(e) => onPointerDown(e)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={() => layer?.type === 'text' && textRef.current?.focus()}
            role="img"
            aria-label={`${name} canvas`}
          >
            <rect width={doc.width} height={doc.height} fill={doc.background ?? 'none'} />
            {doc.layers.map((l) => (
              <g key={l.id} className={l.locked ? 'locked' : 'hit'}>
                <g dangerouslySetInnerHTML={{ __html: layerSvg(l, { imageHref, measureLayer: measureFor }) }} />
                {/* Text is hard to grab by its glyphs alone, so its box is clickable too. */}
                {l.type === 'text' && !l.hidden && <rect data-layer={l.id} x={l.x} y={l.y} width={Math.max(l.w, 1)} height={Math.max(l.h, 1)} fill="transparent" transform={l.rotation ? `rotate(${l.rotation} ${l.x + l.w / 2} ${l.y + l.h / 2})` : undefined} />}
              </g>
            ))}
            {guides.map((g, i) => (g.axis === 'x'
              ? <line key={i} x1={g.at} x2={g.at} y1={0} y2={doc.height} stroke="#ff2d87" strokeWidth={1 / z} pointerEvents="none" />
              : <line key={i} y1={g.at} y2={g.at} x1={0} x2={doc.width} stroke="#ff2d87" strokeWidth={1 / z} pointerEvents="none" />))}
            {layer && !layer.hidden && (
              <g transform={layer.rotation ? `rotate(${layer.rotation} ${layer.x + layer.w / 2} ${layer.y + layer.h / 2})` : undefined}>
                {layer.type === 'line'
                  ? <line x1={layer.x} y1={layer.y} x2={layer.x + layer.w} y2={layer.y + layer.h} stroke="#3d8bff" strokeWidth={1.5 / z} strokeDasharray={`${4 / z}`} pointerEvents="none" />
                  : <rect x={layer.x} y={layer.y} width={Math.max(layer.w, 0)} height={Math.max(layer.h, 0)} fill="none" stroke={layer.locked ? '#999' : '#3d8bff'} strokeWidth={1.5 / z} pointerEvents="none" />}
                {handles.map((h) => {
                  const p = layer.type === 'line' ? (h === 'nw' ? { x: layer.x, y: layer.y } : { x: layer.x + layer.w, y: layer.y + layer.h }) : hpos(h);
                  return <rect key={h} data-handle={h} className={`handle h-${h}`} x={p.x - hs / 2} y={p.y - hs / 2} width={hs} height={hs} fill="#fff" stroke="#3d8bff" strokeWidth={1.5 / z} onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, layer.type === 'line' ? (h === 'nw' ? 'nw' : 'se') : h); }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} />;
                })}
              </g>
            )}
          </svg>
        </div>

        {/* Right: properties */}
        <aside className="card stack design-side">
          {!layer ? (
            <>
              <div className="panel-title" style={{ margin: 0 }}>Design</div>
              <div className="grid cols-2" style={{ gap: 8 }}>
                <NumberField label="Width" value={doc.width} min={16} max={8000} onChange={(v) => setDoc({ width: Math.round(v) }, 'w')} suffix="px" />
                <NumberField label="Height" value={doc.height} min={16} max={8000} onChange={(v) => setDoc({ height: Math.round(v) }, 'h')} suffix="px" />
              </div>
              <BrandColour label="Background" value={doc.background} role={doc.backgroundRole} colors={colors} onChange={(c, r) => setDoc({ background: c ?? '#ffffff', backgroundRole: r }, 'bg')} />
              <div className="panel-title" style={{ margin: '8px 0 0' }}>Brand</div>
              <Field label="Brand identity" hint="Applying a brand updates every colour and font linked to a brand role.">
                <select className="input" value={doc.brandId ?? ''} onChange={(e) => changeBrand(e.target.value)}>
                  <option value="">No brand</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </Field>
              {brand && <button className="btn sm" onClick={() => changeBrand(brand.id)}>Re-apply {brand.name}</button>}
              {!brands.length && <p className="faint small">No brands in this project. <Link to="/studio/graphic?tab=brands">Create one</Link> to apply colours, fonts and a logo.</p>}
              <div className="panel-title" style={{ margin: '8px 0 0' }}>Export</div>
              <div className="row wrap" style={{ gap: 6 }}>
                {['png', 'jpeg', 'webp', 'pdf', 'svg', 'json'].map((f) => <button key={f} className="btn sm" disabled={!!exporting} onClick={() => runExport(f)}>{exporting === f ? <Spinner /> : null}{f.toUpperCase()}</button>)}
              </div>
              <p className="faint small">PNG, JPEG, WebP and PDF are rendered at full size ({doc.width} × {doc.height}). SVG keeps shapes and text as vectors. JSON is the editable document.</p>
              <div className="panel-title" style={{ margin: '8px 0 0' }}>Shortcuts</div>
              <p className="faint small">Click to select, drag to move (Alt disables snapping), drag handles to resize (Shift keeps proportions). Arrows nudge, Delete removes, Ctrl+D duplicates, Ctrl+Z undoes, Ctrl+S saves.</p>
            </>
          ) : (
            <>
              <div className="row between"><div className="panel-title" style={{ margin: 0 }}>{layer.type} layer</div>
                <div className="row" style={{ gap: 2 }}>
                  <button className="btn ghost icon-only xs" title="Duplicate (Ctrl+D)" aria-label="Duplicate layer" onClick={() => duplicateLayer(layer.id)}><Icon name="copy" size={14} /></button>
                  <button className="btn ghost icon-only xs" title="Delete" aria-label="Delete layer" disabled={layer.locked} onClick={() => removeLayer(layer.id)}><Icon name="trash" size={14} /></button>
                </div>
              </div>
              <Field label="Layer name"><input className="input" value={layer.name} onChange={(e) => updateLayer(layer.id, { name: e.target.value }, `name-${layer.id}`)} /></Field>
              {layer.type === 'text' && (
                <Field label="Text"><textarea ref={textRef} className="input" style={{ minHeight: 90 }} value={layer.text} onChange={(e) => updateLayer(layer.id, { text: e.target.value, lines: null }, `text-${layer.id}`)} /></Field>
              )}
              <div className="row wrap" style={{ gap: 4 }} aria-label="Align to canvas">
                {['left', 'hcenter', 'right', 'top', 'vmiddle', 'bottom'].map((a) => <button key={a} className="btn ghost icon-only xs" title={`Align ${a.replace('h', 'horizontal ').replace('v', 'vertical ')}`} aria-label={`Align ${a}`} onClick={() => align(a)}><Icon name={`align-${a}`} size={15} /></button>)}
                <span style={{ width: 8 }} />
                <button className="btn ghost icon-only xs" title="Bring to front" aria-label="Bring to front" onClick={() => reorder(layer.id, 'front')}><Icon name="to-front" size={15} /></button>
                <button className="btn ghost icon-only xs" title="Forward" aria-label="Bring forward" onClick={() => reorder(layer.id, 1)}><Icon name="up" size={15} /></button>
                <button className="btn ghost icon-only xs" title="Backward" aria-label="Send backward" onClick={() => reorder(layer.id, -1)}><Icon name="down" size={15} /></button>
                <button className="btn ghost icon-only xs" title="Send to back" aria-label="Send to back" onClick={() => reorder(layer.id, 'back')}><Icon name="to-back" size={15} /></button>
              </div>
              <div className="grid cols-2" style={{ gap: 8 }}>
                <NumberField label="X" value={layer.x} onChange={(v) => updateLayer(layer.id, { x: v }, `x-${layer.id}`)} />
                <NumberField label="Y" value={layer.y} onChange={(v) => updateLayer(layer.id, { y: v }, `y-${layer.id}`)} />
                <NumberField label="Width" value={layer.w} onChange={(v) => updateLayer(layer.id, { w: v, lines: null }, `w-${layer.id}`)} />
                <NumberField label={layer.type === 'line' ? 'Height (slope)' : 'Height'} value={layer.h} onChange={(v) => updateLayer(layer.id, { h: v }, `h-${layer.id}`)} />
                <NumberField label="Rotation" value={layer.rotation} min={-360} max={360} onChange={(v) => updateLayer(layer.id, { rotation: v }, `r-${layer.id}`)} suffix="°" />
                <NumberField label="Opacity" value={Math.round(layer.opacity * 100)} min={0} max={100} onChange={(v) => updateLayer(layer.id, { opacity: Math.min(1, Math.max(0, v / 100)) }, `o-${layer.id}`)} suffix="%" />
              </div>

              {layer.type === 'text' && (
                <>
                  <Field label="Font">
                    <select className="input" value={layer.fontRole ? `role:${layer.fontRole}` : layer.fontFamily} onChange={(e) => {
                      const v = e.target.value;
                      if (v.startsWith('role:')) { const role = v.slice(5); const fam = brand?.typography?.[`${role}Google`] ?? layer.fontFamily; updateLayer(layer.id, { fontRole: role, fontFamily: fam, lines: null }); ensureFonts([fam]); }
                      else { updateLayer(layer.id, { fontFamily: v, fontRole: null, lines: null }); ensureFonts([v]); }
                    }}>
                      <optgroup label="Brand">
                        <option value="role:heading">Brand heading{brand?.typography?.headingGoogle ? ` (${brand.typography.headingGoogle})` : ''}</option>
                        <option value="role:body">Brand body{brand?.typography?.bodyGoogle ? ` (${brand.typography.bodyGoogle})` : ''}</option>
                      </optgroup>
                      <option value="Inter">Inter</option>
                      {catalog.typography.map((g) => <optgroup key={g.group} label={g.group}>{g.fonts.map((f) => <option key={f.google} value={f.google}>{f.google}</option>)}</optgroup>)}
                    </select>
                  </Field>
                  <div className="grid cols-2" style={{ gap: 8 }}>
                    <NumberField label="Size" value={layer.fontSize} min={4} max={2000} onChange={(v) => updateLayer(layer.id, { fontSize: v, lines: null }, `fs-${layer.id}`)} suffix="px" />
                    <label className="field">Weight
                      <select className="input" value={layer.fontWeight} onChange={(e) => updateLayer(layer.id, { fontWeight: +e.target.value, lines: null })}>
                        {[300, 400, 500, 600, 700, 800, 900].map((w) => <option key={w} value={w}>{w}</option>)}
                      </select>
                    </label>
                    <NumberField label="Line height" value={layer.lineHeight} step={0.05} min={0.6} max={4} onChange={(v) => updateLayer(layer.id, { lineHeight: v }, `lh-${layer.id}`)} />
                    <NumberField label="Letter spacing" value={layer.letterSpacing} step={0.5} onChange={(v) => updateLayer(layer.id, { letterSpacing: v, lines: null }, `ls-${layer.id}`)} suffix="px" />
                  </div>
                  <div className="row wrap" style={{ gap: 6 }}>
                    {['left', 'center', 'right'].map((a) => <button key={a} className={`chip ${layer.align === a ? 'on' : ''}`} onClick={() => updateLayer(layer.id, { align: a })}>{a}</button>)}
                    <button className={`chip ${layer.italic ? 'on' : ''}`} onClick={() => updateLayer(layer.id, { italic: !layer.italic, lines: null })}>Italic</button>
                    <button className={`chip ${layer.uppercase ? 'on' : ''}`} onClick={() => updateLayer(layer.id, { uppercase: !layer.uppercase, lines: null })}>Uppercase</button>
                  </div>
                  <BrandColour label="Text colour" value={layer.color} role={layer.colorRole} colors={colors} onChange={(c, r) => updateLayer(layer.id, { color: c, colorRole: r }, `c-${layer.id}`)} />
                </>
              )}

              {(layer.type === 'rect' || layer.type === 'ellipse') && (
                <>
                  <BrandColour label="Fill" value={layer.fill} role={layer.fillRole} colors={colors} allowNone onChange={(c, r) => updateLayer(layer.id, { fill: c, fillRole: r }, `f-${layer.id}`)} />
                  {layer.type === 'rect' && <NumberField label="Corner radius" value={layer.radius} min={0} onChange={(v) => updateLayer(layer.id, { radius: v }, `rad-${layer.id}`)} suffix="px" />}
                </>
              )}
              {['rect', 'ellipse', 'line'].includes(layer.type) && (
                <>
                  <NumberField label={layer.type === 'line' ? 'Thickness' : 'Border width'} value={layer.strokeWidth} min={0} onChange={(v) => updateLayer(layer.id, { strokeWidth: v }, `sw-${layer.id}`)} suffix="px" />
                  {(layer.type === 'line' || layer.strokeWidth > 0) && <BrandColour label={layer.type === 'line' ? 'Colour' : 'Border colour'} value={layer.stroke} role={layer.strokeRole} colors={colors} onChange={(c, r) => updateLayer(layer.id, { stroke: c ?? '#000000', strokeRole: r }, `s-${layer.id}`)} />}
                </>
              )}
              {layer.type === 'image' && (
                <>
                  <Field label="Fit">
                    <div className="row" style={{ gap: 6 }}>{['cover', 'contain'].map((f) => <button key={f} className={`chip ${layer.fit === f ? 'on' : ''}`} onClick={() => updateLayer(layer.id, { fit: f })}>{f === 'cover' ? 'Fill frame' : 'Fit inside'}</button>)}</div>
                  </Field>
                  <Field label="Mask">
                    <div className="row" style={{ gap: 6 }}>{[['none', 'None'], ['rounded', 'Rounded'], ['circle', 'Circle']].map(([m, l]) => <button key={m} className={`chip ${layer.mask === m ? 'on' : ''}`} onClick={() => updateLayer(layer.id, { mask: m })}>{l}</button>)}</div>
                  </Field>
                  {layer.mask === 'rounded' && <NumberField label="Corner radius" value={layer.radius} min={0} onChange={(v) => updateLayer(layer.id, { radius: v }, `rad-${layer.id}`)} suffix="px" />}
                  <button className="btn sm" onClick={() => setPicker(layer.id)}>Replace image</button>
                </>
              )}
              <div className="row" style={{ gap: 6 }}>
                <button className="btn sm ghost" onClick={() => updateLayer(layer.id, { locked: !layer.locked })}><Icon name={layer.locked ? 'unlock' : 'lock'} size={14} /> {layer.locked ? 'Unlock' : 'Lock'}</button>
                <button className="btn sm ghost" onClick={() => updateLayer(layer.id, { hidden: !layer.hidden })}><Icon name={layer.hidden ? 'eye' : 'eye-off'} size={14} /> {layer.hidden ? 'Show' : 'Hide'}</button>
              </div>
              <button className="btn sm ghost" onClick={() => setSelected(null)}>Done</button>
            </>
          )}
        </aside>
      </div>

      {picker && (
        <AssetPicker
          title="Place an image from the asset library"
          projectId={asset.projectId}
          types={['image', 'illustration', 'logo', 'icon', 'background', 'texture', 'character']}
          onClose={() => setPicker(false)}
          onPick={([a]) => {
            if (!a.previewUrl && !a.fileUrl) { toast('That asset has no image file.', 'error'); return; }
            if (typeof picker === 'string') updateLayer(picker, { assetId: a.id, name: a.name });
            else placeImage(a);
            setPicker(false);
          }}
        />
      )}
      {versionNote !== null && (
        <Modal title="Save a version" onClose={() => setVersionNote(null)} footer={<><button className="btn ghost" onClick={() => setVersionNote(null)}>Cancel</button><button className="btn primary" disabled={saving} onClick={() => save(true, versionNote.trim() || 'Saved version')}>Save version</button></>}>
          <Field label="What changed?" hint="Shown in the version history."><input className="input" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} placeholder="Swapped hero image, tightened headline" onKeyDown={(e) => e.key === 'Enter' && save(true, versionNote.trim() || 'Saved version')} /></Field>
        </Modal>
      )}
      {showVersions && (
        <Modal title="Version history" onClose={() => setShowVersions(false)}>
          <p className="muted small">Every save adds a version. Restoring copies an earlier version into a new one, so nothing is lost.</p>
          {asset.versions.map((v) => (
            <div key={v.id} className="row" style={{ borderBottom: '1px solid var(--border)', padding: '8px 0' }}>
              {v.preview ? <img src={`/api/assets/${asset.id}/file?v=${v.versionNumber}&preview=1`} alt="" style={{ width: 56, height: 56, objectFit: 'contain', background: 'var(--bg-panel)', borderRadius: 6 }} /> : <div className="thumb" style={{ width: 56 }} />}
              <span style={{ flex: 1 }}><strong>v{v.versionNumber}</strong> <span className="faint small">{v.changes} · {fmtDate(v.createdAt)}</span></span>
              {v.versionNumber === asset.currentVersion ? <span className="pill">Current</span> : <button className="btn sm" onClick={() => { setShowVersions(false); restore(v.versionNumber); }}>Restore</button>}
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}

