import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, fmtDate, downloadUrl, pollGeneration } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { useHistory } from '../lib/useHistory.js';
import { Spinner, Field, AssetPicker, Modal, ErrorNote, ColourField } from '../components/ui.jsx';
import { ProviderSelect, GenerationStatus } from '../components/GenerateControls.jsx';
import NeedProject from '../components/NeedProject.jsx';
import {
  PLATFORMS, COMPONENTS, COLOR_ROLES, ICONS, H_CONSTRAINTS, V_CONSTRAINTS, TRANSITIONS, sanitizeApp, appTemplates, renderScreenHtml,
  newElement, applyBrandToApp, uid, baseFrame, hexOf, auditScreen, auditApp, flowSvg, checkJourney,
} from '../../../shared/appdesign.js';

const imageUrl = (id) => `/api/assets/${id}/file`;
const clone = (o) => JSON.parse(JSON.stringify(o));
const isTyping = (el) => el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
const GROUPS = ['Content', 'Controls', 'Media', 'Layout', 'Navigation', 'Data'];

/** A screen rendered by the shared renderer in a sandboxed frame (no scripts run inside). */
function ScreenFrame({ doc, screen, width, height, scale = 1, interactive = false, onFrame, className }) {
  const html = useMemo(() => renderScreenHtml(doc, screen, { imageUrl, editor: !interactive }), [doc, screen, interactive]);
  const ref = useRef(null);
  return (
    <div className={className} style={{ width: width * scale, height: height * scale, overflow: 'hidden', flex: 'none' }}>
      <iframe ref={ref} title={`${screen.name} screen`} sandbox="allow-same-origin" srcDoc={html} onLoad={() => onFrame?.(ref.current)}
        style={{ width, height, transform: `scale(${scale})`, transformOrigin: '0 0', border: 0, display: 'block', background: '#fff', pointerEvents: interactive ? 'auto' : 'none' }} />
    </div>
  );
}

/** Colour picker for a prop: token roles first, then a custom colour. */
function ColorProp({ label, value, doc, onChange }) {
  return (
    <div className="field">{label}
      <div className="row wrap" style={{ gap: 5 }}>
        {COLOR_ROLES.map((r) => <button key={r} type="button" className={`swatch-btn ${value === r ? 'on' : ''}`} style={{ background: doc.tokens.colors[r], width: 22, height: 22 }} title={`Token ${r}`} aria-label={`Token ${r}`} onClick={() => onChange(r)} />)}
        <input type="color" value={hexOf(doc, value)} onChange={(e) => onChange(e.target.value)} aria-label={`${label} custom colour`} />
      </div>
      <span className="faint small">{COLOR_ROLES.includes(value) ? `Token: ${value}` : `Custom ${value}`}</span>
    </div>
  );
}

/** One form control for a component prop, built from the component library spec. */
function PropEditor({ spec, value, onChange, doc, onPickImage, k }) {
  switch (spec.kind) {
    case 'text': return <Field label={spec.label}><input className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>;
    case 'textarea': return <Field label={spec.label}><textarea className="input" style={{ minHeight: 70 }} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>;
    case 'number': return <Field label={spec.label}><input className="input" type="number" min={spec.min} max={spec.max} value={value} onChange={(e) => e.target.value !== '' && onChange(+e.target.value)} /></Field>;
    case 'select': return <div className="field">{spec.label}<div className="row wrap" style={{ gap: 6 }}>{spec.options.map((o) => <button type="button" key={o} className={`chip ${value === o ? 'on' : ''}`} onClick={() => onChange(o)}>{o}</button>)}</div></div>;
    case 'toggle': return <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} /> {spec.label}</label>;
    case 'color': return <ColorProp label={spec.label} value={value} doc={doc} onChange={onChange} />;
    case 'icon': return <Field label={spec.label}><select className="input" value={value} onChange={(e) => onChange(e.target.value)}>{['none', ...Object.keys(ICONS)].map((i) => <option key={i} value={i}>{i}</option>)}</select></Field>;
    case 'screen': return <Field label={spec.label}><select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}><option value="">No link</option>{doc.screens.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>;
    case 'component': return <Field label={spec.label}><select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}><option value="">Choose…</option>{doc.components.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>;
    case 'image': return (
      <div className="field">{spec.label}
        <div className="row" style={{ gap: 8 }}>
          {value ? <img src={imageUrl(value)} alt="" className="field-thumb" /> : <div className="field-thumb empty-thumb"><Icon name="image" size={16} /></div>}
          <button type="button" className="btn sm" onClick={() => onPickImage(onChange)}>{value ? 'Replace' : 'Choose'}</button>
          {value && <button type="button" className="btn sm ghost" onClick={() => onChange(null)}>Remove</button>}
        </div>
      </div>
    );
    case 'list': {
      const items = value ?? [];
      const set = (i, patch) => onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
      return (
        <div className="field">{spec.label}
          <div className="stack tight">
            {items.map((it, i) => (
              <details key={it.id} className="list-editor" open={items.length <= 2}>
                <summary><span>{it.label || it.title || `Item ${i + 1}`}</span>
                  <button type="button" className="btn ghost icon-only xs" aria-label="Remove item" onClick={(e) => { e.preventDefault(); onChange(items.filter((_, j) => j !== i)); }}><Icon name="trash" size={13} /></button>
                </summary>
                <div className="stack tight" style={{ paddingTop: 8 }}>
                  {Object.entries(spec.of).map(([fk, fs]) => <PropEditor key={fk} k={`${k}-${i}-${fk}`} spec={fs} value={it[fk]} doc={doc} onPickImage={onPickImage} onChange={(v) => set(i, { [fk]: v })} />)}
                </div>
              </details>
            ))}
            {items.length < (spec.max ?? 12) && <button type="button" className="btn sm" onClick={() => onChange([...items, { id: uid('i'), ...Object.fromEntries(Object.entries(spec.of).map(([fk, fs]) => [fk, fs.kind === 'text' ? fs.d ?? '' : fs.kind === 'icon' ? fs.d : null])) }])}><Icon name="plus" size={13} /> Add</button>}
          </div>
        </div>
      );
    }
    default: return null;
  }
}

/** Design canvas: rendered screen with a selection and drag/resize overlay. */
function DesignCanvas({ doc, screen, selection, setSelection, onChangeElements, zoom }) {
  const f = baseFrame(doc);
  const overlay = useRef(null);
  const drag = useRef(null);
  const [guides, setGuides] = useState([]);
  const els = screen.elements;
  const toDoc = (e) => { const r = overlay.current.getBoundingClientRect(); return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }; };
  const hit = (pt) => { for (let i = els.length - 1; i >= 0; i--) { const el = els[i]; if (!el.hidden && pt.x >= el.x && pt.x <= el.x + el.w && pt.y >= el.y && pt.y <= el.y + el.h) return el; } return null; };

  const snap = (moving, nx, ny) => {
    const tol = 6 / zoom;
    const xs = [0, f.w / 2, f.w, 16, f.w - 16], ys = [0, f.h / 2];
    for (const o of els) if (o.id !== moving.id && !o.hidden) { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); }
    const found = [];
    const one = (pos, size, targets, axis) => {
      for (const off of [0, size / 2, size]) { const t = targets.find((v) => Math.abs(pos + off - v) < tol); if (t !== undefined) { found.push({ axis, at: t }); return t - off; } }
      return pos;
    };
    const x = one(nx, moving.w, xs, 'x'), y = one(ny, moving.h, ys, 'y');
    setGuides(found);
    return { x: Math.round(x), y: Math.round(y) };
  };

  const onDown = (e, handle) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = toDoc(e);
    let target = handle ? els.find((x) => x.id === selection[0]) : hit(pt);
    if (!target) { setSelection([]); return; }
    if (!handle) {
      if (e.shiftKey) { setSelection(selection.includes(target.id) ? selection.filter((id) => id !== target.id) : [...selection, target.id]); return; }
      if (!selection.includes(target.id)) setSelection([target.id]);
    }
    if (target.locked) return;
    drag.current = { id: target.id, handle, start: pt, orig: { x: target.x, y: target.y, w: target.w, h: target.h }, moved: false };
    overlay.current.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const pt = toDoc(e);
    const dx = pt.x - d.start.x, dy = pt.y - d.start.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 2) return;
    d.moved = true;
    const el = els.find((x) => x.id === d.id);
    let patch;
    if (!d.handle) patch = snap(el, d.orig.x + dx, d.orig.y + dy);
    else {
      let { x, y, w, h } = d.orig;
      if (d.handle.includes('e')) w = Math.max(1, d.orig.w + dx);
      if (d.handle.includes('s')) h = Math.max(1, d.orig.h + dy);
      if (d.handle.includes('w')) { w = Math.max(1, d.orig.w - dx); x = d.orig.x + d.orig.w - w; }
      if (d.handle.includes('n')) { h = Math.max(1, d.orig.h - dy); y = d.orig.y + d.orig.h - h; }
      patch = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
    }
    onChangeElements((list) => list.map((x) => (x.id === d.id ? { ...x, ...patch } : x)), `drag-${d.id}`);
  };
  const onUp = () => { drag.current = null; setGuides([]); };
  const sel = els.filter((e) => selection.includes(e.id));
  const H = screen.height;
  return (
    <div style={{ width: f.w * zoom, height: H * zoom, position: 'relative', margin: '0 auto', boxShadow: '0 10px 40px rgba(0,0,0,.18)', borderRadius: 6, overflow: 'hidden' }}>
      <ScreenFrame doc={doc} screen={screen} width={f.w} height={H} scale={zoom} />
      <div ref={overlay} className="app-overlay" data-testid="app-canvas" onPointerDown={(e) => onDown(e, null)} onPointerMove={onMove} onPointerUp={onUp}
        style={{ position: 'absolute', inset: 0, cursor: 'default', touchAction: 'none' }}>
        {sel.map((el) => (
          <div key={el.id} className="app-sel" style={{ left: el.x * zoom, top: el.y * zoom, width: el.w * zoom, height: el.h * zoom }}>
            {sel.length === 1 && !el.locked && ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((hd) => <span key={hd} className={`app-handle ${hd}`} onPointerDown={(e) => onDown(e, hd)} />)}
          </div>
        ))}
        {guides.map((g, i) => <div key={i} className="app-guide" style={g.axis === 'x' ? { left: g.at * zoom, top: 0, bottom: 0, width: 1 } : { top: g.at * zoom, left: 0, right: 0, height: 1 }} />)}
        <div className="app-fold" style={{ top: f.h * zoom }} title="Bottom of the first screenful" />
      </div>
    </div>
  );
}

/** Clickable prototype: follows the interactions with transitions, like the exported HTML. */
function Prototype({ doc, frame, startId, onNavigate }) {
  const [stack, setStack] = useState([startId]);
  const [transition, setTransition] = useState('none');
  const [box, setBox] = useState({ w: 0, h: 0 });
  const wrap = useRef(null);
  useEffect(() => { setStack([startId]); }, [startId]);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);
  const current = doc.screens.find((s) => s.id === stack.at(-1)) ?? doc.screens[0];
  useEffect(() => { onNavigate?.(current.id); }, [current.id, onNavigate]);
  const scale = box.w ? Math.min(1, (box.w - 32) / frame.w, (box.h - 80) / frame.h) : 0.5;
  const onFrame = (iframe) => {
    const d = iframe?.contentDocument;
    if (!d) return;
    if (transition !== 'none') d.documentElement.className = `enter-${transition}`;
    d.addEventListener('click', (e) => {
      const t = e.target.closest('[data-goto], [data-back], [data-url]');
      if (e.target.closest('a, button, label')) e.preventDefault();
      if (!t) return;
      if (t.dataset.back) { setTransition('fade'); setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)); }
      else if (t.dataset.url) window.open(t.dataset.url, '_blank', 'noopener');
      else if (t.dataset.goto) { setTransition(t.dataset.transition || 'push'); setStack((s) => [...s, t.dataset.goto]); }
    });
  };
  return (
    <div ref={wrap} className="stack" style={{ alignItems: 'center', height: '100%', padding: 16 }}>
      <div className="row" style={{ gap: 8 }}>
        <span className="pill" data-testid="proto-screen">{current.name}</span>
        <button className="btn sm ghost" onClick={() => { setTransition('fade'); setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)); }} disabled={stack.length < 2}>Back</button>
        <button className="btn sm ghost" onClick={() => { setTransition('none'); setStack([startId]); }}>Restart</button>
      </div>
      <div style={{ borderRadius: 18, overflow: 'hidden', boxShadow: '0 12px 50px rgba(0,0,0,.25)', border: '6px solid #111' }}>
        <div style={{ width: frame.w * scale, height: frame.h * scale, overflowY: 'auto', overflowX: 'hidden' }}>
          <ScreenFrame key={`${current.id}-${stack.length}`} doc={doc} screen={current} width={frame.w} height={Math.max(frame.h, current.height)} scale={scale} interactive onFrame={onFrame} />
        </div>
      </div>
      <p className="faint small">Tap elements that have interactions. {frame.label} {frame.w}×{frame.h}.</p>
    </div>
  );
}

function FlowView({ doc, setDoc, onOpenScreen }) {
  const [active, setActive] = useState(doc.journeys[0]?.id ?? null);
  const j = doc.journeys.find((x) => x.id === active);
  const svg = useMemo(() => flowSvg(doc, { highlight: j?.steps ?? [] }), [doc, j]);
  const checks = j ? checkJourney(doc, j) : [];
  const name = (id) => doc.screens.find((s) => s.id === id)?.name ?? '?';
  const updateJ = (fn) => setDoc((d) => { const x = d.journeys.find((y) => y.id === active); if (x) fn(x); return d; });
  return (
    <div className="stack" style={{ padding: 16, overflow: 'auto', height: '100%' }}>
      <div className="panel-title" style={{ margin: 0 }}>User flow</div>
      <p className="faint small" style={{ margin: 0 }}>Built from the interactions on each screen. The filled box is the start screen; dashed boxes cannot be reached from it.</p>
      <div className="flow-svg" data-testid="flow-svg" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="row wrap" style={{ gap: 6 }}>{doc.screens.map((s) => <button key={s.id} className="chip" onClick={() => onOpenScreen(s.id)}>{s.name}</button>)}</div>
      <div className="row between"><div className="panel-title" style={{ margin: 0 }}>User journeys</div>
        <button className="btn sm" onClick={() => { const id = uid('jr'); setDoc((d) => { d.journeys.push({ id, name: `Journey ${d.journeys.length + 1}`, steps: [d.startScreenId] }); return d; }); setActive(id); }}><Icon name="plus" size={13} /> Journey</button>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>{doc.journeys.map((x) => <button key={x.id} className={`chip ${active === x.id ? 'on' : ''}`} onClick={() => setActive(x.id)}>{x.name}</button>)}</div>
      {j ? (
        <div className="card stack tight">
          <div className="row"><input className="input" value={j.name} onChange={(e) => { const v = e.target.value; updateJ((x) => { x.name = v; }); }} aria-label="Journey name" />
            <button className="btn sm ghost" onClick={() => { setDoc((d) => { d.journeys = d.journeys.filter((x) => x.id !== active); return d; }); setActive(null); }}><Icon name="trash" size={14} /></button></div>
          <ol style={{ margin: 0, paddingLeft: 18 }} className="stack tight">
            {j.steps.map((s, i) => (
              <li key={`${s}-${i}`}><span className="row" style={{ gap: 6 }}><strong className="small">{name(s)}</strong>
                {i > 0 && (checks[i - 1].ok ? <span className="pill ok small">via {checks[i - 1].via}</span> : <span className="pill danger small">No interaction leads here</span>)}
                <button className="btn ghost icon-only xs" aria-label="Remove step" onClick={() => updateJ((x) => { x.steps.splice(i, 1); })}><Icon name="close" size={12} /></button></span></li>
            ))}
          </ol>
          <select className="input" value="" onChange={(e) => { const v = e.target.value; if (v) updateJ((x) => { x.steps.push(v); }); }} aria-label="Add step"><option value="">Add a step…</option>{doc.screens.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </div>
      ) : <p className="faint small">A journey is a sequence of screens a user goes through, like sign-up to first purchase. Each step is checked against the interactions.</p>}
    </div>
  );
}

function AppEditor({ appId }) {
  const { catalog, toast } = useApp();
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const [brands, setBrands] = useState([]);
  const [screenId, setScreenId] = useState(null);
  const [selection, setSelection] = useState([]);
  const [view, setView] = useState('design');
  const [frameId, setFrameId] = useState(null);
  const [panel, setPanel] = useState('screen');
  const [picker, setPicker] = useState(null);
  const [versionNote, setVersionNote] = useState(null);
  const [showVersions, setShowVersions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(null);
  const [name, setName] = useState('');
  const [savedJson, setSavedJson] = useState('');
  const [gen, setGen] = useState({ brief: '', target: 'new', provider: {} });
  const [genState, setGenState] = useState(null);
  const [zoom, setZoom] = useState(null);
  const stage = useRef(null);
  const { doc, commit, undo, redo, reset, canUndo, canRedo } = useHistory(null);

  const loadAsset = useCallback((a) => {
    const d = sanitizeApp(a.current.source);
    setAsset(a); setName(a.name); reset(d); setSavedJson(JSON.stringify(d));
    setScreenId((cur) => (d.screens.some((s) => s.id === cur) ? cur : d.startScreenId));
  }, [reset]);
  useEffect(() => {
    api.get(`/app-designs/${appId}`).then((a) => { loadAsset(a); if (a.projectId) api.get('/brands', { projectId: a.projectId }).then(setBrands).catch(() => {}); }).catch(setError);
  }, [appId, loadAsset]);

  const f = doc ? baseFrame(doc) : null;
  useEffect(() => {
    if (!doc || zoom !== null || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    setZoom(Math.min(1, Math.max(0.2, (r.width - 48) / f.w)));
  }, [doc, zoom, f]);

  const screen = doc?.screens.find((s) => s.id === screenId) ?? doc?.screens[0];
  const selected = screen?.elements.filter((e) => selection.includes(e.id)) ?? [];
  const el = selected.length === 1 ? selected[0] : null;
  const dirty = doc && (JSON.stringify(doc) !== savedJson || name !== asset?.name);
  const fonts = useMemo(() => ['Inter', ...(catalog?.typography.flatMap((g) => g.fonts.map((x) => x.google)) ?? [])], [catalog]);
  const issues = useMemo(() => (doc && screen ? auditScreen(doc, screen) : []), [doc, screen]);
  const allIssues = useMemo(() => (doc ? auditApp(doc).reduce((n, s) => n + s.issues.filter((i) => i.severity === 'error').length, 0) : 0), [doc]);

  const setDoc = (fn, key) => commit((d) => fn(clone(d)), key);
  const setScreen = (fn, key) => setDoc((d) => { fn(d.screens.find((s) => s.id === screen.id), d); return d; }, key);
  const setElements = (fn, key) => setScreen((s) => { s.elements = fn(s.elements); }, key);
  const setEl = (fn, key) => setScreen((s) => { const x = s.elements.find((e) => e.id === el.id); if (x) fn(x); }, key);

  const addElement = (type) => {
    const e = newElement(type, doc);
    setElements((list) => [...list, e]);
    setSelection([e.id]); setView('design');
  };
  const removeSelected = () => { setElements((list) => list.filter((e) => !selection.includes(e.id))); setSelection([]); };
  const duplicateSelected = () => {
    const copies = selected.map((e) => ({ ...clone(e), id: uid(), name: `${e.name} copy`, x: e.x + 16, y: e.y + 16, locked: false }));
    setElements((list) => [...list, ...copies]); setSelection(copies.map((c) => c.id));
  };
  const reorder = (d) => setElements((list) => {
    const a = [...list];
    const i = a.findIndex((x) => x.id === el.id);
    const j = d === 'front' ? a.length - 1 : d === 'back' ? 0 : Math.max(0, Math.min(a.length - 1, i + d));
    const [x] = a.splice(i, 1); a.splice(j, 0, x); return a;
  });
  const makeComponent = () => {
    const x0 = Math.min(...selected.map((e) => e.x)), y0 = Math.min(...selected.map((e) => e.y));
    const w = Math.max(...selected.map((e) => e.x + e.w)) - x0, h = Math.max(...selected.map((e) => e.y + e.h)) - y0;
    const cname = window.prompt('Name this component', selected.length === 1 ? selected[0].name : 'Component');
    if (!cname) return;
    const comp = { id: uid('cmp'), name: cname.slice(0, 80), w, h, elements: selected.map((e) => ({ ...clone(e), id: uid(), x: e.x - x0, y: e.y - y0, constraint: { h: e.constraint.h, v: 'top' }, link: null, fixed: false })) };
    const inst = { ...newElement('instance', doc), id: uid(), name: cname, x: x0, y: y0, w, h, props: { componentId: comp.id }, link: selected.length === 1 ? selected[0].link : null, constraint: selected.length === 1 ? { ...selected[0].constraint } : { h: 'left', v: 'top' } };
    setDoc((d) => { d.components.push(comp); const s = d.screens.find((x) => x.id === screen.id); const first = s.elements.findIndex((e) => selection.includes(e.id)); s.elements = s.elements.filter((e) => !selection.includes(e.id)); s.elements.splice(first, 0, inst); return d; });
    setSelection([inst.id]);
    toast(`Created component "${cname}". Edit it once and every instance updates.`, 'ok');
  };
  const insertInstance = (c) => {
    const inst = { ...newElement('instance', doc), id: uid(), name: c.name, w: c.w, h: c.h, props: { componentId: c.id } };
    setElements((list) => [...list, inst]); setSelection([inst.id]); setView('design');
  };
  const addScreen = (dup) => {
    const id = uid('scr');
    const s = dup ? { ...clone(screen), id, name: `${screen.name} copy`, elements: screen.elements.map((e) => ({ ...clone(e), id: uid() })) } : { id, name: `Screen ${doc.screens.length + 1}`, height: f.h, background: 'background', elements: [] };
    setDoc((d) => { d.screens.push(s); return d; });
    setScreenId(id); setSelection([]); setPanel('screen');
  };

  useEffect(() => {
    const onKey = (e) => {
      if (!doc || isTyping(document.activeElement) || document.querySelector('.modal-back')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(false); }
      else if (mod && e.key.toLowerCase() === 'd' && selected.length) { e.preventDefault(); duplicateSelected(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected.length && view === 'design') { e.preventDefault(); removeSelected(); }
      else if (e.key === 'Escape') setSelection([]);
      else if (el && view === 'design' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        setEl((x) => { x.x += dx; x.y += dy; }, `nudge-${el.id}`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    const h = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const save = async (asVersion, note) => {
    if (!doc || saving) return null;
    setSaving(true);
    try {
      const a = await api.put(`/app-designs/${asset.id}`, { doc, name: name.trim() || asset.name, changes: note || (asVersion ? 'Saved version' : 'Saved') });
      setAsset(a); setSavedJson(JSON.stringify(doc)); setVersionNote(null);
      toast(`Saved as version ${a.currentVersion}`, 'ok');
      return a;
    } catch (e) { toast(e.message, 'error'); return null; } finally { setSaving(false); }
  };
  const restore = async (n) => {
    try { await api.post(`/assets/${asset.id}/versions/${n}/restore`); loadAsset(await api.get(`/app-designs/${asset.id}`)); setSelection([]); toast(`Restored version ${n}`, 'ok'); } catch (e) { toast(e.message, 'error'); }
  };
  const runExport = async (fmt) => {
    setExporting(fmt);
    try {
      if (dirty && !(await save(false, 'Saved before export'))) return;
      const exp = await api.post(`/app-designs/${asset.id}/export`, { format: fmt });
      downloadUrl(exp.downloadUrl, exp.name);
      toast(`Exported ${exp.name}`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setExporting(null); }
  };
  const generate = async () => {
    try {
      if (dirty && !(await save(false, 'Saved before generating'))) return;
      const g = await api.post(`/app-designs/${asset.id}/generate`, { brief: gen.brief, screenId: gen.target === 'replace' ? screen.id : undefined, ...gen.provider });
      setGenState(g);
      if (g.status === 'failed') return;
      const done = await pollGeneration(g.id, setGenState);
      if (done.status === 'completed') {
        const a = await api.get(`/app-designs/${asset.id}`);
        loadAsset(a);
        if (gen.target === 'new') setScreenId(sanitizeApp(a.current.source).screens.at(-1).id);
        setSelection([]);
        toast('Screen generated and saved as a new version', 'ok');
      }
    } catch (e) { toast(e.message, 'error'); }
  };
  const changeBrand = (id) => {
    const b = brands.find((x) => x.id === id) ?? null;
    commit((d) => applyBrandToApp(d, b));
    if (b) toast(`Applied ${b.name} colours and fonts to the design tokens`, 'ok');
  };
  const onPickImage = (setter) => setPicker(() => setter);

  if (error) return <div className="page"><ErrorNote error={error} /><Link className="btn" to="/studio/app">Back to app designs</Link></div>;
  if (!doc || !catalog) return <div className="page"><Spinner /></div>;
  const platform = PLATFORMS[doc.platform];
  const previewFrame = platform.frames.find((x) => x.id === frameId) ?? f;
  const def = el ? COMPONENTS[el.type] : null;
  const comp = el?.type === 'instance' ? doc.components.find((c) => c.id === el.props.componentId) : null;

  return (
    <div className="page design-page" style={{ maxWidth: 'none' }}>
      <div className="design-bar card">
        <Link className="btn ghost sm" to="/studio/app" onClick={(e) => { if (dirty && !window.confirm('Leave without saving your changes?')) e.preventDefault(); }}><Icon name="chevron" size={14} className="flip" /> App designs</Link>
        <input className="input design-name" value={name} onChange={(e) => setName(e.target.value)} aria-label="App name" />
        <select className="input page-select" value={screen.id} onChange={(e) => { setScreenId(e.target.value); setSelection([]); }} aria-label="Screen">
          {doc.screens.map((s) => <option key={s.id} value={s.id}>{s.name}{s.id === doc.startScreenId ? ' (start)' : ''}</option>)}
        </select>
        <button className="btn sm ghost" onClick={() => addScreen(false)}><Icon name="plus" size={14} /> Screen</button>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost icon-only" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" size={16} /></button>
          <button className="btn sm ghost icon-only" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon name="redo" size={16} /></button>
        </div>
        <div className="seg" role="group" aria-label="View">
          {[['design', 'Design'], ['prototype', 'Prototype'], ['flow', 'Flow']].map(([v, l]) => <button key={v} className={`chip ${view === v ? 'on' : ''}`} onClick={() => setView(v)} aria-pressed={view === v}>{l}</button>)}
        </div>
        {view === 'prototype' && <select className="input page-select" value={previewFrame.id} onChange={(e) => setFrameId(e.target.value)} aria-label="Device size">{platform.frames.map((x) => <option key={x.id} value={x.id}>{x.label} {x.w}×{x.h}</option>)}</select>}
        {view === 'design' && <div className="row" style={{ gap: 2 }}><button className="btn sm ghost icon-only" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.2, z / 1.2))}>−</button><span className="small faint" style={{ minWidth: 40, textAlign: 'center' }}>{Math.round((zoom ?? 1) * 100)}%</span><button className="btn sm ghost icon-only" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2, z * 1.2))}>+</button></div>}
        <div style={{ flex: 1 }} />
        {dirty && <span className="pill warn">Unsaved</span>}
        <button className="btn sm" onClick={() => setShowVersions(true)}><Icon name="history" size={14} /> Versions</button>
        <button className="btn sm" onClick={() => save(false)} disabled={saving || !dirty}>{saving ? <Spinner /> : null}Save</button>
        <button className="btn sm primary" onClick={() => setVersionNote('')} disabled={saving}>Save version</button>
      </div>

      <div className="design-grid site-grid">
        <aside className="card stack design-side">
          <div className="panel-title" style={{ margin: 0 }}>Insert</div>
          {GROUPS.map((g) => (
            <div key={g} className="stack tight">
              <span className="faint small">{g}</span>
              <div className="row wrap" style={{ gap: 4 }}>{Object.entries(COMPONENTS).filter(([, d]) => d.group === g).map(([t, d]) => <button key={t} className="chip" onClick={() => addElement(t)}>{d.name}</button>)}</div>
            </div>
          ))}
          {doc.components.length > 0 && (
            <div className="stack tight"><span className="faint small">Your components</span>
              <div className="row wrap" style={{ gap: 4 }}>{doc.components.map((c) => <button key={c.id} className="chip" onClick={() => insertInstance(c)}><Icon name="layers" size={12} /> {c.name}</button>)}</div>
            </div>
          )}
          <div className="panel-title" style={{ margin: '10px 0 0' }}>Layers on {screen.name}</div>
          <div className="stack tight" role="list" aria-label="Layers">
            {[...screen.elements].reverse().map((e) => (
              <div key={e.id} role="listitem" className={`layer-row ${selection.includes(e.id) ? 'on' : ''} ${e.hidden ? 'dim' : ''}`} onClick={(ev) => setSelection(ev.shiftKey ? [...new Set([...selection, e.id])] : [e.id])}>
                <span className="layer-name">{e.name}<span className="faint small"> · {COMPONENTS[e.type].name}{e.link ? ' · ↗' : ''}</span></span>
                <button className="btn ghost icon-only xs" aria-label={e.locked ? 'Unlock' : 'Lock'} onClick={(ev) => { ev.stopPropagation(); setElements((l) => l.map((x) => (x.id === e.id ? { ...x, locked: !x.locked } : x))); }}><Icon name={e.locked ? 'lock' : 'unlock'} size={13} /></button>
                <button className="btn ghost icon-only xs" aria-label={e.hidden ? 'Show' : 'Hide'} onClick={(ev) => { ev.stopPropagation(); setElements((l) => l.map((x) => (x.id === e.id ? { ...x, hidden: !x.hidden } : x))); }}><Icon name={e.hidden ? 'eye-off' : 'eye'} size={13} /></button>
              </div>
            ))}
            {!screen.elements.length && <p className="faint small">Empty screen. Insert components or generate the screen.</p>}
          </div>

          <div className="panel-title" style={{ margin: '10px 0 0' }}>Generate with AI</div>
          <textarea className="input" style={{ minHeight: 90 }} value={gen.brief} onChange={(e) => setGen({ ...gen, brief: e.target.value })} placeholder="What the screen is for, what the user needs to do, and the content it shows." aria-label="Screen brief" />
          <div className="row wrap" style={{ gap: 6 }}>
            <button className={`chip ${gen.target === 'new' ? 'on' : ''}`} onClick={() => setGen({ ...gen, target: 'new' })}>New screen</button>
            <button className={`chip ${gen.target === 'replace' ? 'on' : ''}`} onClick={() => setGen({ ...gen, target: 'replace' })}>Redesign {screen.name}</button>
          </div>
          <ProviderSelect task="text" value={gen.provider} onChange={(v) => setGen({ ...gen, provider: v })} />
          <button className="btn primary" disabled={gen.brief.trim().length < 10 || ['pending', 'processing'].includes(genState?.status)} onClick={generate}><Icon name="sparkle" size={15} /> Generate screen</button>
          <GenerationStatus g={genState} onRetry={generate} />
          <p className="faint small">The model lays the screen out with this component library, so it stays editable. It is saved as a new version.</p>
        </aside>

        <div className="site-stage app-stage" ref={stage}>
          {view === 'design' && zoom !== null && (
            <div style={{ padding: 24, overflow: 'auto', height: '100%' }} onPointerDown={(e) => { if (e.target === e.currentTarget) setSelection([]); }}>
              <DesignCanvas doc={doc} screen={screen} selection={selection} setSelection={setSelection} onChangeElements={setElements} zoom={zoom} />
            </div>
          )}
          {view === 'prototype' && <Prototype doc={doc} frame={previewFrame} startId={screen.id} />}
          {view === 'flow' && <FlowView doc={doc} setDoc={setDoc} onOpenScreen={(id) => { setScreenId(id); setView('design'); setSelection([]); }} />}
        </div>

        <aside className="card stack design-side">
          {selected.length > 1 ? (
            <>
              <div className="panel-title" style={{ margin: 0 }}>{selected.length} elements</div>
              <button className="btn sm" onClick={makeComponent}><Icon name="layers" size={14} /> Make reusable component</button>
              <button className="btn sm" onClick={duplicateSelected}><Icon name="copy" size={14} /> Duplicate</button>
              <button className="btn sm ghost" onClick={removeSelected}><Icon name="trash" size={14} /> Delete</button>
            </>
          ) : el ? (
            <>
              <div className="row between"><div className="panel-title" style={{ margin: 0 }}>{def.name}</div>
                <div className="row" style={{ gap: 2 }}>
                  <button className="btn ghost icon-only xs" title="Bring forward" aria-label="Bring forward" onClick={() => reorder(1)}><Icon name="up" size={14} /></button>
                  <button className="btn ghost icon-only xs" title="Send backward" aria-label="Send backward" onClick={() => reorder(-1)}><Icon name="down" size={14} /></button>
                  <button className="btn ghost icon-only xs" title="Duplicate (Ctrl+D)" aria-label="Duplicate element" onClick={duplicateSelected}><Icon name="copy" size={14} /></button>
                  <button className="btn ghost icon-only xs" title="Delete" aria-label="Delete element" onClick={removeSelected}><Icon name="trash" size={14} /></button>
                </div>
              </div>
              <Field label="Layer name"><input className="input" value={el.name} onChange={(e) => { const v = e.target.value; setEl((x) => { x.name = v; }, `name-${el.id}`); }} /></Field>
              <div className="grid cols-2" style={{ gap: 8 }}>
                {['x', 'y', 'w', 'h'].map((k) => <Field key={k} label={k.toUpperCase()}><input className="input" type="number" value={el[k]} onChange={(e) => { if (e.target.value === '') return; const v = Math.round(+e.target.value); setEl((x) => { x[k] = k === 'w' || k === 'h' ? Math.max(1, v) : v; }, `${k}-${el.id}`); }} /></Field>)}
              </div>
              <Field label="Horizontal resizing" hint="How it behaves on wider or narrower screens."><select className="input" value={el.constraint.h} onChange={(e) => { const v = e.target.value; setEl((x) => { x.constraint.h = v; }); }}>{H_CONSTRAINTS.map((c) => <option key={c} value={c}>{{ left: 'Pin left', right: 'Pin right', stretch: 'Stretch to both sides', center: 'Keep centred', scale: 'Scale with width' }[c]}</option>)}</select></Field>
              <Field label="Vertical"><select className="input" value={el.constraint.v} onChange={(e) => { const v = e.target.value; setEl((x) => { x.constraint.v = v; }); }}>{V_CONSTRAINTS.map((c) => <option key={c} value={c}>{c === 'top' ? 'Pin top' : 'Pin bottom'}</option>)}</select></Field>
              <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={el.fixed} onChange={(e) => { const v = e.target.checked; setEl((x) => { x.fixed = v; }); }} /> Stay in place when scrolling</label>
              {Object.entries(def.props).map(([k, spec]) => (
                <PropEditor key={`${el.id}-${k}`} k={`${el.id}-${k}`} spec={spec} value={el.props[k]} doc={doc} onPickImage={onPickImage} onChange={(v) => setEl((x) => { x.props[k] = v; }, `${el.id}-${k}`)} />
              ))}
              {comp && <p className="faint small">Instance of <strong>{comp.name}</strong>. Edit the component in the Components tab and every instance updates.</p>}
              <Field label="Accessible name" hint="Read by screen readers. Needed for icon-only controls."><input className="input" value={el.a11y.label} onChange={(e) => { const v = e.target.value; setEl((x) => { x.a11y.label = v; }, `a11y-${el.id}`); }} /></Field>
              <div className="panel-title" style={{ margin: '6px 0 0' }}>Interaction</div>
              <Field label="On tap"><select className="input" value={el.link?.action ?? ''} aria-label="On tap" onChange={(e) => { const v = e.target.value; setEl((x) => { x.link = v ? { action: v, target: v === 'navigate' ? (doc.screens.find((s) => s.id !== screen.id)?.id ?? null) : null, url: '', transition: 'push' } : null; }); }}>
                <option value="">Nothing</option><option value="navigate">Go to screen</option><option value="back">Go back</option><option value="url">Open web address</option>
              </select></Field>
              {el.link?.action === 'navigate' && (
                <>
                  <Field label="Screen"><select className="input" value={el.link.target ?? ''} aria-label="Target screen" onChange={(e) => { const v = e.target.value || null; setEl((x) => { x.link.target = v; }); }}><option value="">Choose…</option>{doc.screens.filter((s) => s.id !== screen.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
                  <Field label="Transition"><select className="input" value={el.link.transition} onChange={(e) => { const v = e.target.value; setEl((x) => { x.link.transition = v; }); }}>{TRANSITIONS.map((t) => <option key={t} value={t}>{t}</option>)}</select></Field>
                </>
              )}
              {el.link?.action === 'url' && <Field label="Web address" hint="https://, mailto: or tel:"><input className="input" value={el.link.url} onChange={(e) => { const v = e.target.value; setEl((x) => { x.link.url = v; }, `url-${el.id}`); }} /></Field>}
              {el.type !== 'instance' && <button className="btn sm" onClick={makeComponent}><Icon name="layers" size={14} /> Make reusable component</button>}
              <button className="btn sm ghost" onClick={() => setSelection([])}>Done</button>
            </>
          ) : (
            <>
              <div className="tabs panel-tabs app-tabs" style={{ marginBottom: 4 }}>
                {[['screen', 'Screen'], ['tokens', 'Tokens'], ['components', 'Components'], ['checks', `Checks${issues.length ? ` (${issues.length})` : ''}`], ['export', 'Export']].map(([id, l]) => <button key={id} className={`tab ${panel === id ? 'on' : ''}`} onClick={() => setPanel(id)}>{l}</button>)}
              </div>
              {panel === 'screen' && (
                <>
                  <Field label="Screen name"><input className="input" value={screen.name} onChange={(e) => { const v = e.target.value; setScreen((s) => { s.name = v; }, `sn-${screen.id}`); }} /></Field>
                  <Field label={`Height: ${screen.height}px`} hint={`Taller than ${f.h}px scrolls.`}><input type="range" min={f.h} max={f.h * 4} step={4} value={screen.height} onChange={(e) => { const v = +e.target.value; setScreen((s) => { s.height = v; }, `sh-${screen.id}`); }} /></Field>
                  <ColorProp label="Background" value={screen.background} doc={doc} onChange={(v) => setScreen((s) => { s.background = v; })} />
                  <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={doc.startScreenId === screen.id} disabled={doc.startScreenId === screen.id} onChange={() => setDoc((d) => { d.startScreenId = screen.id; return d; })} /> Start screen</label>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <button className="btn sm" onClick={() => addScreen(true)}><Icon name="copy" size={14} /> Duplicate screen</button>
                    {doc.screens.length > 1 && <button className="btn sm ghost" onClick={() => { if (!window.confirm(`Delete the screen "${screen.name}"?`)) return; setDoc((d) => { d.screens = d.screens.filter((s) => s.id !== screen.id); return sanitizeApp(d); }); setScreenId(null); }}><Icon name="trash" size={14} /> Delete screen</button>}
                  </div>
                  <Field label="Design notes"><textarea className="input" value={doc.notes} onChange={(e) => { const v = e.target.value; setDoc((d) => { d.notes = v; return d; }, 'notes'); }} placeholder="Goals, open questions, handoff notes" /></Field>
                  <p className="faint small">Click an element on the canvas to edit it. Shift-click to select several. Arrow keys nudge, Delete removes.</p>
                </>
              )}
              {panel === 'tokens' && (
                <>
                  <Field label="Brand identity" hint="Applies the brand's colours and fonts to the tokens."><select className="input" value={doc.tokens.brandId ?? ''} onChange={(e) => changeBrand(e.target.value)}><option value="">No brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
                  <div className="field">Fidelity<div className="row" style={{ gap: 6 }}>{[['hifi', 'High fidelity'], ['wireframe', 'Wireframe']].map(([v, l]) => <button key={v} className={`chip ${doc.fidelity === v ? 'on' : ''}`} onClick={() => setDoc((d) => { d.fidelity = v; return d; })}>{l}</button>)}</div></div>
                  <div className="field">Platform<div className="faint small">{platform.label}, designed at {f.w}×{f.h}</div></div>
                  {COLOR_ROLES.map((r) => <ColourField key={r} label={r} value={doc.tokens.colors[r]} onChange={(v) => setDoc((d) => { d.tokens.colors[r] = v; return d; }, `tok-${r}`)} />)}
                  {[['headingFont', 'Heading font'], ['bodyFont', 'Body font']].map(([k, l]) => <Field key={k} label={l}><select className="input" value={doc.tokens[k]} onChange={(e) => { const v = e.target.value; setDoc((d) => { d.tokens[k] = v; return d; }); }}>{fonts.map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>)}
                  <Field label={`Corner radius: ${doc.tokens.radius}px`}><input type="range" min={0} max={40} value={doc.tokens.radius} onChange={(e) => { const v = +e.target.value; setDoc((d) => { d.tokens.radius = v; return d; }, 'radius'); }} /></Field>
                  <div className="field">Spacing grid<div className="row" style={{ gap: 6 }}>{[4, 8].map((v) => <button key={v} className={`chip ${doc.tokens.spacing === v ? 'on' : ''}`} onClick={() => setDoc((d) => { d.tokens.spacing = v; return d; })}>{v}px</button>)}</div></div>
                </>
              )}
              {panel === 'components' && (
                <>
                  <p className="faint small">Reusable components keep one definition. Select elements and choose "Make reusable component" to create one.</p>
                  {doc.components.map((c) => (
                    <div key={c.id} className="card stack tight" style={{ padding: 10 }}>
                      <input className="input" value={c.name} aria-label="Component name" onChange={(e) => { const v = e.target.value; setDoc((d) => { d.components.find((x) => x.id === c.id).name = v; return d; }, `cn-${c.id}`); }} />
                      <span className="faint small">{c.w}×{c.h} · {c.elements.length} elements · used {doc.screens.reduce((n, s) => n + s.elements.filter((e) => e.type === 'instance' && e.props.componentId === c.id).length, 0)} times</span>
                      {c.elements.map((ce) => (
                        <details key={ce.id} className="list-editor"><summary><span>{ce.name}</span></summary>
                          <div className="stack tight" style={{ paddingTop: 8 }}>{Object.entries(COMPONENTS[ce.type].props).filter(([, s]) => ['text', 'textarea', 'color', 'select', 'icon', 'toggle'].includes(s.kind)).map(([k, spec]) => (
                            <PropEditor key={k} k={`${ce.id}-${k}`} spec={spec} value={ce.props[k]} doc={doc} onPickImage={onPickImage} onChange={(v) => setDoc((d) => { d.components.find((x) => x.id === c.id).elements.find((x) => x.id === ce.id).props[k] = v; return d; }, `${ce.id}-${k}`)} />
                          ))}</div>
                        </details>
                      ))}
                      <div className="row" style={{ gap: 6 }}>
                        <button className="btn sm" onClick={() => insertInstance(c)}><Icon name="plus" size={13} /> Insert</button>
                        <button className="btn sm ghost" onClick={() => { if (!window.confirm(`Delete "${c.name}"? Its instances show as missing.`)) return; setDoc((d) => { d.components = d.components.filter((x) => x.id !== c.id); return sanitizeApp(d); }); }}><Icon name="trash" size={13} /></button>
                      </div>
                    </div>
                  ))}
                </>
              )}
              {panel === 'checks' && (
                <>
                  <p className="faint small">Automated accessibility checks for {screen.name}: contrast (WCAG AA), target size ({platform.minTarget}px), labels, alt text, text size and broken links. {allIssues} error{allIssues === 1 ? '' : 's'} across all screens.</p>
                  {issues.length ? issues.map((i, n) => (
                    <button key={n} className={`notice ${i.severity === 'error' ? 'danger' : 'warn'} a11y-issue`} style={{ textAlign: 'left', cursor: i.elementId ? 'pointer' : 'default' }} onClick={() => i.elementId && setSelection([i.elementId])}>
                      <Icon name="alert" /><div className="stack tight"><strong className="small">{i.element}</strong><span className="small">{i.message}</span></div>
                    </button>
                  )) : <div className="notice"><Icon name="check" /><span className="small">No issues found on this screen.</span></div>}
                </>
              )}
              {panel === 'export' && (
                <>
                  <p className="small muted">Exports use the saved version. Unsaved changes are saved first.</p>
                  {[['zip', 'Clickable prototype (HTML + CSS)', 'One HTML file per screen with working links and transitions, the flow diagram, design tokens and a spec with the accessibility report.'],
                    ['react', 'React project (Vite)', 'One component per screen with the same markup and tokens, and navigation between screens.'],
                    ['tokens', 'Design tokens (JSON)', 'Colours, fonts, radius and spacing in the W3C design tokens format.'],
                    ['json', 'Editable JSON', 'The whole app design document.']].map(([fmt, title, text]) => (
                    <div key={fmt} className="card stack tight" style={{ padding: 12 }}>
                      <strong className="small">{title}</strong><span className="faint small">{text}</span>
                      <button className="btn sm" disabled={!!exporting} onClick={() => runExport(fmt)}>{exporting === fmt ? <Spinner /> : <Icon name="download" size={14} />} Download</button>
                    </div>
                  ))}
                  <a className="btn sm ghost" href={`/api/app-designs/${asset.id}/screens/${screen.id}`} target="_blank" rel="noreferrer">Open saved screen in a new tab</a>
                </>
              )}
            </>
          )}
        </aside>
      </div>

      {picker && (
        <AssetPicker title="Choose an image" projectId={asset.projectId} types={['image', 'illustration', 'logo', 'icon', 'background', 'texture', 'character']} onClose={() => setPicker(null)}
          onPick={([a]) => { if (!a.previewUrl && !a.fileUrl) { toast('That asset has no image file.', 'error'); return; } picker(a.id); setPicker(null); }} />
      )}
      {versionNote !== null && (
        <Modal title="Save a version" onClose={() => setVersionNote(null)} footer={<><button className="btn ghost" onClick={() => setVersionNote(null)}>Cancel</button><button className="btn primary" disabled={saving} onClick={() => save(true, versionNote.trim() || 'Saved version')}>Save version</button></>}>
          <Field label="What changed?" hint="Shown in the version history."><input className="input" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} placeholder="New checkout flow" onKeyDown={(e) => e.key === 'Enter' && save(true, versionNote.trim() || 'Saved version')} /></Field>
        </Modal>
      )}
      {showVersions && (
        <Modal title="Version history" onClose={() => setShowVersions(false)}>
          <p className="muted small">Saving, generating and restoring each add a version. Nothing is overwritten.</p>
          {asset.versions.map((v) => (
            <div key={v.id} className="row" style={{ borderBottom: '1px solid var(--border)', padding: '8px 0' }}>
              <span style={{ flex: 1 }}><strong>v{v.versionNumber}</strong> <span className="faint small">{v.changes} · {v.source?.screens?.length ?? 0} screen(s) · {fmtDate(v.createdAt)}</span></span>
              {v.versionNumber === asset.currentVersion ? <span className="pill">Current</span> : <button className="btn sm" onClick={() => { setShowVersions(false); restore(v.versionNumber); }}>Restore</button>}
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}

function AppList() {
  const { projectId, project, toast } = useApp();
  const navigate = useNavigate();
  const [apps, setApps] = useState(null);
  const [brands, setBrands] = useState([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', template: 'mobile-app', brandId: '' });
  const [busy, setBusy] = useState(false);
  const templates = useMemo(() => appTemplates(), []);
  useEffect(() => {
    api.get('/app-designs', { projectId }).then(setApps).catch((e) => toast(e.message, 'error'));
    api.get('/brands', { projectId }).then((b) => { setBrands(b); setForm((x) => ({ ...x, brandId: b[0]?.id ?? '' })); }).catch(() => {});
  }, [projectId, toast]);
  const create = async () => {
    setBusy(true);
    try {
      let doc = sanitizeApp(templates.find((t) => t.id === form.template).build());
      const brand = brands.find((b) => b.id === form.brandId);
      if (brand) doc = applyBrandToApp(doc, brand);
      const a = await api.post('/app-designs', { projectId, name: form.name.trim(), doc });
      navigate(`/studio/app/${a.id}`);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const remove = async (a) => {
    if (!window.confirm(`Delete "${a.name}"? Its exports stay in export history.`)) return;
    try { await api.del(`/assets/${a.id}`); setApps((x) => x.filter((y) => y.id !== a.id)); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="page" style={{ maxWidth: 1680 }}>
      <div className="page-head">
        <div><h1>App Design</h1><p className="muted">Design screens for mobile, desktop and web apps, prototype the flows, check accessibility and hand off code for {project?.name}.</p></div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> New app design</button>
      </div>
      {!apps ? <Spinner /> : apps.length ? (
        <div className="grid auto-lg">
          {apps.map((a) => {
            const doc = sanitizeApp(a.current?.source);
            const fr = baseFrame(doc);
            const start = doc.screens.find((s) => s.id === doc.startScreenId);
            const scale = Math.min(200 / fr.h, 300 / fr.w);
            return (
              <div key={a.id} className="card flush design-card">
                <Link to={`/studio/app/${a.id}`} aria-label={`Open ${a.name}`} className="site-thumb" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 210, background: 'var(--bg)' }}>
                  <ScreenFrame doc={doc} screen={start} width={fr.w} height={fr.h} scale={scale} />
                </Link>
                <div style={{ padding: 10 }} className="stack tight">
                  <Link to={`/studio/app/${a.id}`}><strong>{a.name}</strong></Link>
                  <span className="faint small">{PLATFORMS[doc.platform].label} · {doc.screens.length} screen{doc.screens.length > 1 ? 's' : ''} · v{a.currentVersion} · {fmtDate(a.updatedAt)}</span>
                  <div className="row" style={{ gap: 4 }}>
                    {a.metadata?.a11yErrors ? <span className="pill warn small">{a.metadata.a11yErrors} accessibility error{a.metadata.a11yErrors > 1 ? 's' : ''}</span> : <span className="pill ok small">Checks pass</span>}
                    <button className="btn ghost xs" onClick={() => remove(a)} title="Delete"><Icon name="trash" size={14} /></button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty"><Icon name="app" size={28} /><h2>No app designs yet</h2><p className="muted">Start from a mobile app, a dashboard or a blank screen, then design, prototype and export.</p><button className="btn primary" onClick={() => setCreating(true)}>New app design</button></div>
      )}
      {creating && (
        <Modal title="New app design" wide onClose={() => setCreating(false)} footer={<><button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button><button className="btn primary" disabled={!form.name.trim() || busy} onClick={create}>{busy ? <Spinner /> : null}Create app design</button></>}>
          <div className="stack">
            <Field label="App name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ferment Lab app" /></Field>
            <div className="field">Start from
              <div className="grid cols-2">
                {templates.map((t) => (
                  <button type="button" key={t.id} className={`card hover stack tight section-pick ${form.template === t.id ? 'selected' : ''}`} onClick={() => setForm({ ...form, template: t.id })} aria-pressed={form.template === t.id}>
                    <strong>{t.name}</strong><span className="faint small">{t.description}</span>
                  </button>
                ))}
              </div>
            </div>
            <Field label="Brand" hint={brands.length ? 'Design tokens take the brand colours and fonts.' : 'No brands in this project yet. Add one in Graphic Design.'}>
              <select className="input" value={form.brandId} onChange={(e) => setForm({ ...form, brandId: e.target.value })}><option value="">No brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function AppStudio() {
  const { appId } = useParams();
  const { projectId, catalog } = useApp();
  if (!catalog) return <div className="page"><Spinner /></div>;
  if (appId) return <AppEditor appId={appId} />;
  if (!projectId) return <NeedProject workspace="app" title="App Design" />;
  return <AppList key={projectId} />;
}

