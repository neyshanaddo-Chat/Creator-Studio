import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, fmtDate, downloadUrl, pollGeneration } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { useHistory } from '../lib/useHistory.js';
import { Spinner, Field, AssetPicker, Modal, ErrorNote, ColourField } from '../components/ui.jsx';
import { ProviderSelect, GenerationStatus } from '../components/GenerateControls.jsx';
import { loadAll, renderStage, renderOutput, exportImage, toLocal, hitLayer, exportScale } from '../lib/photoEngine.js';
import {
  BLENDS, ADJUST, LAYER_ADJUST, LOOKS, CROP_RATIOS, FONTS, sanitizePhoto, sanitizeLayer, cropForRatio, applyLook, outputSize, defaultAdjust, defaultLayerAdjust, uid,
} from '../../../shared/photo.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const isTyping = (el) => el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const PREVIEW_EDGE = 1400;
const TOOLS = [['move', 'Move', 'move', 'V'], ['brush', 'Mask brush', 'brush', 'B'], ['shape', 'Mask shape', 'square', 'M'], ['gradient', 'Mask gradient', 'gradient', 'G'], ['crop', 'Crop', 'crop', 'C']];
const ADJUST_GROUPS = { Light: ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'], Colour: ['temperature', 'tint', 'vibrance', 'saturation', 'hue'], Effects: ['fade', 'vignette', 'grain', 'sharpen'] };

function Range({ label, value, onChange, min, max, step = 1, show = (v) => v, onReset }) {
  return (
    <label className="field ph-range">
      <span className="row between"><span>{label}</span><span className="faint small" onDoubleClick={onReset} title={onReset ? 'Double-click to reset' : undefined}>{show(value)}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(+e.target.value)} onDoubleClick={onReset} />
    </label>
  );
}
function Num({ label, value, onChange, step = 1 }) {
  return <Field label={label}><input className="input" type="number" step={step} value={Math.round(value * 100) / 100} aria-label={label} onChange={(e) => onChange(num(e.target.value, value))} /></Field>;
}
const Select = ({ label, value, onChange, options }) => (
  <Field label={label}><select className="input" value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>{Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
);

/** Scales a layer's mask with the layer, so resizing keeps the masked region in place. */
function scaleMask(m, sx, sy) {
  for (const s of m.shapes) { s.x *= sx; s.y *= sy; s.w *= sx; s.h *= sy; }
  for (const s of m.strokes) { s.points = s.points.map((v, i) => Math.round(v * (i % 2 ? sy : sx))); s.size *= Math.sqrt(sx * sy); }
  if (m.gradient) { m.gradient.x0 *= sx; m.gradient.x1 *= sx; m.gradient.y0 *= sy; m.gradient.y1 *= sy; }
}
/** Local layer point → canvas point (forward of toLocal). */
function toCanvas(l, x, y) {
  let dx = x - l.w / 2, dy = y - l.h / 2;
  if (l.flipH) dx = -dx;
  if (l.flipV) dy = -dy;
  const a = (l.rotation * Math.PI) / 180;
  return { x: l.x + l.w / 2 + dx * Math.cos(a) - dy * Math.sin(a), y: l.y + l.h / 2 + dx * Math.sin(a) + dy * Math.cos(a) };
}
const ratioOf = (d) => {
  const r = d.crop.ratio;
  if (r === 'free') return null;
  if (r === 'original') return d.canvas.w / d.canvas.h;
  const [a, b] = r.split(':').map(Number);
  return a / b;
};

/** The editing stage: a canvas render plus an SVG overlay for selection, handles, masks and crop. */
function Stage({ doc, imgs, setDoc, sel, setSel, tool, brush, showResult }) {
  const canvasRef = useRef(null);
  const svgRef = useRef(null);
  const drag = useRef(null);
  const [cursor, setCursor] = useState(null);
  const [draft, setDraft] = useState(null);
  const { w: W, h: H } = doc.canvas;
  const out = outputSize(doc);
  const view = showResult ? out : doc.canvas;
  const k = Math.min(1, PREVIEW_EDGE / Math.max(view.w, view.h));

  useEffect(() => {
    if (!imgs) return undefined;
    const id = requestAnimationFrame(() => {
      const c = canvasRef.current;
      if (!c) return;
      const src = showResult ? renderOutput(doc, imgs, k) : renderStage(doc, imgs, k);
      c.width = src.width; c.height = src.height;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(src, 0, 0);
    });
    return () => cancelAnimationFrame(id);
  }, [doc, imgs, showResult, k]);

  const point = (e) => {
    const r = svgRef.current.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const layer = doc.layers.find((l) => l.id === sel);
  const hs = Math.max(W, H) / 90;

  const down = (e, handle) => {
    if (showResult || e.button > 0) return;
    e.stopPropagation(); e.preventDefault();
    svgRef.current.setPointerCapture(e.pointerId);
    const p = point(e);
    const key = `drag-${Date.now()}`;
    if (tool === 'crop') {
      const c = doc.crop;
      const inside = p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h;
      drag.current = { kind: handle ? `crop-${handle}` : inside ? 'crop-move' : 'crop-new', p0: p, c0: { ...c }, key };
      return;
    }
    if (tool === 'move') {
      if (handle) { drag.current = { kind: handle, p0: p, l0: clone(layer), key }; return; }
      const hit = [...doc.layers].reverse().find((l) => l.visible && !l.locked && hitLayer(l, p.x, p.y));
      setSel(hit?.id ?? null);
      if (hit) drag.current = { kind: 'move', p0: p, l0: clone(hit), key };
      return;
    }
    if (!layer) return;
    const lp = toLocal(layer, p.x, p.y);
    if (tool === 'brush') {
      setDoc((d) => {
        const l = d.layers.find((x) => x.id === sel);
        if (!l.mask.enabled) { l.mask.enabled = true; l.mask.base = brush.mode === 'erase' ? 'show' : 'hide'; }
        l.mask.strokes.push({ mode: brush.mode, size: brush.size, hardness: brush.hardness, points: [Math.round(lp.x), Math.round(lp.y)] });
        return d;
      }, key);
      drag.current = { kind: 'brush', key, last: lp };
    } else drag.current = { kind: tool, key, lp0: lp };
  };
  const move = (e) => {
    const p = point(e);
    if (tool === 'brush' && layer) setCursor(p); else if (cursor) setCursor(null);
    const g = drag.current;
    if (!g) return;
    if (g.kind === 'brush') {
      const lp = toLocal(layer, p.x, p.y);
      if (Math.hypot(lp.x - g.last.x, lp.y - g.last.y) < Math.max(1.5, brush.size / 10)) return;
      g.last = lp;
      setDoc((d) => { const s = d.layers.find((x) => x.id === sel).mask.strokes.at(-1); s.points.push(Math.round(lp.x), Math.round(lp.y)); return d; }, g.key);
      return;
    }
    if (g.kind === 'shape' || g.kind === 'gradient') { setDraft({ ...g, lp1: toLocal(layer, p.x, p.y) }); return; }
    if (g.kind.startsWith('crop')) { setDoc((d) => { d.crop = cropDrag(d, g, p, e.shiftKey); return d; }, g.key); return; }
    const l0 = g.l0;
    setDoc((d) => {
      const l = d.layers.find((x) => x.id === l0.id);
      if (!l) return d;
      if (g.kind === 'move') { l.x = l0.x + p.x - g.p0.x; l.y = l0.y + p.y - g.p0.y; }
      else if (g.kind === 'rotate') {
        let a = (Math.atan2(p.y - (l0.y + l0.h / 2), p.x - (l0.x + l0.w / 2)) * 180) / Math.PI + 90;
        if (e.shiftKey) a = Math.round(a / 15) * 15;
        l.rotation = Math.round(((a + 540) % 360 - 180) * 10) / 10;
      } else {
        // Corner resize in the layer's own frame; the opposite corner stays put.
        const sx = g.kind.includes('e') ? 1 : 0, sy = g.kind.includes('s') ? 1 : 0;
        const lp = toLocal(l0, p.x, p.y);
        const ax = (1 - sx) * l0.w, ay = (1 - sy) * l0.h;
        let w = Math.max(8, Math.abs(lp.x - ax)), h = Math.max(8, Math.abs(lp.y - ay));
        const keep = (l0.type === 'image') !== e.shiftKey;
        if (keep) { const s = Math.max(w / l0.w, h / l0.h); w = l0.w * s; h = l0.h * s; }
        const cxl = ax + (sx ? w / 2 : -w / 2), cyl = ay + (sy ? h / 2 : -h / 2);
        const c = toCanvas(l0, cxl, cyl);
        Object.assign(l, { x: c.x - w / 2, y: c.y - h / 2, w, h, mask: clone(l0.mask) });
        scaleMask(l.mask, w / l0.w, h / l0.h);
      }
      return d;
    }, g.key);
  };
  const up = () => {
    const g = drag.current;
    drag.current = null;
    if (!g || !draft || !layer) { setDraft(null); return; }
    const { lp0, lp1 } = draft;
    setDraft(null);
    if (Math.hypot(lp1.x - lp0.x, lp1.y - lp0.y) < 4) return;
    setDoc((d) => {
      const l = d.layers.find((x) => x.id === sel);
      if (!l.mask.enabled) { l.mask.enabled = true; l.mask.base = g.kind === 'gradient' || brush.mode === 'erase' ? 'show' : 'hide'; }
      if (g.kind === 'gradient') l.mask.gradient = { x0: lp0.x, y0: lp0.y, x1: lp1.x, y1: lp1.y };
      else l.mask.shapes.push({ type: brush.shape, mode: brush.mode, x: Math.min(lp0.x, lp1.x), y: Math.min(lp0.y, lp1.y), w: Math.abs(lp1.x - lp0.x), h: Math.abs(lp1.y - lp0.y) });
      return d;
    }, g.key);
  };

  const c = doc.crop;
  const full = c.x === 0 && c.y === 0 && c.w === W && c.h === H;
  const layerXf = layer ? `translate(${layer.x + layer.w / 2} ${layer.y + layer.h / 2}) rotate(${layer.rotation}) scale(${layer.flipH ? -1 : 1} ${layer.flipV ? -1 : 1}) translate(${-layer.w / 2} ${-layer.h / 2})` : '';
  return (
    <div className="ph-stage-wrap" style={{ aspectRatio: `${view.w} / ${view.h}`, maxWidth: `calc(68vh * ${view.w / view.h})` }}>
      <canvas ref={canvasRef} className="ph-canvas" data-testid="photo-canvas" aria-label={showResult ? 'Finished image' : 'Photo canvas'} />
      {!showResult && (
        <svg ref={svgRef} className={`ph-overlay tool-${tool}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" data-testid="photo-overlay"
          onPointerDown={(e) => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setCursor(null)}>
          {(!full || tool === 'crop') && <path d={`M0 0H${W}V${H}H0Z M${c.x} ${c.y}V${c.y + c.h}H${c.x + c.w}V${c.y}Z`} fill="rgba(0,0,0,.5)" fillRule="evenodd" pointerEvents="none" />}
          {tool === 'crop' && (
            <g>
              <rect x={c.x} y={c.y} width={c.w} height={c.h} fill="none" stroke="#fff" strokeWidth={hs / 4} />
              {[1, 2].map((i) => <g key={i} stroke="rgba(255,255,255,.5)" strokeWidth={hs / 8}><line x1={c.x + (c.w * i) / 3} y1={c.y} x2={c.x + (c.w * i) / 3} y2={c.y + c.h} /><line x1={c.x} y1={c.y + (c.h * i) / 3} x2={c.x + c.w} y2={c.y + (c.h * i) / 3} /></g>)}
              {[['nw', c.x, c.y], ['ne', c.x + c.w, c.y], ['sw', c.x, c.y + c.h], ['se', c.x + c.w, c.y + c.h]].map(([h, x, y]) => (
                <rect key={h} x={x - hs} y={y - hs} width={hs * 2} height={hs * 2} fill="#fff" stroke="#000" strokeWidth={hs / 6} className={`h-${h}`} data-handle={`crop-${h}`} onPointerDown={(e) => down(e, h)} />
              ))}
            </g>
          )}
          {layer && tool !== 'crop' && (
            <g transform={layerXf}>
              <rect x={0} y={0} width={layer.w} height={layer.h} fill="none" stroke="var(--accent, #6d5efc)" strokeWidth={hs / 4} strokeDasharray={layer.locked ? `${hs} ${hs}` : undefined} pointerEvents="none" />
              {tool === 'move' && !layer.locked && (
                <>
                  {[['nw', 0, 0], ['ne', layer.w, 0], ['sw', 0, layer.h], ['se', layer.w, layer.h]].map(([h, x, y]) => (
                    <rect key={h} x={x - hs} y={y - hs} width={hs * 2} height={hs * 2} fill="#fff" stroke="#6d5efc" strokeWidth={hs / 5} className={`h-${h}`} data-handle={h} onPointerDown={(e) => down(e, h)} />
                  ))}
                  <line x1={layer.w / 2} y1={0} x2={layer.w / 2} y2={-hs * 4} stroke="#6d5efc" strokeWidth={hs / 5} pointerEvents="none" />
                  <circle cx={layer.w / 2} cy={-hs * 4} r={hs} fill="#fff" stroke="#6d5efc" strokeWidth={hs / 5} className="h-rot" data-handle="rotate" onPointerDown={(e) => down(e, 'rotate')} />
                </>
              )}
              {draft && draft.kind === 'shape' && (brush.shape === 'ellipse'
                ? <ellipse cx={(draft.lp0.x + draft.lp1.x) / 2} cy={(draft.lp0.y + draft.lp1.y) / 2} rx={Math.abs(draft.lp1.x - draft.lp0.x) / 2} ry={Math.abs(draft.lp1.y - draft.lp0.y) / 2} fill="rgba(109,94,252,.25)" stroke="#fff" strokeWidth={hs / 5} pointerEvents="none" />
                : <rect x={Math.min(draft.lp0.x, draft.lp1.x)} y={Math.min(draft.lp0.y, draft.lp1.y)} width={Math.abs(draft.lp1.x - draft.lp0.x)} height={Math.abs(draft.lp1.y - draft.lp0.y)} fill="rgba(109,94,252,.25)" stroke="#fff" strokeWidth={hs / 5} pointerEvents="none" />)}
              {draft && draft.kind === 'gradient' && <line x1={draft.lp0.x} y1={draft.lp0.y} x2={draft.lp1.x} y2={draft.lp1.y} stroke="#fff" strokeWidth={hs / 3} strokeDasharray={`${hs} ${hs / 2}`} pointerEvents="none" />}
            </g>
          )}
          {cursor && tool === 'brush' && <circle cx={cursor.x} cy={cursor.y} r={brush.size / 2} fill="none" stroke="#fff" strokeWidth={hs / 6} style={{ mixBlendMode: 'difference' }} pointerEvents="none" />}
        </svg>
      )}
    </div>
  );
}

/** New crop rectangle for a crop drag, kept inside the canvas and at the chosen ratio. */
function cropDrag(d, g, p, free) {
  const { w: W, h: H } = d.canvas;
  const c0 = g.c0;
  const r = free ? null : ratioOf(d);
  const clampRect = (x, y, w, h) => {
    w = Math.min(W, Math.max(8, w)); h = Math.min(H, Math.max(8, h));
    return { ...c0, x: Math.min(W - w, Math.max(0, x)), y: Math.min(H - h, Math.max(0, y)), w, h };
  };
  if (g.kind === 'crop-move') return clampRect(c0.x + p.x - g.p0.x, c0.y + p.y - g.p0.y, c0.w, c0.h);
  // Corner handles and new rectangles: anchor the opposite corner.
  let ax, ay;
  if (g.kind === 'crop-new') { ax = g.p0.x; ay = g.p0.y; } else {
    const h = g.kind.slice(5);
    ax = h.includes('w') ? c0.x + c0.w : c0.x; ay = h.includes('n') ? c0.y + c0.h : c0.y;
  }
  const px = Math.min(W, Math.max(0, p.x)), py = Math.min(H, Math.max(0, p.y));
  let w = Math.abs(px - ax), h = Math.abs(py - ay);
  if (r) { if (w / h > r) w = h * r; else h = w / r; }
  const bound = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  w = Math.max(8, w); h = Math.max(8, h);
  const x = px < ax ? ax - w : ax, y = py < ay ? ay - h : ay;
  if (r) {
    // Shrink to fit inside the canvas without breaking the ratio.
    const maxW = px < ax ? ax : W - ax, maxH = py < ay ? ay : H - ay;
    const s = Math.min(1, maxW / w, maxH / h);
    w *= s; h *= s;
    return { ...c0, x: px < ax ? ax - w : ax, y: py < ay ? ay - h : ay, w, h };
  }
  return { ...c0, x: bound(x, 0, W - w), y: bound(y, 0, H - h), w, h };
}

/** Small thumbnail of a look applied to the current edit. */
function LookThumb({ doc, imgs, look, on, onClick }) {
  const ref = useRef(null);
  const key = JSON.stringify([doc.layers, doc.crop, doc.background]);
  useEffect(() => {
    if (!imgs || !ref.current) return;
    const o = outputSize(doc);
    const c = renderOutput(applyLook(doc, look), imgs, Math.min(1, 96 / Math.max(o.w, o.h)));
    ref.current.width = c.width; ref.current.height = c.height;
    ref.current.getContext('2d').drawImage(c, 0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, imgs, look]);
  return <button className={`ph-look ${on ? 'on' : ''}`} onClick={onClick} aria-pressed={on}><canvas ref={ref} /><span className="small">{LOOKS[look].label}</span></button>;
}

function LayersPanel({ doc, setDoc, sel, setSel, onAddPhoto }) {
  const layer = doc.layers.find((l) => l.id === sel);
  const set = (fn, key) => setDoc((d) => { const l = d.layers.find((x) => x.id === sel); if (l) fn(l, d); return d; }, key && `${key}-${sel}`);
  const add = (type) => {
    const id = uid('lyr');
    const { w: W, h: H } = doc.canvas;
    const base = { id, type, x: W * 0.1, y: H * 0.1, w: W * 0.8, h: H * 0.8 };
    if (type === 'text') Object.assign(base, { text: 'Your headline', name: 'Your headline', size: Math.round(Math.min(W, H) / 9), y: H * 0.72, h: Math.min(W, H) / 5, color: '#ffffff', shadow: true });
    if (type === 'fill') Object.assign(base, { x: 0, y: 0, w: W, h: H, color: '#1b1f3a', opacity: 0.4, blend: 'multiply' });
    if (type === 'gradient') Object.assign(base, { x: 0, y: 0, w: W, h: H, color: '#000000', color2: '#ffffff', angle: 180, blend: 'multiply', opacity: 0.6 });
    setDoc((d) => { const i = d.layers.findIndex((x) => x.id === sel); d.layers.splice(i >= 0 ? i + 1 : d.layers.length, 0, sanitizeLayer(base, d.canvas)); return d; });
    setSel(id);
  };
  const moveBy = (id, dir) => setDoc((d) => { const i = d.layers.findIndex((x) => x.id === id); const j = i + dir; if (j < 0 || j >= d.layers.length) return d; [d.layers[i], d.layers[j]] = [d.layers[j], d.layers[i]]; return d; });
  const fit = (mode) => set((l, d) => {
    const { w: W, h: H } = d.canvas;
    const s = mode === 'fill' ? Math.max(W / l.w, H / l.h) : Math.min(W / l.w, H / l.h);
    const w = l.w * s, h = l.h * s;
    scaleMask(l.mask, s, s);
    Object.assign(l, { w, h, x: (W - w) / 2, y: (H - h) / 2, rotation: 0 });
  });
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 6 }}>
        <button className="btn sm" onClick={onAddPhoto}><Icon name="image" size={14} /> Photo</button>
        <button className="btn sm" onClick={() => add('text')}><Icon name="text" size={14} /> Text</button>
        <button className="btn sm" onClick={() => add('fill')}><Icon name="square" size={14} /> Colour</button>
        <button className="btn sm" onClick={() => add('gradient')}><Icon name="gradient" size={14} /> Gradient</button>
      </div>
      <div className="ph-layers" role="listbox" aria-label="Layers">
        {!doc.layers.length && <p className="faint small">No layers yet. Add a photo, text or a colour.</p>}
        {[...doc.layers].reverse().map((l) => (
          <div key={l.id} role="option" aria-selected={l.id === sel} className={`ph-layer ${l.id === sel ? 'on' : ''} ${l.visible ? '' : 'off'}`} onClick={() => setSel(l.id)}>
            <span className="ph-layer-thumb">{l.type === 'image' ? <img src={`/api/assets/${l.assetId}/file`} alt="" /> : l.type === 'text' ? <b>T</b> : <i style={{ background: l.type === 'gradient' ? `linear-gradient(${l.angle}deg, ${l.color}, ${l.color2})` : l.color }} />}</span>
            <span className="ph-layer-name">{l.name}{l.mask.enabled && <span className="pill small">mask</span>}</span>
            <button className="btn ghost sm icon-only" aria-label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`} onClick={(e) => { e.stopPropagation(); setDoc((d) => { const x = d.layers.find((y) => y.id === l.id); x.visible = !x.visible; return d; }); }}><Icon name={l.visible ? 'eye' : 'eye-off'} size={14} /></button>
            <button className="btn ghost sm icon-only" aria-label={l.locked ? `Unlock ${l.name}` : `Lock ${l.name}`} onClick={(e) => { e.stopPropagation(); setDoc((d) => { const x = d.layers.find((y) => y.id === l.id); x.locked = !x.locked; return d; }); }}><Icon name={l.locked ? 'lock' : 'unlock'} size={14} /></button>
          </div>
        ))}
      </div>
      {layer && (
        <div className="stack">
          <div className="row wrap" style={{ gap: 4 }}>
            <button className="btn sm ghost" onClick={() => moveBy(layer.id, 1)} aria-label="Move layer up"><Icon name="up" size={14} /> Up</button>
            <button className="btn sm ghost" onClick={() => moveBy(layer.id, -1)} aria-label="Move layer down"><Icon name="down" size={14} /> Down</button>
            <button className="btn sm ghost" onClick={() => { const id = uid('lyr'); setDoc((d) => { const i = d.layers.findIndex((x) => x.id === layer.id); d.layers.splice(i + 1, 0, { ...clone(layer), id, name: `${layer.name} copy`, x: layer.x + 20, y: layer.y + 20 }); return d; }); setSel(id); }}><Icon name="copy" size={14} /> Duplicate</button>
            <button className="btn sm ghost danger" onClick={() => { setDoc((d) => { d.layers = d.layers.filter((x) => x.id !== layer.id); return d; }); setSel(null); }}><Icon name="trash" size={14} /> Delete</button>
          </div>
          <Field label="Layer name"><input className="input" value={layer.name} onChange={(e) => { const v = e.target.value; set((l) => { l.name = v; }, 'name'); }} /></Field>
          <Range label="Opacity" value={Math.round(layer.opacity * 100)} min={0} max={100} show={(v) => `${v}%`} onChange={(v) => set((l) => { l.opacity = v / 100; }, 'opacity')} />
          <Select label="Blend mode" value={layer.blend} options={BLENDS} onChange={(v) => set((l) => { l.blend = v; })} />
          {layer.type === 'text' && (
            <>
              <Field label="Text"><textarea className="input" value={layer.text} aria-label="Layer text" onChange={(e) => { const v = e.target.value; set((l) => { if (l.name === 'Text' || l.name === l.text.slice(0, 40)) l.name = v.slice(0, 40) || 'Text'; l.text = v; }, 'text'); }} /></Field>
              <div className="grid cols-2">
                <Select label="Font" value={layer.font} options={Object.fromEntries(FONTS.map((f) => [f, f]))} onChange={(v) => set((l) => { l.font = v; })} />
                <Select label="Weight" value={layer.weight} options={{ 300: 'Light', 400: 'Regular', 600: 'Semibold', 700: 'Bold', 900: 'Black' }} onChange={(v) => set((l) => { l.weight = +v; })} />
                <Num label="Size" value={layer.size} onChange={(v) => set((l) => { l.size = v; }, 'size')} />
                <Select label="Align" value={layer.align} options={{ left: 'Left', center: 'Centre', right: 'Right' }} onChange={(v) => set((l) => { l.align = v; })} />
              </div>
              <ColourField label="Colour" value={layer.color} onChange={(v) => set((l) => { l.color = v; }, 'color')} />
              <label className="row small"><input type="checkbox" checked={layer.shadow} onChange={(e) => { const v = e.target.checked; set((l) => { l.shadow = v; }); }} /> Drop shadow</label>
            </>
          )}
          {(layer.type === 'fill' || layer.type === 'gradient') && <ColourField label={layer.type === 'gradient' ? 'From' : 'Colour'} value={layer.color} onChange={(v) => set((l) => { l.color = v; }, 'color')} />}
          {layer.type === 'gradient' && (
            <>
              <ColourField label="To" value={layer.color2} onChange={(v) => set((l) => { l.color2 = v; }, 'color2')} />
              <Range label="Angle" value={layer.angle} min={0} max={360} show={(v) => `${v}°`} onChange={(v) => set((l) => { l.angle = v; }, 'angle')} />
            </>
          )}
          <details className="adv">
            <summary>Position and size</summary>
            <div className="grid cols-2" style={{ paddingTop: 6 }}>
              <Num label="X" value={layer.x} onChange={(v) => set((l) => { l.x = v; }, 'x')} />
              <Num label="Y" value={layer.y} onChange={(v) => set((l) => { l.y = v; }, 'y')} />
              <Num label="Width" value={layer.w} onChange={(v) => set((l) => { scaleMask(l.mask, Math.max(1, v) / l.w, 1); l.w = Math.max(1, v); }, 'w')} />
              <Num label="Height" value={layer.h} onChange={(v) => set((l) => { scaleMask(l.mask, 1, Math.max(1, v) / l.h); l.h = Math.max(1, v); }, 'h')} />
              <Num label="Rotation" value={layer.rotation} onChange={(v) => set((l) => { l.rotation = v; }, 'rot')} />
            </div>
            <div className="row wrap" style={{ gap: 4 }}>
              <button className="btn sm" onClick={() => fit('fit')}>Fit canvas</button>
              <button className="btn sm" onClick={() => fit('fill')}>Fill canvas</button>
              <button className="btn sm" onClick={() => set((l) => { l.flipH = !l.flipH; })}>Flip ↔</button>
              <button className="btn sm" onClick={() => set((l) => { l.flipV = !l.flipV; })}>Flip ↕</button>
            </div>
          </details>
          <details className="adv">
            <summary>Layer colour</summary>
            <div style={{ paddingTop: 6 }}>
              {Object.entries(LAYER_ADJUST).map(([key, [min, max, def, label]]) => (
                <Range key={key} label={label} value={layer.adjust[key]} min={min} max={max} onReset={() => set((l) => { l.adjust[key] = def; })} onChange={(v) => set((l) => { l.adjust[key] = v; }, `la-${key}`)} />
              ))}
              <button className="btn sm ghost" onClick={() => set((l) => { l.adjust = defaultLayerAdjust(); })}>Reset layer colour</button>
            </div>
          </details>
          <details className="adv" open={layer.mask.enabled}>
            <summary>Mask</summary>
            <div className="stack" style={{ paddingTop: 6 }}>
              <label className="row small"><input type="checkbox" checked={layer.mask.enabled} aria-label="Use mask" onChange={(e) => { const v = e.target.checked; set((l) => { l.mask.enabled = v; }); }} /> Use mask</label>
              <p className="faint small">Paint, draw shapes or a gradient with the mask tools above the canvas. Erase hides, Reveal shows. The photo itself is never changed.</p>
              {layer.mask.enabled && (
                <>
                  <Select label="Start from" value={layer.mask.base} options={{ show: 'Everything shown', hide: 'Everything hidden' }} onChange={(v) => set((l) => { l.mask.base = v; })} />
                  <Range label="Feather" value={layer.mask.feather} min={0} max={200} show={(v) => `${v}px`} onChange={(v) => set((l) => { l.mask.feather = v; }, 'feather')} />
                  <label className="row small"><input type="checkbox" checked={layer.mask.invert} onChange={(e) => { const v = e.target.checked; set((l) => { l.mask.invert = v; }); }} /> Invert mask</label>
                  <span className="faint small">{layer.mask.strokes.length} strokes · {layer.mask.shapes.length} shapes{layer.mask.gradient ? ' · gradient' : ''}</span>
                  <div className="row wrap" style={{ gap: 4 }}>
                    <button className="btn sm ghost" disabled={!layer.mask.strokes.length && !layer.mask.shapes.length} onClick={() => set((l) => { if (l.mask.strokes.length) l.mask.strokes.pop(); else l.mask.shapes.pop(); })}>Remove last</button>
                    {layer.mask.gradient && <button className="btn sm ghost" onClick={() => set((l) => { l.mask.gradient = null; })}>Remove gradient</button>}
                    <button className="btn sm ghost" onClick={() => set((l) => { l.mask = { ...l.mask, strokes: [], shapes: [], gradient: null, invert: false, feather: 0 }; })}>Clear mask</button>
                  </div>
                </>
              )}
            </div>
          </details>
        </div>
      )}
    </div>
  );
}

export default function PhotoEditor({ photoId }) {
  const { toast } = useApp();
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState('');
  const [savedJson, setSavedJson] = useState('');
  const [panel, setPanel] = useState('layers');
  const [sel, setSel] = useState(null);
  const [tool, setTool] = useState('move');
  const [brush, setBrush] = useState({ mode: 'erase', size: 80, hardness: 0.6, shape: 'ellipse' });
  const [showResult, setShowResult] = useState(false);
  const [imgs, setImgs] = useState(null);
  const [picker, setPicker] = useState(false);
  const [versionNote, setVersionNote] = useState(null);
  const [showVersions, setShowVersions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [ai, setAi] = useState({ prompt: '', kind: 'layer', brandId: '', provider: {} });
  const [gen, setGen] = useState(null);
  const [busyAi, setBusyAi] = useState(false);
  const [exp, setExp] = useState({ format: 'png', quality: 0.92, maxEdge: 8192 });
  const [exporting, setExporting] = useState(null);
  const [brands, setBrands] = useState([]);
  const { doc, commit, undo, redo, reset, canUndo, canRedo } = useHistory(null);

  const loadAsset = useCallback((a) => {
    const d = sanitizePhoto(a.current.source);
    setAsset(a); setName(a.name); reset(d); setSavedJson(JSON.stringify(d));
    setSel((s) => (d.layers.some((l) => l.id === s) ? s : d.layers.at(-1)?.id ?? null));
  }, [reset]);
  useEffect(() => { api.get(`/photos/${photoId}`).then((a) => { loadAsset(a); api.get('/brands', { projectId: a.projectId }).then((b) => setBrands(b.items ?? b)).catch(() => {}); }).catch(setError); }, [photoId, loadAsset]);

  const setDoc = (fn, key) => commit((d) => sanitizePhoto(fn(clone(d)) ?? d), key);
  const dirty = doc && (JSON.stringify(doc) !== savedJson || name !== asset?.name);
  const imgKey = doc ? 'doc:' + doc.layers.filter((l) => l.type === 'image').map((l) => l.assetId).join(',') + doc.layers.filter((l) => l.type === 'text').map((l) => l.font + l.weight).join(',') : '';
  useEffect(() => { if (doc) loadAll(doc).then(setImgs); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [imgKey]);
  const missing = useMemo(() => (doc && imgs ? doc.layers.filter((l) => l.type === 'image' && !imgs.has(l.assetId)) : []), [doc, imgs]);

  const save = async (asVersion, note) => {
    if (!doc || saving) return null;
    setSaving(true);
    try {
      const a = await api.put(`/photos/${asset.id}`, { photo: doc, name: name.trim() || asset.name, changes: note || (asVersion ? 'Saved version' : 'Saved') });
      setAsset(a); setSavedJson(JSON.stringify(doc)); setVersionNote(null);
      toast(`Saved as version ${a.currentVersion}`, 'ok');
      return a;
    } catch (e) { toast(e.message, 'error'); return null; } finally { setSaving(false); }
  };
  const ensureSaved = async (why) => !dirty || !!(await save(false, why));
  const restore = async (n) => {
    try { await api.post(`/assets/${asset.id}/versions/${n}/restore`); loadAsset(await api.get(`/photos/${asset.id}`)); toast(`Restored version ${n}`, 'ok'); } catch (e) { toast(e.message, 'error'); }
  };

  useEffect(() => {
    const onKey = (e) => {
      if (!doc || isTyping(document.activeElement) || document.querySelector('.modal-back')) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && k === 's') { e.preventDefault(); save(false); return; }
      if (mod) return;
      const t = TOOLS.find((x) => x[3].toLowerCase() === k);
      if (t) { setTool(t[0]); setShowResult(false); return; }
      if (k === 'x' && tool === 'brush') { setBrush((b) => ({ ...b, mode: b.mode === 'erase' ? 'add' : 'erase' })); return; }
      if (k === '[' || k === ']') { setBrush((b) => ({ ...b, size: Math.max(2, Math.min(2000, Math.round(b.size * (k === ']' ? 1.25 : 0.8)))) })); return; }
      const l = doc.layers.find((x) => x.id === sel);
      if (!l) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setDoc((d) => { d.layers = d.layers.filter((x) => x.id !== sel); return d; }); setSel(null); }
      const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (arrows && !l.locked) { e.preventDefault(); const s = e.shiftKey ? 10 : 1; setDoc((d) => { const x = d.layers.find((y) => y.id === sel); x.x += arrows[0] * s; x.y += arrows[1] * s; return d; }, `nudge-${sel}`); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    const h = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const addPhoto = async (a) => {
    const mime = a.current?.file?.mime ?? '';
    if (!mime.startsWith('image/') || mime === 'image/svg+xml') { toast('Choose a PNG, JPEG, WebP or GIF image.', 'error'); return; }
    try {
      const size = await api.get(`/photos/image-size/${a.id}`);
      const id = uid('lyr');
      setDoc((d) => {
        const s = Math.min(1, (d.canvas.w * 0.8) / size.w, (d.canvas.h * 0.8) / size.h);
        const w = size.w * s, h = size.h * s;
        const i = d.layers.findIndex((x) => x.id === sel);
        d.layers.splice(i >= 0 ? i + 1 : d.layers.length, 0, sanitizeLayer({ id, type: 'image', assetId: a.id, name: a.name.slice(0, 80), x: (d.canvas.w - w) / 2, y: (d.canvas.h - h) / 2, w, h }, d.canvas));
        return d;
      });
      setSel(id); setTool('move');
    } catch (e) { toast(e.message, 'error'); }
  };

  const selLayer = doc?.layers.find((l) => l.id === sel);
  const canEdit = selLayer?.type === 'image';
  const runAi = async () => {
    setBusyAi(true);
    try {
      if (!(await ensureSaved('Saved before AI'))) return;
      const kind = ai.kind === 'edit' && canEdit ? 'edit' : 'layer';
      const g = await api.post(`/photos/${asset.id}/generate`, { kind, layerId: sel ?? undefined, prompt: ai.prompt, brandId: ai.brandId || undefined, ...ai.provider });
      setGen(g);
      if (g.status === 'failed') return;
      const done = await pollGeneration(g.id, setGen);
      if (done.status === 'completed') {
        loadAsset(await api.get(`/photos/${asset.id}`));
        toast(kind === 'edit' ? 'AI edit added as a new layer above the photo. Mask it to keep only part of the change.' : 'Generated image added as a layer', 'ok');
      }
    } catch (e) { toast(e.message, 'error'); } finally { setBusyAi(false); }
  };

  const exportRender = async () => {
    setExporting(exp.format);
    try {
      if (!(await ensureSaved('Saved before export'))) return;
      const out = await exportImage(doc, exp);
      const r = await api.upload(`/photos/${asset.id}/render-upload?format=${exp.format}`, out.blob);
      downloadUrl(r.downloadUrl, r.name);
      toast(`Exported ${r.name} (${out.width}×${out.height}). Saved to the asset library.`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setExporting(null); }
  };
  const exportJson = async () => {
    setExporting('json');
    try {
      if (!(await ensureSaved('Saved before export'))) return;
      const r = await api.post(`/photos/${asset.id}/export`, { format: 'json' });
      downloadUrl(r.downloadUrl, r.name); toast(`Exported ${r.name}`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setExporting(null); }
  };

  if (error) return <div className="page"><ErrorNote error={error} /><Link className="btn" to="/studio/image">Back to Image Studio</Link></div>;
  if (!doc) return <div className="page"><Spinner /></div>;
  const out = outputSize(doc);
  const ek = exportScale(doc, exp.maxEdge);
  const setCrop = (patch) => setDoc((d) => { d.crop = { ...d.crop, ...patch }; return d; }, 'crop');

  return (
    <div className="page design-page" style={{ maxWidth: 'none' }}>
      <div className="design-bar card">
        <Link className="btn ghost sm" to="/studio/image" onClick={(e) => { if (dirty && !window.confirm('Leave without saving your changes?')) e.preventDefault(); }}><Icon name="chevron" size={14} className="flip" /> Image Studio</Link>
        <input className="input design-name" style={{ maxWidth: 220 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="Edit name" />
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost icon-only" onClick={undo} disabled={!canUndo} aria-label="Undo"><Icon name="undo" size={16} /></button>
          <button className="btn sm ghost icon-only" onClick={redo} disabled={!canRedo} aria-label="Redo"><Icon name="redo" size={16} /></button>
        </div>
        <span className="faint small">{doc.canvas.w}×{doc.canvas.h} canvas · output {out.w}×{out.h}</span>
        <div style={{ flex: 1 }} />
        {dirty && <span className="pill warn">Unsaved</span>}
        <button className="btn sm" onClick={() => setShowVersions(true)}><Icon name="history" size={14} /> Versions</button>
        <button className="btn sm" onClick={() => save(false)} disabled={saving || !dirty}>Save</button>
        <button className="btn sm primary" onClick={() => setVersionNote('')} disabled={saving}>Save version</button>
      </div>

      <div className="ph-grid">
        <div className="ph-main">
          <div className="card ph-tools">
            <div className="row wrap" style={{ gap: 4 }} role="toolbar" aria-label="Tools">
              {TOOLS.map(([k, label, icon, key]) => (
                <button key={k} className={`btn sm ${tool === k && !showResult ? 'primary' : 'ghost'}`} aria-pressed={tool === k} title={`${label} (${key})`} onClick={() => { setTool(k); setShowResult(false); if (k === 'crop') setPanel('crop'); }}><Icon name={icon} size={14} /> {label}</button>
              ))}
              <div style={{ flex: 1 }} />
              <button className={`btn sm ${showResult ? 'primary' : ''}`} aria-pressed={showResult} onClick={() => setShowResult((v) => !v)}><Icon name="eye" size={14} /> {showResult ? 'Back to editing' : 'Show result'}</button>
            </div>
            {['brush', 'shape', 'gradient'].includes(tool) && !showResult && (
              <div className="row wrap" style={{ gap: 10, marginTop: 8, alignItems: 'center' }}>
                {!canEdit && !selLayer ? <span className="small warn-text">Select a layer to mask.</span> : <span className="faint small">Masking “{selLayer?.name}”</span>}
                {tool !== 'gradient' && (
                  <div className="seg" role="group" aria-label="Mask mode">
                    <button className={`btn sm ${brush.mode === 'erase' ? 'primary' : 'ghost'}`} onClick={() => setBrush({ ...brush, mode: 'erase' })}>Erase (hide)</button>
                    <button className={`btn sm ${brush.mode === 'add' ? 'primary' : 'ghost'}`} onClick={() => setBrush({ ...brush, mode: 'add' })}>Reveal</button>
                  </div>
                )}
                {tool === 'brush' && (
                  <>
                    <label className="row small" style={{ gap: 6 }}>Size <input type="range" min={2} max={600} value={brush.size} aria-label="Brush size" onChange={(e) => setBrush({ ...brush, size: +e.target.value })} /> {brush.size}px</label>
                    <label className="row small" style={{ gap: 6 }}>Softness <input type="range" min={0} max={1} step={0.05} value={1 - brush.hardness} aria-label="Brush softness" onChange={(e) => setBrush({ ...brush, hardness: 1 - +e.target.value })} /></label>
                  </>
                )}
                {tool === 'shape' && (
                  <div className="seg" role="group" aria-label="Shape">
                    <button className={`btn sm ${brush.shape === 'rect' ? 'primary' : 'ghost'}`} onClick={() => setBrush({ ...brush, shape: 'rect' })}>Rectangle</button>
                    <button className={`btn sm ${brush.shape === 'ellipse' ? 'primary' : 'ghost'}`} onClick={() => setBrush({ ...brush, shape: 'ellipse' })}>Ellipse</button>
                  </div>
                )}
                {tool === 'gradient' && <span className="faint small">Drag across the layer: it stays at the start and fades out by the end.</span>}
              </div>
            )}
          </div>
          <div className="card ph-stage">
            {!imgs ? <Spinner /> : <Stage doc={doc} imgs={imgs} setDoc={setDoc} sel={sel} setSel={setSel} tool={tool} brush={brush} showResult={showResult} />}
            {missing.length > 0 && <div className="notice warn" role="alert" style={{ marginTop: 8 }}><Icon name="alert" /><span className="small">“{missing[0].name}” could not be loaded. It was deleted or you no longer have access; export is blocked until it is replaced or removed.</span></div>}
          </div>
        </div>

        <aside className="card ph-side">
          <div className="tabs" role="tablist">
            {[['layers', 'Layers'], ['adjust', 'Colour'], ['crop', 'Crop'], ['ai', 'AI'], ['export', 'Export']].map(([k, l]) => <button key={k} role="tab" aria-selected={panel === k} className={`tab ${panel === k ? 'on' : ''}`} onClick={() => setPanel(k)}>{l}</button>)}
          </div>
          <div style={{ paddingTop: 10 }}>
            {panel === 'layers' && <LayersPanel doc={doc} setDoc={setDoc} sel={sel} setSel={setSel} onAddPhoto={() => setPicker(true)} />}

            {panel === 'adjust' && (
              <div className="stack">
                <div className="panel-title">Looks</div>
                <div className="ph-looks">{Object.keys(LOOKS).map((k) => <LookThumb key={k} doc={doc} imgs={imgs} look={k} on={doc.look === k} onClick={() => setDoc((d) => applyLook(d, k))} />)}</div>
                {Object.entries(ADJUST_GROUPS).map(([g, keys]) => (
                  <details key={g} className="adv" open={g === 'Light'}>
                    <summary>{g}</summary>
                    <div style={{ paddingTop: 6 }}>
                      {keys.map((key) => { const [min, max, def, label] = ADJUST[key]; return <Range key={key} label={label} value={doc.adjust[key]} min={min} max={max} step={key === 'exposure' ? 0.05 : 1} show={(v) => (key === 'exposure' ? `${v > 0 ? '+' : ''}${v.toFixed(2)} EV` : v)} onReset={() => setDoc((d) => { d.adjust[key] = def; return d; })} onChange={(v) => setDoc((d) => { d.adjust[key] = v; return d; }, `adj-${key}`)} />; })}
                    </div>
                  </details>
                ))}
                <button className="btn sm ghost" onClick={() => setDoc((d) => { d.adjust = defaultAdjust(); d.look = 'none'; return d; })}>Reset colour</button>
                <ColourField label="Canvas background (empty = transparent)" value={doc.background} onChange={(v) => setDoc((d) => { d.background = v; return d; }, 'bg')} />
                {doc.background && <button className="btn sm ghost" onClick={() => setDoc((d) => { d.background = ''; return d; })}>Make transparent</button>}
              </div>
            )}

            {panel === 'crop' && (
              <div className="stack">
                <p className="faint small">Drag on the canvas with the Crop tool. Hold Shift for a free shape. Output: {out.w}×{out.h}px.</p>
                <div className="row wrap" style={{ gap: 4 }}>{Object.entries(CROP_RATIOS).map(([k, l]) => <button key={k} className={`chip ${doc.crop.ratio === k ? 'on' : ''}`} onClick={() => { setTool('crop'); setDoc((d) => { d.crop = cropForRatio(d, k); return d; }); }}>{l}</button>)}</div>
                <div className="row wrap" style={{ gap: 4 }}>
                  <button className="btn sm" onClick={() => setCrop({ rotate: (doc.crop.rotate + 270) % 360 })}>↺ Rotate left</button>
                  <button className="btn sm" onClick={() => setCrop({ rotate: (doc.crop.rotate + 90) % 360 })}>↻ Rotate right</button>
                  <button className="btn sm" onClick={() => setCrop({ flipH: !doc.crop.flipH })}>Flip ↔</button>
                  <button className="btn sm" onClick={() => setCrop({ flipV: !doc.crop.flipV })}>Flip ↕</button>
                </div>
                <Range label="Straighten" value={doc.crop.straighten} min={-45} max={45} step={0.1} show={(v) => `${v}°`} onReset={() => setCrop({ straighten: 0 })} onChange={(v) => setCrop({ straighten: v })} />
                <p className="faint small">Straightening zooms in just enough to leave no empty corners. Use “Show result” to check it.</p>
                <div className="grid cols-2">
                  <Num label="Crop X" value={doc.crop.x} onChange={(v) => setCrop({ x: v })} />
                  <Num label="Crop Y" value={doc.crop.y} onChange={(v) => setCrop({ y: v })} />
                  <Num label="Crop width" value={doc.crop.w} onChange={(v) => setCrop({ w: v, ratio: 'free' })} />
                  <Num label="Crop height" value={doc.crop.h} onChange={(v) => setCrop({ h: v, ratio: 'free' })} />
                </div>
                <button className="btn sm ghost" onClick={() => setDoc((d) => { d.crop = { x: 0, y: 0, w: d.canvas.w, h: d.canvas.h, ratio: 'free', rotate: 0, straighten: 0, flipH: false, flipV: false }; return d; })}>Reset crop</button>
              </div>
            )}

            {panel === 'ai' && (
              <div className="stack">
                <div className="seg" role="group" aria-label="AI action">
                  <button className={`btn sm ${ai.kind === 'layer' ? 'primary' : 'ghost'}`} onClick={() => setAi({ ...ai, kind: 'layer' })}>New image layer</button>
                  <button className={`btn sm ${ai.kind === 'edit' ? 'primary' : 'ghost'}`} onClick={() => setAi({ ...ai, kind: 'edit' })}>Edit selected photo</button>
                </div>
                {ai.kind === 'edit' && !canEdit && <div className="notice warn small"><Icon name="alert" /> Select a photo layer first.</div>}
                <p className="faint small">{ai.kind === 'edit'
                  ? 'The selected photo is sent to the image provider with your instruction. The edited photo comes back as a new layer above the original, so you can mask it to change only one area, lower its opacity, or delete it.'
                  : 'Generates an image from your description and adds it as a layer above the selected one.'}</p>
                <Field label={ai.kind === 'edit' ? 'What should change?' : 'Describe the image'}><textarea className="input" value={ai.prompt} aria-label="AI prompt" onChange={(e) => setAi({ ...ai, prompt: e.target.value })} placeholder={ai.kind === 'edit' ? 'Replace the overcast sky with a clear sunset sky' : 'Soft studio backdrop in warm beige with a gentle shadow'} /></Field>
                <Field label="Brand identity"><select className="input" value={ai.brandId} onChange={(e) => setAi({ ...ai, brandId: e.target.value })}><option value="">None</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
                <details className="adv"><summary>Provider</summary><div style={{ paddingTop: 6 }}><ProviderSelect task={ai.kind === 'edit' ? 'image-edit' : 'text-to-image'} value={ai.provider} onChange={(v) => setAi({ ...ai, provider: v })} /></div></details>
                <button className="btn primary" disabled={busyAi || ai.prompt.trim().length < 3 || (ai.kind === 'edit' && !canEdit)} onClick={runAi}><Icon name="sparkle" /> {ai.kind === 'edit' ? 'Edit with AI' : 'Generate layer'}</button>
                <GenerationStatus g={gen} onRetry={runAi} />
              </div>
            )}

            {panel === 'export' && (
              <div className="stack">
                <div className="grid cols-2">
                  <Select label="Format" value={exp.format} options={{ png: 'PNG (lossless, transparency)', jpeg: 'JPEG', webp: 'WebP' }} onChange={(v) => setExp({ ...exp, format: v })} />
                  <Select label="Long edge" value={exp.maxEdge} options={{ 8192: 'Full size', 4096: '4096 px', 2048: '2048 px', 1080: '1080 px' }} onChange={(v) => setExp({ ...exp, maxEdge: +v })} />
                </div>
                {exp.format !== 'png' && <Range label="Quality" value={Math.round(exp.quality * 100)} min={40} max={100} show={(v) => `${v}%`} onChange={(v) => setExp({ ...exp, quality: v / 100 })} />}
                <p className="faint small">Exports at {Math.round(out.w * ek)}×{Math.round(out.h * ek)}px{exp.format === 'jpeg' ? ', flattened onto white' : ''}. The image is saved to the asset library as a new version of “{asset.name.replace(/ \(edit\)$/, '')} (edited)”, so every workspace can use it.</p>
                <button className="btn primary" disabled={!!exporting || missing.length > 0} onClick={exportRender}><Icon name="download" size={14} /> {exporting && exporting !== 'json' ? 'Exporting…' : `Export ${exp.format.toUpperCase()}`}</button>
                <button className="btn" disabled={!!exporting} onClick={exportJson}><Icon name="download" size={14} /> Editable JSON</button>
                {asset.metadata?.renderAssetId && <p className="faint small">Last export is in the asset library.</p>}
              </div>
            )}
          </div>
        </aside>
      </div>

      {picker && <AssetPicker title="Add a photo" projectId={asset.projectId} types={['image', 'illustration', 'character', 'logo', 'background', 'texture']} onClose={() => setPicker(false)} onPick={([x]) => { setPicker(false); addPhoto(x); }} />}
      {versionNote !== null && (
        <Modal title="Save a version" onClose={() => setVersionNote(null)} footer={<><button className="btn ghost" onClick={() => setVersionNote(null)}>Cancel</button><button className="btn primary" disabled={saving} onClick={() => save(true, versionNote.trim() || 'Saved version')}>Save version</button></>}>
          <Field label="What changed?" hint="Shown in the version history."><input className="input" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} placeholder="Warmer grade, square crop" onKeyDown={(e) => e.key === 'Enter' && save(true, versionNote.trim() || 'Saved version')} /></Field>
        </Modal>
      )}
      {showVersions && (
        <Modal title="Version history" onClose={() => setShowVersions(false)}>
          <p className="muted small">Saving, AI edits and restoring each add a version. Nothing is overwritten, and the original photos are never changed.</p>
          {asset.versions.map((v) => (
            <div key={v.id} className="row" style={{ borderBottom: '1px solid var(--border)', padding: '8px 0' }}>
              <span style={{ flex: 1 }}><strong>v{v.versionNumber}</strong> <span className="faint small">{v.changes} · {v.source?.layers?.length ?? 0} layers · {fmtDate(v.createdAt)}</span></span>
              {v.versionNumber === asset.currentVersion ? <span className="pill">Current</span> : <button className="btn sm" onClick={() => { setShowVersions(false); restore(v.versionNumber); }}>Restore</button>}
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}
