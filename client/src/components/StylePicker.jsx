import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import { api } from '../lib/api.js';
import { ColourField } from './ui.jsx';
import { ROLES } from '../lib/color.js';

let stylesCache = null;
let palettesCache = null;
export const loadStyles = async () => (stylesCache ??= await api.get('/styles'));
export const loadPalettes = async (fresh) => (fresh || !palettesCache ? (palettesCache = await api.get('/palettes')) : palettesCache);

/** value: { styleId, substyleId, influences: [{ styleId, weight }] } */
export function StylePicker({ value = {}, onChange, allowInfluences = true }) {
  const [styles, setStyles] = useState(null);
  useEffect(() => { loadStyles().then(setStyles); }, []);
  if (!styles) return null;
  const base = styles.find((s) => s.id === value.styleId);
  const all = styles.flatMap((s) => [s, ...s.substyles]);
  const infl = value.influences ?? [];
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <div className="stack">
      <label className="field">Art style
        <select className="input" value={value.styleId ?? ''} onChange={(e) => set({ styleId: e.target.value || undefined, substyleId: undefined })}>
          <option value="">No style selected</option>
          {styles.map((s) => <option key={s.id} value={s.id}>{s.name}{s.builtIn ? '' : ' (custom)'}</option>)}
        </select>
      </label>
      {base && <p className="faint small">{base.description}</p>}
      {base?.substyles.length > 0 && (
        <div className="row wrap">
          <button className={`chip ${!value.substyleId ? 'on' : ''}`} onClick={() => set({ substyleId: undefined })}>Base</button>
          {base.substyles.map((s) => <button key={s.id} className={`chip ${value.substyleId === s.id ? 'on' : ''}`} onClick={() => set({ substyleId: s.id })} title={s.description}>{s.name}</button>)}
        </div>
      )}
      {allowInfluences && base && (
        <details className="adv" open={infl.length > 0}><summary>Blend influences</summary>
          <div className="stack" style={{ paddingTop: 6 }}>
            {infl.map((inf, i) => (
              <div key={i} className="row">
                <select className="input" value={inf.styleId} onChange={(e) => set({ influences: infl.map((x, j) => (j === i ? { ...x, styleId: e.target.value } : x)) })}>{all.filter((s) => s.id !== base.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                <input type="range" min="0.1" max="0.9" step="0.1" value={inf.weight} onChange={(e) => set({ influences: infl.map((x, j) => (j === i ? { ...x, weight: +e.target.value } : x)) })} aria-label="Influence strength" style={{ width: 80 }} />
                <button className="btn sm ghost icon-only" onClick={() => set({ influences: infl.filter((_, j) => j !== i) })} aria-label="Remove"><Icon name="close" size={14} /></button>
              </div>
            ))}
            {infl.length < 3 && <button className="btn sm" onClick={() => set({ influences: [...infl, { styleId: all.find((s) => s.id !== base.id).id, weight: 0.3 }] })}><Icon name="plus" size={14} /> Add influence</button>}
          </div>
        </details>
      )}
    </div>
  );
}

/** value: { paletteId, colors: { primary, secondary, accent, neutral }, finish } */
export function PalettePicker({ value = {}, onChange }) {
  const [palettes, setPalettes] = useState(null);
  useEffect(() => { loadPalettes().then(setPalettes); }, []);
  if (!palettes) return null;
  const choose = (id) => {
    const p = palettes.find((x) => x.id === id);
    onChange(p ? { paletteId: p.id, colors: { ...p.colors }, finish: p.finish } : { paletteId: undefined, colors: value.colors });
  };
  return (
    <div className="stack">
      <div className="row wrap">
        {palettes.map((p) => (
          <button key={p.id} className={`chip ${value.paletteId === p.id ? 'on' : ''}`} onClick={() => choose(p.id)} title={p.name}>
            <span className="swatches">{ROLES.map((r) => <span key={r} className="swatch" style={{ width: 10, height: 14, borderRadius: 3, background: p.colors[r] }} />)}</span>{p.name}
          </button>
        ))}
      </div>
      <div className="grid cols-2">
        {ROLES.map((r) => <ColourField key={r} label={r} value={value.colors?.[r]} onChange={(v) => onChange({ ...value, paletteId: value.paletteId, colors: { ...(value.colors ?? {}), [r]: v }, custom: true })} />)}
      </div>
    </div>
  );
}
