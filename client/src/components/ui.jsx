import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { useApp } from '../lib/store.jsx';
import { api, fmtDate } from '../lib/api.js';

export function Modal({ title, onClose, children, wide, footer }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    ref.current?.querySelector('input, select, textarea, button')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="modal-head"><h2>{title}</h2><button className="btn ghost icon-only" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-body row" style={{ justifyContent: 'flex-end', borderTop: '1px solid var(--border)' }}>{footer}</div>}
      </div>
    </div>
  );
}

export function Empty({ icon = 'sparkle', title, children, action }) {
  return (
    <div className="empty">
      <Icon name={icon} size={26} />
      <h3>{title}</h3>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}

export function Spinner() { return <span className="spinner" role="status" aria-label="Loading" />; }

export function ErrorNote({ error }) {
  if (!error) return null;
  return (
    <div className="notice danger" role="alert">
      <Icon name="alert" />
      <div className="stack tight"><strong>{error.message}</strong>{error.action && <span className="muted">{error.action}</span>}</div>
    </div>
  );
}

export const STATUS_KIND = { pending: 'info', processing: 'warn', completed: 'ok', failed: 'danger', cancelled: '' };
export function StatusPill({ status }) {
  return <span className={`pill ${STATUS_KIND[status] ?? ''}`}>{status === 'processing' && <span className="spinner" style={{ width: 10, height: 10 }} />}{status}</span>;
}

export function Thumb({ asset, size, rounded }) {
  const style = { ...(size ? { width: size } : {}), ...(rounded ? { borderRadius: 8 } : {}) };
  const url = asset?.previewUrl;
  const icon = { design: 'graphic', audio: 'music', music: 'music', video: 'video', animation: 'video', font: 'graphic', source: 'layers', 'ui-component': 'app', palette: 'styles' }[asset?.type] ?? 'image';
  return <div className="thumb" style={style}>{url ? <img src={url} alt={asset.name} loading="lazy" /> : <Icon name={icon} size={22} />}</div>;
}

export function AssetCard({ asset, onClick, selected, actions }) {
  return (
    <div className={`card flush asset-card hover ${selected ? 'selected' : ''}`} onClick={onClick} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onClick?.()}>
      <div className="badges">
        {asset.favorite && <span className="pill accent"><Icon name="star" size={11} /></span>}
        {asset.approved && <span className="pill ok"><Icon name="check" size={11} /> Approved</span>}
        {asset.currentVersion > 1 && <span className="pill">v{asset.currentVersion}</span>}
      </div>
      <Thumb asset={asset} />
      <div className="meta">
        <div className="name" title={asset.name}>{asset.name}</div>
        <div className="row between small faint"><span>{asset.type} · {asset.workspace}</span><span>{fmtDate(asset.updatedAt)}</span></div>
        {actions}
      </div>
    </div>
  );
}

/** Uploads files to the asset library with client-side validation of size. */
export function UploadButton({ projectId, workspace, type, onUploaded, label = 'Upload', className = 'btn', accept }) {
  const { toast } = useApp();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const onFiles = async (files) => {
    setBusy(true);
    for (const f of files) {
      try {
        const guessed = type ?? (f.type.startsWith('audio') ? 'audio' : f.type.startsWith('video') ? 'video' : f.type.includes('font') ? 'font' : f.type.startsWith('image') ? 'image' : 'source');
        const r = await api.upload('/assets/upload', f, { name: f.name.replace(/\.[^.]+$/, ''), projectId, workspace, type: guessed });
        toast(r.duplicateFile ? `${f.name} added (identical file already stored, reused)` : `${f.name} uploaded`, 'ok');
        onUploaded?.(r.asset);
      } catch (e) { toast(`${f.name}: ${e.message}`, 'error'); }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
  };
  return (
    <>
      <button className={className} onClick={() => input.current?.click()} disabled={busy}>{busy ? <Spinner /> : <Icon name="upload" />} {label}</button>
      <input ref={input} type="file" multiple hidden accept={accept} onChange={(e) => onFiles([...e.target.files])} />
    </>
  );
}

/** Choose assets from the shared library (any workspace) or upload new ones. */
export function AssetPicker({ title = 'Choose from the asset library', projectId, types, onPick, onClose, multiple = false }) {
  const [scope, setScope] = useState(projectId ? 'project' : 'all');
  const [q, setQ] = useState('');
  const [items, setItems] = useState(null);
  const [picked, setPicked] = useState([]);
  const load = () => api.get('/assets', { projectId: scope === 'project' ? projectId : undefined, type: types?.join(','), q, limit: 60 }).then((r) => setItems(r.items));
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [scope, q]);
  const toggle = (a) => (multiple ? setPicked((p) => (p.some((x) => x.id === a.id) ? p.filter((x) => x.id !== a.id) : [...p, a])) : onPick([a]));
  return (
    <Modal title={title} onClose={onClose} wide footer={multiple && <button className="btn primary" disabled={!picked.length} onClick={() => onPick(picked)}>Use {picked.length || ''} selected</button>}>
      <div className="row wrap" style={{ marginBottom: 14 }}>
        {projectId && <button className={`chip ${scope === 'project' ? 'on' : ''}`} onClick={() => setScope('project')}>This project</button>}
        <button className={`chip ${scope === 'all' ? 'on' : ''}`} onClick={() => setScope('all')}>All projects</button>
        <input className="input" style={{ maxWidth: 240 }} placeholder="Search assets" value={q} onChange={(e) => setQ(e.target.value)} />
        <div style={{ flex: 1 }} />
        <UploadButton projectId={projectId} onUploaded={(a) => setItems((i) => [a, ...(i ?? [])])} label="Upload new" />
      </div>
      {!items ? <Spinner /> : items.length ? (
        <div className="grid auto">{items.map((a) => <AssetCard key={a.id} asset={a} selected={picked.some((p) => p.id === a.id)} onClick={() => toggle(a)} />)}</div>
      ) : <Empty icon="assets" title="No matching assets">Upload a file or create one in a workspace.</Empty>}
    </Modal>
  );
}

export function ColourField({ value, onChange, label }) {
  const [text, setText] = useState(value ?? '');
  useEffect(() => setText(value ?? ''), [value]);
  return (
    <label className="field">{label}
      <div className="row">
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(value ?? '') ? value : '#000000'} onChange={(e) => onChange(e.target.value)} aria-label={`${label} picker`} />
        <input className="input mono" value={text} maxLength={7} onChange={(e) => { setText(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase()); }} aria-label={`${label} HEX`} />
      </div>
    </label>
  );
}

export function Field({ label, children, hint }) {
  return <label className="field">{label}{children}{hint && <span className="faint small">{hint}</span>}</label>;
}

/** Combo: pick a suggested option or type free text. */
export function OptionInput({ value, onChange, options, placeholder, listId }) {
  return (
    <>
      <input className="input" list={listId} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <datalist id={listId}>{options.map((o) => <option key={o} value={o} />)}</datalist>
    </>
  );
}

export function GenerationRow({ g, onRetry }) {
  return (
    <div className="stack tight" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
      <div className="row between"><div className="row"><StatusPill status={g.status} /><span className="small">{g.task}</span></div><span className="faint small">{fmtDate(g.createdAt)}</span></div>
      <div className="faint small">{g.provider ? `${g.provider} · ${g.model}` : 'No provider'}{g.input?.styleName ? ` · ${g.input.styleName}` : ''}{g.cost?.amount != null ? ` · ~$${g.cost.amount.toFixed(4)}` : ''}</div>
      {g.error && <div className="small" style={{ color: 'var(--danger)' }}>{g.error.message}</div>}
      {g.outputText && <div className="small muted" style={{ whiteSpace: 'pre-wrap', maxHeight: 80, overflow: 'hidden' }}>{g.outputText}</div>}
      {onRetry && ['failed', 'cancelled'].includes(g.status) && g.error?.code !== 'provider_not_configured' && <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => onRetry(g)}>Retry</button>}
    </div>
  );
}
