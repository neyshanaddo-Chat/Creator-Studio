import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, fmtDate, downloadUrl, pollGeneration } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { useHistory } from '../lib/useHistory.js';
import { Spinner, Field, AssetPicker, Modal, ErrorNote } from '../components/ui.jsx';
import { ProviderSelect, GenerationStatus } from '../components/GenerateControls.jsx';
import NeedProject from '../components/NeedProject.jsx';
import { rasterise, previewDataUrl } from '../lib/designRaster.js';
import { sanitizeDesign } from '../../../shared/design.js';
import {
  FORMATS, KIND_TYPES, STATUSES, OBJECTIVES, LAYOUTS, TEMPLATES, sanitizeCampaign, sanitizeDeliverable, newCampaign, campaignToTemplate, campaignFromTemplateData,
  campaignChecks, captionText, monthGrid, todayIso, uid,
} from '../../../shared/marketing.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const isTyping = (el) => el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
const KIND_ICON = { design: 'graphic', website: 'website', video: 'video', music: 'music', photo: 'image', copy: 'text' };
const OPEN_PATH = { design: (id) => `/studio/graphic/design/${id}`, website: (id) => `/studio/website/${id}`, video: (id) => `/studio/video/${id}`, music: (id) => `/studio/music/${id}`, photo: (id) => `/studio/image/${id}` };
const CHANNELS = [...new Set(Object.values(FORMATS).map((f) => f.channel))];
const CHANNEL_HUE = Object.fromEntries(CHANNELS.map((c, i) => [c, Math.round((i * 360) / CHANNELS.length)]));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const formatOptions = Object.entries(CHANNELS.reduce((acc, ch) => ({ ...acc, [ch]: Object.entries(FORMATS).filter(([, f]) => f.channel === ch) }), {}));

function FormatSelect({ value, onChange, label = 'Format' }) {
  return (
    <Field label={label}>
      <select className="input" value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>
        {formatOptions.map(([ch, list]) => <optgroup key={ch} label={ch}>{list.map(([k, f]) => <option key={k} value={k}>{f.label}{f.w ? ` · ${f.w}×${f.h}` : ''}</option>)}</optgroup>)}
      </select>
    </Field>
  );
}

const previews = new Map();
/** Raster preview of a linked design (cached per version). */
function DesignPreview({ info }) {
  const [src, setSrc] = useState(null);
  const key = info ? `${info.id}:${info.currentVersion}` : '';
  useEffect(() => {
    if (!info || info.missing) return;
    let live = true;
    if (!previews.has(key)) previews.set(key, api.get(`/designs/${info.id}`).then((a) => previewDataUrl(sanitizeDesign(a.current.source), 420)).catch(() => null));
    previews.get(key).then((u) => live && setSrc(u));
    return () => { live = false; };
  }, [key]);
  return src ? <img src={src} alt={info?.name ?? ''} /> : <Spinner />;
}

function DeliverablePreview({ d, info }) {
  const f = FORMATS[d.format];
  if (f.kind === 'design' && d.assetId && info && !info.missing) return <div className="mk-preview" style={{ aspectRatio: `${f.w} / ${f.h}` }}><DesignPreview info={info} /></div>;
  if (info && !info.missing && info.mime?.startsWith('image/')) return <div className="mk-preview"><img src={`/api/assets/${info.id}/file?v=${info.currentVersion}`} alt="" /></div>;
  if (info && !info.missing && info.metadata?.renderAssetId && info.type === 'photo-edit') return <div className="mk-preview"><img src={`/api/assets/${info.metadata.renderAssetId}/file`} alt="" /></div>;
  return (
    <div className="mk-preview empty" style={f.w ? { aspectRatio: `${f.w} / ${f.h}` } : undefined}>
      <Icon name={KIND_ICON[f.kind]} size={22} />
      <span className="small faint">{info?.missing ? 'Linked asset was deleted' : d.assetId ? info?.name : f.kind === 'copy' ? 'Copy only' : 'Not built yet'}</span>
    </div>
  );
}

function DeliverableCard({ d, info, setD, onRemove, onBuild, onCopy, onRender, onLink, busy, highlight }) {
  const f = FORMATS[d.format];
  const [open, setOpen] = useState(false);
  const cap = f.social ? captionText(d) : '';
  const over = f.captionMax && cap.length > f.captionMax;
  const set = (fn, key) => setD((x) => { fn(x); return x; }, key && `${key}-${d.id}`);
  return (
    <article className={`card mk-card ${highlight ? 'flash' : ''}`} id={`dlv-${d.id}`} data-testid="deliverable">
      <DeliverablePreview d={d} info={info} />
      <div className="row between wrap" style={{ gap: 6 }}>
        <input className="input mk-name" value={d.name} aria-label="Deliverable name" onChange={(e) => { const v = e.target.value; set((x) => { x.name = v; }, 'name'); }} />
        <span className="pill small" style={{ '--hue': CHANNEL_HUE[f.channel] }}>{f.channel}</span>
      </div>
      <span className="faint small">{f.label}{f.w ? ` · ${f.w}×${f.h}` : ''}</span>
      <div className="grid cols-2" style={{ gap: 6 }}>
        <select className="input" value={d.status} aria-label="Status" onChange={(e) => { const v = e.target.value; set((x) => { x.status = v; }); }}>{Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input className="input" type="date" value={d.date ?? ''} aria-label="Date" onChange={(e) => { const v = e.target.value || null; set((x) => { x.date = v; }); }} />
      </div>
      {d.copy.headline && !open && <p className="mk-headline">{d.copy.headline}</p>}
      <button className="btn ghost sm" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide copy' : d.copy.headline || d.copy.body ? 'Edit copy' : 'Write copy'}</button>
      {open && (
        <div className="stack tight">
          <Field label={f.kind === 'copy' && d.format === 'email' ? 'Subject line' : 'Headline'}><input className="input" value={d.copy.headline} onChange={(e) => { const v = e.target.value; set((x) => { x.copy.headline = v; }, 'h'); }} /></Field>
          <Field label={f.kind === 'copy' ? 'Text' : 'Supporting text'}><textarea className="input" value={d.copy.body} style={{ minHeight: f.kind === 'copy' ? 160 : 60 }} onChange={(e) => { const v = e.target.value; set((x) => { x.copy.body = v; }, 'b'); }} /></Field>
          <Field label="Call to action"><input className="input" value={d.copy.cta} onChange={(e) => { const v = e.target.value; set((x) => { x.copy.cta = v; }, 'c'); }} /></Field>
          {f.social && (
            <>
              <Field label="Post text"><textarea className="input" value={d.copy.caption} onChange={(e) => { const v = e.target.value; set((x) => { x.copy.caption = v; }, 'cap'); }} /></Field>
              <Field label="Hashtags"><input className="input" value={d.copy.hashtags.map((h) => `#${h}`).join(' ')} onChange={(e) => { const v = e.target.value; set((x) => { x.copy.hashtags = v.split(/[\s,]+/).map((h) => h.replace(/^#+/, '')).filter(Boolean); }, 'tags'); }} placeholder="#launch #newin" /></Field>
              <span className={`small ${over ? 'warn-text' : 'faint'}`}>{cap.length}{f.captionMax ? ` / ${f.captionMax}` : ''} characters</span>
            </>
          )}
          <div className="grid cols-2" style={{ gap: 6 }}>
            <Field label="Time (optional)"><input className="input" type="time" value={d.time} onChange={(e) => { const v = e.target.value; set((x) => { x.time = v; }); }} /></Field>
            {f.kind === 'design' && <Field label="Layout"><select className="input" value={d.layout} onChange={(e) => { const v = e.target.value; set((x) => { x.layout = v; }); }}>{Object.entries(LAYOUTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
          </div>
          <Field label="Notes"><textarea className="input" value={d.notes} onChange={(e) => { const v = e.target.value; set((x) => { x.notes = v; }, 'notes'); }} /></Field>
        </div>
      )}
      <div className="row wrap" style={{ gap: 4 }}>
        <button className="btn sm" disabled={busy} onClick={onCopy}><Icon name="sparkle" size={14} /> Copy</button>
        {f.kind !== 'copy' && !d.assetId && <button className="btn sm primary" disabled={busy} onClick={() => onBuild(false)}>{f.kind === 'design' ? 'Create design' : `Start ${f.kind === 'photo' ? 'photo edit' : f.kind}`}</button>}
        {f.kind === 'design' && d.assetId && <button className="btn sm" disabled={busy} onClick={() => onBuild(true)} title="Rebuild from the current copy and key visual. The design keeps its history.">Rebuild</button>}
        {f.kind !== 'copy' && <button className="btn sm ghost" onClick={onLink}>{d.assetId ? 'Relink' : 'Link existing'}</button>}
        {d.assetId && OPEN_PATH[f.kind] && info && !info.missing && <Link className="btn sm ghost" to={OPEN_PATH[f.kind](d.assetId)}>Open</Link>}
        {f.kind === 'design' && d.assetId && <button className="btn sm ghost" disabled={busy} onClick={() => onRender('png')}><Icon name="download" size={14} /> PNG</button>}
        {f.print && d.assetId && <button className="btn sm ghost" disabled={busy} onClick={() => onRender('pdf')}><Icon name="download" size={14} /> PDF</button>}
        <button className="btn sm ghost icon-only" onClick={onRemove} aria-label={`Remove ${d.name}`}><Icon name="trash" size={14} /></button>
      </div>
    </article>
  );
}

function Calendar({ doc, setDoc, onOpen }) {
  const first = doc.startDate ?? todayIso();
  const [ym, setYm] = useState([+first.slice(0, 4), +first.slice(5, 7)]);
  const [dragId, setDragId] = useState(null);
  const [milestone, setMilestone] = useState({ date: first, title: '' });
  const days = monthGrid(ym[0], ym[1]);
  const byDay = useMemo(() => {
    const m = {};
    for (const d of doc.deliverables) if (d.date) (m[d.date] ??= []).push(d);
    return m;
  }, [doc.deliverables]);
  const events = useMemo(() => doc.events.reduce((m, e) => ({ ...m, [e.date]: [...(m[e.date] ?? []), e] }), {}), [doc.events]);
  const move = (n) => setYm(([y, m]) => { const t = m + n; return [y + Math.floor((t - 1) / 12), ((t - 1) % 12 + 12) % 12 + 1]; });
  const drop = (date) => { if (!dragId) return; setDoc((d) => { const x = d.deliverables.find((y) => y.id === dragId); if (x) x.date = date; return d; }); setDragId(null); };
  const unscheduled = doc.deliverables.filter((d) => !d.date);
  const today = todayIso();
  const inRange = (day) => doc.startDate && day >= doc.startDate && (!doc.endDate || day <= doc.endDate);
  const chip = (d) => (
    <button key={d.id} className={`mk-chip st-${d.status}`} draggable onDragStart={(e) => { setDragId(d.id); e.dataTransfer.setData('text/plain', d.id); }} onDragEnd={() => setDragId(null)}
      style={{ '--hue': CHANNEL_HUE[FORMATS[d.format].channel] }} onClick={() => onOpen(d.id)} title={`${d.name} · ${FORMATS[d.format].label} · ${STATUSES[d.status]}`} data-testid="cal-chip">
      <span className="dot" />{d.time ? `${d.time} ` : ''}{d.name}
    </button>
  );
  return (
    <div className="stack">
      <div className="row between wrap" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn sm ghost" onClick={() => move(-1)} aria-label="Previous month">‹</button>
          <h2 style={{ margin: 0, minWidth: 170, textAlign: 'center' }} data-testid="cal-month">{MONTHS[ym[1] - 1]} {ym[0]}</h2>
          <button className="btn sm ghost" onClick={() => move(1)} aria-label="Next month">›</button>
          {doc.startDate && <button className="btn sm ghost" onClick={() => setYm([+doc.startDate.slice(0, 4), +doc.startDate.slice(5, 7)])}>Campaign start</button>}
        </div>
        <div className="row wrap" style={{ gap: 6, alignItems: 'end' }}>
          <input className="input" type="date" value={milestone.date} aria-label="Milestone date" onChange={(e) => setMilestone({ ...milestone, date: e.target.value })} style={{ width: 'auto' }} />
          <input className="input" value={milestone.title} aria-label="Milestone" placeholder="Milestone, e.g. Launch day" onChange={(e) => setMilestone({ ...milestone, title: e.target.value })} style={{ width: 200 }} />
          <button className="btn sm" disabled={!milestone.title.trim() || !milestone.date} onClick={() => { setDoc((d) => { d.events.push({ id: uid('evt'), date: milestone.date, title: milestone.title.trim() }); return d; }); setMilestone({ ...milestone, title: '' }); }}><Icon name="plus" size={14} /> Milestone</button>
        </div>
      </div>
      <div className="mk-cal" role="grid" aria-label="Content calendar">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="mk-dow">{d}</div>)}
        {days.map((day) => (
          <div key={day} role="gridcell" data-date={day} className={`mk-day ${+day.slice(5, 7) !== ym[1] ? 'other' : ''} ${day === today ? 'today' : ''} ${inRange(day) ? 'in' : ''}`}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); drop(day); }}>
            <span className="mk-num">{+day.slice(8)}</span>
            {(events[day] ?? []).map((e) => <span key={e.id} className="mk-event" title={e.title}>★ {e.title}<button className="mk-x" aria-label={`Remove ${e.title}`} onClick={() => setDoc((d) => { d.events = d.events.filter((x) => x.id !== e.id); return d; })}>×</button></span>)}
            {(byDay[day] ?? []).map(chip)}
          </div>
        ))}
      </div>
      <div className="card mk-tray" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (dragId) { setDoc((d) => { d.deliverables.find((y) => y.id === dragId).date = null; return d; }); setDragId(null); } }} data-testid="unscheduled">
        <div className="panel-title">Not scheduled ({unscheduled.length})</div>
        <div className="row wrap" style={{ gap: 6 }}>{unscheduled.length ? unscheduled.map(chip) : <span className="faint small">Drag a deliverable here to take it off the calendar.</span>}</div>
      </div>
      <div className="row wrap small faint" style={{ gap: 12 }}>{CHANNELS.filter((ch) => doc.deliverables.some((d) => FORMATS[d.format].channel === ch)).map((ch) => <span key={ch} className="row" style={{ gap: 4 }}><span className="mk-swatch" style={{ '--hue': CHANNEL_HUE[ch] }} />{ch}</span>)}</div>
    </div>
  );
}

function CampaignEditor({ campaignId }) {
  const { toast } = useApp();
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState('');
  const [savedJson, setSavedJson] = useState('');
  const [tab, setTab] = useState('brief');
  const [linked, setLinked] = useState({});
  const [brands, setBrands] = useState([]);
  const [picker, setPicker] = useState(null);
  const [versionNote, setVersionNote] = useState(null);
  const [showVersions, setShowVersions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [gen, setGen] = useState(null);
  const [busy, setBusy] = useState(null);
  const [ai, setAi] = useState({ count: 8, guidance: '', visual: '', provider: {} });
  const [addFormat, setAddFormat] = useState('instagram-post');
  const [filter, setFilter] = useState({ channel: '', status: '' });
  const [flash, setFlash] = useState(null);
  const { doc, commit, undo, redo, reset, canUndo, canRedo } = useHistory(null);

  const loadLinked = useCallback((id) => api.get(`/campaigns/${id}/linked`).then((r) => setLinked(r.assets)).catch(() => {}), []);
  const loadAsset = useCallback((a) => {
    const c = sanitizeCampaign(a.current.source);
    setAsset(a); setName(a.name); reset(c); setSavedJson(JSON.stringify(c)); loadLinked(a.id);
  }, [reset, loadLinked]);
  useEffect(() => { api.get(`/campaigns/${campaignId}`).then((a) => { loadAsset(a); api.get('/brands', { projectId: a.projectId }).then((b) => setBrands(b.items ?? b)).catch(() => {}); }).catch(setError); }, [campaignId, loadAsset]);

  const setDoc = (fn, key) => commit((d) => sanitizeCampaign(fn(clone(d)) ?? d), key);
  const setField = (k, key = k) => (v) => setDoc((d) => { d[k] = v; return d; }, key);
  const dirty = doc && (JSON.stringify(doc) !== savedJson || name !== asset?.name);
  const checks = useMemo(() => (doc ? campaignChecks(doc) : []), [doc]);

  const save = async (asVersion, note) => {
    if (!doc || saving) return null;
    setSaving(true);
    try {
      const a = await api.put(`/campaigns/${asset.id}`, { campaign: doc, name: name.trim() || asset.name, changes: note || (asVersion ? 'Saved version' : 'Saved') });
      setAsset(a); setSavedJson(JSON.stringify(doc)); setVersionNote(null); loadLinked(a.id);
      toast(`Saved as version ${a.currentVersion}`, 'ok');
      return a;
    } catch (e) { toast(e.message, 'error'); return null; } finally { setSaving(false); }
  };
  const ensureSaved = async (why) => !dirty || !!(await save(false, why));
  const restore = async (n) => {
    try { await api.post(`/assets/${asset.id}/versions/${n}/restore`); loadAsset(await api.get(`/campaigns/${asset.id}`)); toast(`Restored version ${n}`, 'ok'); } catch (e) { toast(e.message, 'error'); }
  };

  useEffect(() => {
    const onKey = (e) => {
      if (!doc || isTyping(document.activeElement) || document.querySelector('.modal-back')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    const h = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const generate = async (body, what) => {
    setBusy(what);
    try {
      if (!(await ensureSaved('Saved before generating'))) return;
      const g = await api.post(`/campaigns/${asset.id}/generate`, { ...body, ...ai.provider });
      setGen(g);
      if (g.status === 'failed') return;
      const done = await pollGeneration(g.id, setGen);
      if (done.status === 'completed') {
        loadAsset(await api.get(`/campaigns/${asset.id}`));
        toast({ plan: 'Deliverables planned and scheduled', copy: 'Copy written', visual: 'Key visual generated' }[body.kind], 'ok');
      }
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const build = async (deliverableIds, rebuild = false) => {
    setBusy('build');
    try {
      if (!(await ensureSaved('Saved before building'))) return;
      const r = await api.post(`/campaigns/${asset.id}/build`, { deliverableIds, rebuild });
      loadAsset(r.campaign);
      toast(r.built ? `${rebuild ? 'Rebuilt' : 'Created'} ${r.built} deliverable${r.built === 1 ? '' : 's'}` : 'Everything is already built', r.built ? 'ok' : undefined);
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const renderOne = async (d, format) => {
    const a = await api.get(`/designs/${d.assetId}`);
    const blob = await rasterise(sanitizeDesign(a.current.source), { mime: format === 'pdf' ? 'image/jpeg' : 'image/png', quality: 0.92 });
    return api.upload(`/campaigns/${asset.id}/render-upload?format=${format}&deliverableId=${d.id}`, blob);
  };
  const render = async (d, format) => {
    setBusy(`render-${d.id}`);
    try {
      if (!(await ensureSaved('Saved before rendering'))) return;
      const r = await renderOne(d, format);
      downloadUrl(r.downloadUrl, r.name);
      toast(`Exported ${r.name}${format === 'png' ? '. Saved to the asset library.' : ''}`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const renderAll = async () => {
    const list = doc.deliverables.filter((d) => FORMATS[d.format].kind === 'design' && d.assetId && linked[d.assetId] && !linked[d.assetId].missing);
    if (!list.length) { toast('Create the designs first.', 'error'); return; }
    setBusy('render-all');
    try {
      if (!(await ensureSaved('Saved before rendering'))) return;
      for (const [i, d] of list.entries()) { setBusy(`render-all ${i + 1}/${list.length}`); await renderOne(d, 'png'); }
      toast(`Rendered ${list.length} PNG${list.length === 1 ? '' : 's'} into the asset library`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const exportServer = async (format) => {
    setBusy(`export-${format}`);
    try {
      if (!(await ensureSaved('Saved before export'))) return;
      const r = await api.post(`/campaigns/${asset.id}/export`, { format });
      downloadUrl(r.downloadUrl, r.name); toast(`Exported ${r.name}`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const saveTemplate = async () => {
    try {
      await api.post('/templates', { workspace: 'marketing', name: name.trim().slice(0, 80) || 'Campaign template', description: `${doc.deliverables.length} deliverables · ${OBJECTIVES[doc.objective]}`, data: campaignToTemplate(doc) });
      toast('Saved as a reusable campaign template', 'ok');
    } catch (e) { toast(e.message, 'error'); }
  };
  const openDeliverable = (id) => { setTab('deliverables'); setFilter({ channel: '', status: '' }); setFlash(id); setTimeout(() => document.getElementById(`dlv-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); setTimeout(() => setFlash(null), 1600); };

  if (error) return <div className="page"><ErrorNote error={error} /><Link className="btn" to="/studio/marketing">Back to campaigns</Link></div>;
  if (!doc) return <div className="page"><Spinner /></div>;
  const brand = brands.find((b) => b.id === doc.brandId);
  const shown = doc.deliverables.filter((d) => (!filter.channel || FORMATS[d.format].channel === filter.channel) && (!filter.status || d.status === filter.status));
  const kv = doc.keyVisualAssetId;
  const ready = doc.deliverables.filter((d) => ['approved', 'scheduled', 'published'].includes(d.status)).length;

  return (
    <div className="page design-page" style={{ maxWidth: 1680 }}>
      <div className="design-bar card">
        <Link className="btn ghost sm" to="/studio/marketing" onClick={(e) => { if (dirty && !window.confirm('Leave without saving your changes?')) e.preventDefault(); }}><Icon name="chevron" size={14} className="flip" /> Campaigns</Link>
        <input className="input design-name" style={{ maxWidth: 240 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="Campaign name" />
        <div className="tabs" role="tablist" style={{ margin: 0, border: 0 }}>{[['brief', 'Brief'], ['deliverables', `Deliverables (${doc.deliverables.length})`], ['calendar', 'Calendar'], ['export', 'Export']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost icon-only" onClick={undo} disabled={!canUndo} aria-label="Undo"><Icon name="undo" size={16} /></button>
          <button className="btn sm ghost icon-only" onClick={redo} disabled={!canRedo} aria-label="Redo"><Icon name="redo" size={16} /></button>
        </div>
        <div style={{ flex: 1 }} />
        <span className="faint small">{ready} of {doc.deliverables.length} approved or later</span>
        {dirty && <span className="pill warn">Unsaved</span>}
        <button className="btn sm" onClick={() => setShowVersions(true)}><Icon name="history" size={14} /> Versions</button>
        <button className="btn sm" onClick={() => save(false)} disabled={saving || !dirty}>Save</button>
        <button className="btn sm primary" onClick={() => setVersionNote('')} disabled={saving}>Save version</button>
      </div>

      {gen && ['pending', 'processing', 'failed'].includes(gen.status) && <div style={{ marginBottom: 12 }}><GenerationStatus g={gen} /></div>}

      {tab === 'brief' && (
        <div className="mk-brief">
          <div className="card stack">
            <div className="panel-title">Campaign brief</div>
            <Field label="Key message"><textarea className="input" value={doc.message} aria-label="Key message" onChange={(e) => setField('message')(e.target.value)} placeholder="The one thing people should remember, in a sentence." /></Field>
            <div className="grid cols-2">
              <Field label="Objective"><select className="input" value={doc.objective} onChange={(e) => setField('objective')(e.target.value)}>{Object.entries(OBJECTIVES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Brand identity"><select className="input" value={doc.brandId ?? ''} aria-label="Brand" onChange={(e) => setField('brandId')(e.target.value || null)}><option value="">None</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
              <Field label="Starts"><input className="input" type="date" value={doc.startDate ?? ''} aria-label="Start date" onChange={(e) => setField('startDate')(e.target.value || null)} /></Field>
              <Field label="Ends"><input className="input" type="date" value={doc.endDate ?? ''} aria-label="End date" onChange={(e) => setField('endDate')(e.target.value || null)} /></Field>
            </div>
            <Field label="Audience"><input className="input" value={doc.audience} onChange={(e) => setField('audience')(e.target.value)} placeholder="Who it is for" /></Field>
            <Field label="Offer or news"><input className="input" value={doc.offer} aria-label="Offer" onChange={(e) => setField('offer')(e.target.value)} placeholder="20% off launch week, free shipping" /></Field>
            <div className="grid cols-2">
              <Field label="Call to action"><input className="input" value={doc.cta} aria-label="Call to action" onChange={(e) => setField('cta')(e.target.value)} placeholder="Shop now" /></Field>
              <Field label="Link"><input className="input" value={doc.url} onChange={(e) => setField('url')(e.target.value)} placeholder="https://" /></Field>
            </div>
            <Field label="Tone of voice"><input className="input" value={doc.tone} onChange={(e) => setField('tone')(e.target.value)} placeholder="Warm, confident, never pushy" /></Field>
            <Field label="Notes"><textarea className="input" value={doc.notes} onChange={(e) => setField('notes')(e.target.value)} /></Field>
          </div>
          <div className="stack">
            <div className="card stack">
              <div className="panel-title">Key visual</div>
              {kv ? <div className="mk-kv"><img src={`/api/assets/${kv}/file`} alt="Key visual" /></div> : <p className="faint small">The key visual is placed in every design deliverable. Choose one from the library or generate it.</p>}
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn sm" onClick={() => setPicker({ for: 'kv' })}><Icon name="assets" size={14} /> {kv ? 'Change' : 'Choose image'}</button>
                {kv && <button className="btn sm ghost" onClick={() => setField('keyVisualAssetId')(null)}>Remove</button>}
              </div>
              <Field label="Describe the picture (optional)"><input className="input" value={ai.visual} onChange={(e) => setAi({ ...ai, visual: e.target.value })} placeholder="A brass lamp glowing on an oak desk at dawn" /></Field>
              <button className="btn sm" disabled={!!busy} onClick={() => generate({ kind: 'visual', guidance: ai.visual }, 'visual')}><Icon name="sparkle" size={14} /> {busy === 'visual' ? 'Generating…' : 'Generate key visual'}</button>
            </div>
            <div className="card stack">
              <div className="panel-title">Plan with AI</div>
              <p className="faint small">Drafts deliverables across channels with copy and dates from this brief{brand ? ` and the ${brand.name} brand` : ''}. They are added to the campaign as drafts for you to edit.</p>
              <div className="row wrap" style={{ gap: 6, alignItems: 'end' }}>
                <Field label="How many"><input className="input" type="number" min={1} max={20} value={ai.count} style={{ width: 80 }} onChange={(e) => setAi({ ...ai, count: Math.max(1, Math.min(20, +e.target.value || 8)) })} /></Field>
                <button className="btn primary" disabled={!!busy || (!doc.message.trim() && !doc.offer.trim())} onClick={() => generate({ kind: 'plan', count: ai.count }, 'plan')}><Icon name="sparkle" /> {busy === 'plan' ? 'Planning…' : 'Plan deliverables'}</button>
              </div>
              <details className="adv"><summary>Provider</summary><div style={{ paddingTop: 6 }}><ProviderSelect task="text" value={ai.provider} onChange={(v) => setAi({ ...ai, provider: v })} /></div></details>
            </div>
            <div className="card stack">
              <div className="panel-title">Ready to launch?</div>
              {checks.length ? <ul className="mk-checks">{checks.slice(0, 12).map((c, i) => <li key={i} className={c.level}>{c.deliverableId ? <button className="linkish" onClick={() => openDeliverable(c.deliverableId)}>{c.text}</button> : c.text}</li>)}{checks.length > 12 && <li className="info">and {checks.length - 12} more</li>}</ul> : <p className="small"><Icon name="check" size={14} /> Every deliverable has copy, an asset and a date.</p>}
              <button className="btn sm ghost" onClick={saveTemplate}>Save as reusable template</button>
            </div>
          </div>
        </div>
      )}

      {tab === 'deliverables' && (
        <div className="stack">
          <div className="card row wrap" style={{ gap: 8, alignItems: 'end' }}>
            <FormatSelect value={addFormat} onChange={setAddFormat} label="New deliverable" />
            <button className="btn sm" onClick={() => { const id = uid('dlv'); setDoc((d) => { d.deliverables.push(sanitizeDeliverable({ id, format: addFormat, date: d.startDate })); return d; }); openDeliverable(id); }}><Icon name="plus" size={14} /> Add</button>
            <div style={{ flex: 1 }} />
            <select className="input" style={{ width: 'auto' }} value={filter.channel} aria-label="Filter by channel" onChange={(e) => setFilter({ ...filter, channel: e.target.value })}><option value="">All channels</option>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select>
            <select className="input" style={{ width: 'auto' }} value={filter.status} aria-label="Filter by status" onChange={(e) => setFilter({ ...filter, status: e.target.value })}><option value="">Any status</option>{Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <button className="btn sm" disabled={!!busy || !doc.deliverables.length} onClick={() => generate({ kind: 'copy', deliverableIds: shown.map((d) => d.id), guidance: ai.guidance }, 'copy')}><Icon name="sparkle" size={14} /> {busy === 'copy' ? 'Writing…' : `Write copy (${shown.length})`}</button>
            <button className="btn sm primary" disabled={!!busy} onClick={() => build(shown.map((d) => d.id))}>{busy === 'build' ? 'Building…' : 'Build all'}</button>
            <button className="btn sm" disabled={!!busy} onClick={renderAll}><Icon name="download" size={14} /> {busy?.startsWith('render-all') ? `Rendering ${busy.slice(11)}` : 'Render PNGs'}</button>
          </div>
          {!doc.deliverables.length ? (
            <div className="empty"><Icon name="marketing" size={28} /><h2>No deliverables yet</h2><p className="muted">Plan them with AI from the brief, or add formats one by one.</p></div>
          ) : (
            <div className="mk-grid">
              {shown.map((d) => (
                <DeliverableCard key={d.id} d={d} info={d.assetId ? linked[d.assetId] : null} busy={!!busy} highlight={flash === d.id}
                  setD={(fn, key) => setDoc((c) => { fn(c.deliverables.find((x) => x.id === d.id)); return c; }, key)}
                  onRemove={() => setDoc((c) => { c.deliverables = c.deliverables.filter((x) => x.id !== d.id); return c; })}
                  onBuild={(rebuild) => build([d.id], rebuild)} onCopy={() => generate({ kind: 'copy', deliverableIds: [d.id] }, 'copy')}
                  onRender={(f) => render(d, f)} onLink={() => setPicker({ for: 'link', id: d.id, kind: FORMATS[d.format].kind })} />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'calendar' && <Calendar doc={doc} setDoc={setDoc} onOpen={openDeliverable} />}

      {tab === 'export' && (
        <div className="grid cols-2" style={{ alignItems: 'start' }}>
          <div className="card stack">
            <div className="panel-title">Campaign bundle</div>
            <p className="small muted">A ZIP with a printable brief of every deliverable, PNGs of current designs, editable SVGs, the copy deck, the calendar and the linked videos, music, photos and landing page source.</p>
            <p className="faint small">Render PNGs first for pixel-exact images; designs without a current render are included as SVG.</p>
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn" disabled={!!busy} onClick={renderAll}><Icon name="download" size={14} /> Render PNGs</button>
              <button className="btn primary" disabled={!!busy} onClick={() => exportServer('bundle')}><Icon name="download" size={14} /> {busy === 'export-bundle' ? 'Exporting…' : 'Download bundle (ZIP)'}</button>
            </div>
          </div>
          <div className="card stack">
            <div className="panel-title">Other exports</div>
            <button className="btn" disabled={!!busy} onClick={() => exportServer('ics')}><Icon name="download" size={14} /> Calendar (.ics)</button>
            <button className="btn" disabled={!!busy} onClick={() => exportServer('csv')}><Icon name="download" size={14} /> Copy deck (.csv)</button>
            <button className="btn" disabled={!!busy} onClick={() => exportServer('json')}><Icon name="download" size={14} /> Editable JSON</button>
          </div>
        </div>
      )}

      {picker && (
        <AssetPicker title={picker.for === 'kv' ? 'Choose the key visual' : 'Link an existing asset'} projectId={asset.projectId}
          types={picker.for === 'kv' ? ['image', 'illustration', 'background', 'character'] : KIND_TYPES[picker.kind]}
          onClose={() => setPicker(null)}
          onPick={([x]) => {
            if (picker.for === 'kv') { if (!(x.current?.file?.mime ?? '').startsWith('image/')) { toast('Choose an image.', 'error'); return; } setField('keyVisualAssetId')(x.id); }
            else setDoc((c) => { c.deliverables.find((y) => y.id === picker.id).assetId = x.id; return c; });
            setLinked((l) => ({ ...l, [x.id]: { id: x.id, name: x.name, type: x.type, currentVersion: x.currentVersion, mime: x.current?.file?.mime ?? null, metadata: x.metadata } }));
            setPicker(null);
          }} />
      )}
      {versionNote !== null && (
        <Modal title="Save a version" onClose={() => setVersionNote(null)} footer={<><button className="btn ghost" onClick={() => setVersionNote(null)}>Cancel</button><button className="btn primary" disabled={saving} onClick={() => save(true, versionNote.trim() || 'Saved version')}>Save version</button></>}>
          <Field label="What changed?" hint="Shown in the version history."><input className="input" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} placeholder="Approved copy for week one" onKeyDown={(e) => e.key === 'Enter' && save(true, versionNote.trim() || 'Saved version')} /></Field>
        </Modal>
      )}
      {showVersions && (
        <Modal title="Version history" onClose={() => setShowVersions(false)}>
          <p className="muted small">Saving, AI steps and building each add a version. Restoring a version never deletes designs or other work it created.</p>
          {asset.versions.map((v) => (
            <div key={v.id} className="row" style={{ borderBottom: '1px solid var(--border)', padding: '8px 0' }}>
              <span style={{ flex: 1 }}><strong>v{v.versionNumber}</strong> <span className="faint small">{v.changes} · {v.source?.deliverables?.length ?? 0} deliverables · {fmtDate(v.createdAt)}</span></span>
              {v.versionNumber === asset.currentVersion ? <span className="pill">Current</span> : <button className="btn sm" onClick={() => { setShowVersions(false); restore(v.versionNumber); }}>Restore</button>}
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}

function CampaignList() {
  const { projectId, project, toast } = useApp();
  const navigate = useNavigate();
  const [list, setList] = useState(null);
  const [saved, setSaved] = useState([]);
  const [brands, setBrands] = useState([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', template: 'product-launch', startDate: todayIso(), brandId: '', message: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get('/campaigns', { projectId }).then(setList).catch((e) => toast(e.message, 'error'));
    api.get('/templates', { workspace: 'marketing' }).then(setSaved).catch(() => {});
    api.get('/brands', { projectId }).then((b) => { const items = b.items ?? b; setBrands(items); if (items[0]) setForm((f) => ({ ...f, brandId: f.brandId || items[0].id })); }).catch(() => {});
  }, [projectId, toast]);
  const create = async () => {
    setBusy(true);
    try {
      const userTpl = saved.find((t) => t.id === form.template);
      const base = userTpl ? campaignFromTemplateData(userTpl.data, form.startDate) : newCampaign({ template: form.template, startDate: form.startDate });
      const a = await api.post('/campaigns', { projectId, name: form.name.trim(), campaign: { ...base, brandId: form.brandId || null, message: form.message } });
      navigate(`/studio/marketing/${a.id}`);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const remove = async (a) => {
    if (!window.confirm(`Delete "${a.name}"? The designs and other work it created stay in the library.`)) return;
    try { await api.del(`/assets/${a.id}`); setList((x) => x.filter((y) => y.id !== a.id)); } catch (e) { toast(e.message, 'error'); }
  };
  const removeTemplate = async (t) => {
    try { await api.del(`/templates/${t.id}`); setSaved((x) => x.filter((y) => y.id !== t.id)); if (form.template === t.id) setForm({ ...form, template: 'blank' }); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Marketing Studio</h1><p className="muted">Plan campaigns from one brief and brand, produce coordinated posts, ads, print, email, landing pages, video and music, and schedule them on a content calendar for {project?.name}.</p></div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> New campaign</button>
      </div>
      {!list ? <Spinner /> : list.length ? (
        <div className="grid auto-lg">
          {list.map((a) => (
            <div key={a.id} className="card stack tight">
              <Link to={`/studio/marketing/${a.id}`} className="row" style={{ gap: 10 }}><span className="music-badge"><Icon name="marketing" size={20} /></span><strong>{a.name}</strong></Link>
              <span className="faint small">{OBJECTIVES[a.metadata?.objective] ?? 'Campaign'} · {a.metadata?.startDate ?? 'no dates'}{a.metadata?.endDate ? ` to ${a.metadata.endDate}` : ''} · {a.metadata?.deliverables ?? 0} deliverables · {a.metadata?.ready ?? 0} approved · v{a.currentVersion} · {fmtDate(a.updatedAt)}</span>
              <div className="row" style={{ gap: 4 }}><button className="btn ghost xs" onClick={() => remove(a)} aria-label={`Delete ${a.name}`}><Icon name="trash" size={14} /></button></div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty"><Icon name="marketing" size={28} /><h2>No campaigns yet</h2><p className="muted">Start from a campaign template or a blank brief.</p><button className="btn primary" onClick={() => setCreating(true)}>New campaign</button></div>
      )}
      {creating && (
        <Modal title="New campaign" wide onClose={() => setCreating(false)} footer={<><button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button><button className="btn primary" disabled={!form.name.trim() || busy} onClick={create}>{busy ? <Spinner /> : null}Create campaign</button></>}>
          <div className="stack">
            <Field label="Campaign name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Spring launch" /></Field>
            <div className="field">Template
              <div className="mk-templates">
                {[...Object.entries(TEMPLATES).map(([k, t]) => ({ id: k, name: t.label, description: `${t.description} ${t.deliverables.length} deliverables over ${t.days + 1} days.` })), { id: 'blank', name: 'Blank', description: 'Start with an empty plan.' }, ...saved.map((t) => ({ ...t, mine: true }))].map((t) => (
                  <button key={t.id} type="button" className={`mk-tpl ${form.template === t.id ? 'on' : ''}`} onClick={() => setForm({ ...form, template: t.id })} aria-pressed={form.template === t.id}>
                    <strong>{t.name}{t.mine && <span className="pill small" style={{ marginLeft: 6 }}>Yours</span>}</strong><span className="small faint">{t.description}</span>
                    {t.mine && <span className="mk-x" role="button" tabIndex={0} aria-label={`Delete template ${t.name}`} onClick={(e) => { e.stopPropagation(); removeTemplate(t); }}>×</span>}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid cols-2">
              <Field label="Start date"><input className="input" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
              <Field label="Brand identity"><select className="input" value={form.brandId} onChange={(e) => setForm({ ...form, brandId: e.target.value })}><option value="">None</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
            </div>
            <Field label="Key message (optional)"><textarea className="input" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="What should people remember?" /></Field>
            {!brands.length && <p className="faint small">No brand in this project yet. You can add one in <Link to="/studio/graphic">Graphic Design</Link>; designs use neutral colours until then.</p>}
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function MarketingStudio() {
  const { campaignId } = useParams();
  const { projectId, catalog } = useApp();
  if (!catalog) return <div className="page"><Spinner /></div>;
  if (campaignId) return <CampaignEditor campaignId={campaignId} />;
  if (!projectId) return <NeedProject workspace="marketing" title="Marketing Studio" />;
  return <CampaignList key={projectId} />;
}
