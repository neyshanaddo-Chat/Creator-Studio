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
  SECTION_TYPES, BACKGROUNDS, PADDINGS, DEVICE_WIDTHS, sanitizeSite, siteTemplates, newSection, renderPageHtml,
  applyBrandToSite, uid, slugify, themeCss,
} from '../../../shared/website.js';

const imageUrl = (id) => `/api/assets/${id}/file`;
const clone = (o) => JSON.parse(JSON.stringify(o));
const move = (arr, i, d) => { const a = [...arr]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };

/** Scaled live preview of one page in a sandboxed iframe (no scripts run inside). */
function PagePreview({ site, page, device = 'desktop', selectedId, onSelect, height, interactive = true }) {
  const box = useRef(null);
  const frame = useRef(null);
  const scroll = useRef(0);
  const [boxW, setBoxW] = useState(0);
  const [html, setHtml] = useState('');
  const width = DEVICE_WIDTHS[device];
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setBoxW(e.contentRect.width));
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  // Debounced render so typing stays responsive.
  useEffect(() => {
    const extra = interactive ? `\n[data-section]{cursor:pointer;outline-offset:-2px}[data-section]:hover{outline:2px dashed rgba(61,139,255,.6)}${selectedId ? `[data-section="${selectedId}"]{outline:3px solid #3d8bff !important}` : ''}` : '';
    const t = setTimeout(() => setHtml(renderPageHtml(site, page, { imageUrl, editor: interactive, extraCss: extra })), html ? 120 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site, page, selectedId, interactive]);
  const scale = boxW ? Math.min(1, boxW / width) : 1;
  const onLoad = () => {
    const doc = frame.current?.contentDocument;
    const win = frame.current?.contentWindow;
    if (!doc || !win) return;
    win.scrollTo(0, scroll.current);
    win.addEventListener('scroll', () => { scroll.current = win.scrollY; });
    if (!interactive) return;
    doc.addEventListener('click', (e) => {
      const a = e.target.closest('a, button, summary');
      if (a) e.preventDefault(); // links do not navigate inside the editor
      const sec = e.target.closest('[data-section]');
      if (sec) onSelect?.(sec.getAttribute('data-section'));
    });
  };
  // Bring the selected section into view when it changes from the outline.
  useEffect(() => {
    const el = selectedId && frame.current?.contentDocument?.querySelector(`[data-section="${selectedId}"]`);
    if (el) { const r = el.getBoundingClientRect(); if (r.top < 0 || r.top > frame.current.contentWindow.innerHeight - 60) el.scrollIntoView({ block: 'start' }); }
  }, [selectedId, html]);
  return (
    <div ref={box} className="site-preview-box" style={{ height }}>
      <div style={{ width: width * scale, height: '100%', margin: '0 auto', overflow: 'hidden' }}>
        <iframe
          ref={frame}
          title={`${page.name} preview`}
          sandbox="allow-same-origin"
          srcDoc={html}
          onLoad={onLoad}
          style={{ width, height: `${100 / scale}%`, transform: `scale(${scale})`, transformOrigin: '0 0', border: 0, background: '#fff', display: 'block', pointerEvents: interactive ? 'auto' : 'none' }}
        />
      </div>
    </div>
  );
}

/** One form control for a component field. Built from the component library spec. */
function FieldEditor({ spec, value, onChange, pages, projectId, onPickImage, k }) {
  switch (spec.kind) {
    case 'text': return <Field label={spec.label}><input className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>;
    case 'textarea': return <Field label={spec.label}><textarea className="input" style={{ minHeight: 80 }} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>;
    case 'code': return <Field label={spec.label} hint="Inserted as-is in the exported page. Scripts do not run in the editor preview."><textarea className="input mono" spellCheck={false} style={{ minHeight: 220, fontSize: 12 }} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>;
    case 'url': return (
      <Field label={spec.label}>
        <input className="input" list={`links-${k}`} value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="#section, page, https://… or mailto:" />
        <datalist id={`links-${k}`}>{pages.map((p) => <option key={p.id} value={p.path}>{p.name}</option>)}</datalist>
      </Field>
    );
    case 'select': return <div className="field">{spec.label}<div className="row wrap" style={{ gap: 6 }}>{spec.options.map((o) => <button type="button" key={o} className={`chip ${value === o ? 'on' : ''}`} onClick={() => onChange(o)}>{o}</button>)}</div></div>;
    case 'toggle': return <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} /> {spec.label}</label>;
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
                <summary><span>{Object.values(it).find((v) => typeof v === 'string' && v && v !== it.id && !/^ast_/.test(v))?.slice(0, 36) || `Item ${i + 1}`}</span>
                  <span className="row" style={{ gap: 2 }}>
                    <button type="button" className="btn ghost icon-only xs" aria-label="Move up" onClick={(e) => { e.preventDefault(); onChange(move(items, i, -1)); }}><Icon name="up" size={13} /></button>
                    <button type="button" className="btn ghost icon-only xs" aria-label="Move down" onClick={(e) => { e.preventDefault(); onChange(move(items, i, 1)); }}><Icon name="down" size={13} /></button>
                    <button type="button" className="btn ghost icon-only xs" aria-label="Remove item" onClick={(e) => { e.preventDefault(); onChange(items.filter((_, j) => j !== i)); }}><Icon name="trash" size={13} /></button>
                  </span>
                </summary>
                <div className="stack tight" style={{ paddingTop: 8 }}>
                  {Object.entries(spec.of).map(([fk, fs]) => <FieldEditor key={fk} k={`${k}-${i}-${fk}`} spec={fs} value={it[fk]} onChange={(v) => set(i, { [fk]: v })} pages={pages} projectId={projectId} onPickImage={onPickImage} />)}
                </div>
              </details>
            ))}
            {items.length < (spec.max ?? 20) && <button type="button" className="btn sm" onClick={() => onChange([...items, { id: uid('i'), ...Object.fromEntries(Object.entries(spec.of).map(([fk, fs]) => [fk, fs.kind === 'toggle' ? false : fs.kind === 'image' ? null : ''])) }])}><Icon name="plus" size={13} /> Add</button>}
          </div>
        </div>
      );
    }
    default: return null;
  }
}

function WebsiteEditor({ websiteId }) {
  const { catalog, toast } = useApp();
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const [brands, setBrands] = useState([]);
  const [pageId, setPageId] = useState(null);
  const [selected, setSelected] = useState(null);
  const [device, setDevice] = useState('desktop');
  const [view, setView] = useState('preview');
  const [panel, setPanel] = useState('page');
  const [picker, setPicker] = useState(null);
  const [adding, setAdding] = useState(false);
  const [versionNote, setVersionNote] = useState(null);
  const [showVersions, setShowVersions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(null);
  const [name, setName] = useState('');
  const [savedJson, setSavedJson] = useState('');
  const [gen, setGen] = useState({ brief: '', target: 'new', provider: {} });
  const [genState, setGenState] = useState(null);
  const { doc: site, commit, undo, redo, reset, canUndo, canRedo } = useHistory(null);
  const propsRef = useRef(null);
  // A new selection starts its properties at the top.
  useEffect(() => { if (propsRef.current) propsRef.current.scrollTop = 0; }, [selected, panel, pageId]);

  const loadAsset = useCallback((a) => {
    const s = sanitizeSite(a.current.source);
    setAsset(a); setName(a.name); reset(s); setSavedJson(JSON.stringify(s));
    setPageId((cur) => (s.pages.some((p) => p.id === cur) ? cur : s.pages[0].id));
  }, [reset]);
  useEffect(() => {
    api.get(`/websites/${websiteId}`).then((a) => { loadAsset(a); if (a.projectId) api.get('/brands', { projectId: a.projectId }).then(setBrands).catch(() => {}); }).catch(setError);
  }, [websiteId, loadAsset]);

  const page = site?.pages.find((p) => p.id === pageId) ?? site?.pages[0];
  const section = page?.sections.find((s) => s.id === selected) ?? null;
  const dirty = site && (JSON.stringify(site) !== savedJson || name !== asset?.name);
  const fonts = useMemo(() => ['Inter', ...(catalog?.typography.flatMap((g) => g.fonts.map((f) => f.google)) ?? [])], [catalog]);

  const setSite = (fn, key) => commit((s) => fn(clone(s)), key);
  const setPage = (fn, key) => setSite((s) => { const p = s.pages.find((x) => x.id === page.id); fn(p, s); return s; }, key);
  const setSection = (fn, key) => setPage((p) => { const sec = p.sections.find((x) => x.id === selected); if (sec) fn(sec); }, key);

  useEffect(() => {
    const onKey = (e) => {
      if (!site || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.querySelector('.modal-back')) return;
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

  const save = async (asVersion, note) => {
    if (!site || saving) return null;
    setSaving(true);
    try {
      const a = await api.put(`/websites/${asset.id}`, { site, name: name.trim() || asset.name, changes: note || (asVersion ? 'Saved version' : 'Saved') });
      setAsset(a); setSavedJson(JSON.stringify(site)); setVersionNote(null);
      toast(`Saved as version ${a.currentVersion}`, 'ok');
      return a;
    } catch (e) { toast(e.message, 'error'); return null; } finally { setSaving(false); }
  };
  const restore = async (n) => {
    try { await api.post(`/assets/${asset.id}/versions/${n}/restore`); loadAsset(await api.get(`/websites/${asset.id}`)); setSelected(null); toast(`Restored version ${n}`, 'ok'); } catch (e) { toast(e.message, 'error'); }
  };
  const runExport = async (fmt) => {
    setExporting(fmt);
    try {
      if (dirty && !(await save(false, 'Saved before export'))) return;
      const exp = await api.post(`/websites/${asset.id}/export`, { format: fmt });
      downloadUrl(exp.downloadUrl, exp.name);
      toast(`Exported ${exp.name}`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setExporting(null); }
  };
  const generate = async () => {
    try {
      if (dirty && !(await save(false, 'Saved before generating'))) return;
      const g = await api.post(`/websites/${asset.id}/generate`, { brief: gen.brief, pageId: gen.target === 'replace' ? page.id : undefined, ...gen.provider });
      setGenState(g);
      if (g.status === 'failed') return;
      const done = await pollGeneration(g.id, setGenState);
      if (done.status === 'completed') {
        const a = await api.get(`/websites/${asset.id}`);
        loadAsset(a);
        if (gen.target === 'new') setPageId(sanitizeSite(a.current.source).pages.at(-1).id);
        setSelected(null);
        toast('Page generated and saved as a new version', 'ok');
      }
    } catch (e) { toast(e.message, 'error'); }
  };

  const addSection = (type) => {
    const s = newSection(type);
    const idx = section ? page.sections.findIndex((x) => x.id === section.id) + 1 : page.sections.findIndex((x) => x.type === 'footer');
    setPage((p) => { p.sections.splice(idx < 0 ? p.sections.length : idx, 0, s); });
    setSelected(s.id); setAdding(false);
  };
  const addPage = () => {
    const n = site.pages.length + 1;
    const nav = page.sections.find((s) => s.type === 'nav');
    const foot = page.sections.find((s) => s.type === 'footer');
    const p = { id: uid('p'), name: `Page ${n}`, path: `page-${n}`, title: `Page ${n}`, description: '', sections: [nav && { ...clone(nav), id: uid() }, { ...newSection('text') }, foot && { ...clone(foot), id: uid() }].filter(Boolean) };
    setSite((s) => { s.pages.push(p); return s; });
    setPageId(p.id); setSelected(null); setPanel('page');
  };
  const changeBrand = (id) => {
    const b = brands.find((x) => x.id === id) ?? null;
    commit((s) => applyBrandToSite(s, b));
    if (b) toast(`Applied ${b.name} colours and fonts`, 'ok');
  };
  const onPickImage = (setter) => setPicker(() => setter);

  if (error) return <div className="page"><ErrorNote error={error} /><Link className="btn" to="/studio/website">Back to websites</Link></div>;
  if (!site || !catalog) return <div className="page"><Spinner /></div>;
  const def = section ? SECTION_TYPES[section.type] : null;

  return (
    <div className="page design-page" style={{ maxWidth: 'none' }}>
      <div className="design-bar card">
        <Link className="btn ghost sm" to="/studio/website" onClick={(e) => { if (dirty && !window.confirm('Leave without saving your changes?')) e.preventDefault(); }}><Icon name="chevron" size={14} className="flip" /> Websites</Link>
        <input className="input design-name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Website name" />
        <select className="input page-select" value={page.id} onChange={(e) => { setPageId(e.target.value); setSelected(null); }} aria-label="Page">
          {site.pages.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.path}.html)</option>)}
        </select>
        <button className="btn sm ghost" onClick={addPage}><Icon name="plus" size={14} /> Page</button>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost icon-only" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" size={16} /></button>
          <button className="btn sm ghost icon-only" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon name="redo" size={16} /></button>
        </div>
        <div className="seg" role="group" aria-label="Device">
          {Object.keys(DEVICE_WIDTHS).map((d) => <button key={d} className={`chip ${device === d ? 'on' : ''}`} onClick={() => setDevice(d)} aria-pressed={device === d}>{d[0].toUpperCase() + d.slice(1)}</button>)}
        </div>
        <div className="seg" role="group" aria-label="View">
          {['preview', 'code'].map((v) => <button key={v} className={`chip ${view === v ? 'on' : ''}`} onClick={() => setView(v)} aria-pressed={view === v}>{v === 'preview' ? 'Preview' : 'Code'}</button>)}
        </div>
        <div style={{ flex: 1 }} />
        {dirty && <span className="pill warn">Unsaved</span>}
        <a className="btn sm ghost" href={`/api/websites/${asset.id}/pages/${page.path}.html`} target="_blank" rel="noreferrer" title="Opens the last saved version">Open saved page</a>
        <button className="btn sm" onClick={() => setShowVersions(true)}><Icon name="history" size={14} /> Versions</button>
        <button className="btn sm" onClick={() => save(false)} disabled={saving || !dirty}>{saving ? <Spinner /> : null}Save</button>
        <button className="btn sm primary" onClick={() => setVersionNote('')} disabled={saving}>Save version</button>
      </div>

      <div className="design-grid site-grid">
        {/* Left: outline, generate */}
        <aside className="card stack design-side">
          <div className="row between"><div className="panel-title" style={{ margin: 0 }}>Sections on {page.name}</div><button className="btn sm" onClick={() => setAdding(true)}><Icon name="plus" size={13} /> Add</button></div>
          <div className="stack tight" role="list" aria-label="Sections">
            {page.sections.map((s, i) => (
              <div key={s.id} role="listitem" className={`layer-row ${selected === s.id ? 'on' : ''} ${s.hidden ? 'dim' : ''}`} onClick={() => setSelected(s.id)}>
                <span className="layer-name">{SECTION_TYPES[s.type].name}<span className="faint small"> · {s.variant}</span></span>
                <button className="btn ghost icon-only xs" aria-label="Move section up" onClick={(e) => { e.stopPropagation(); setPage((p) => { p.sections = move(p.sections, i, -1); }); }}><Icon name="up" size={13} /></button>
                <button className="btn ghost icon-only xs" aria-label="Move section down" onClick={(e) => { e.stopPropagation(); setPage((p) => { p.sections = move(p.sections, i, 1); }); }}><Icon name="down" size={13} /></button>
                <button className="btn ghost icon-only xs" aria-label={s.hidden ? 'Show section' : 'Hide section'} onClick={(e) => { e.stopPropagation(); setPage((p) => { p.sections[i].hidden = !p.sections[i].hidden; }); }}><Icon name={s.hidden ? 'eye-off' : 'eye'} size={13} /></button>
              </div>
            ))}
            {!page.sections.length && <p className="faint small">This page is empty. Add a section or generate the page.</p>}
          </div>

          <div className="panel-title" style={{ margin: '10px 0 0' }}>Generate with AI</div>
          <textarea className="input" style={{ minHeight: 96 }} value={gen.brief} onChange={(e) => setGen({ ...gen, brief: e.target.value })} placeholder="Who the page is for, what it should say, the tone, and any facts to include (prices, opening hours, services)." aria-label="Page brief" />
          <div className="row wrap" style={{ gap: 6 }}>
            <button className={`chip ${gen.target === 'new' ? 'on' : ''}`} onClick={() => setGen({ ...gen, target: 'new' })}>New page</button>
            <button className={`chip ${gen.target === 'replace' ? 'on' : ''}`} onClick={() => setGen({ ...gen, target: 'replace' })}>Rewrite {page.name}</button>
          </div>
          <ProviderSelect task="text" value={gen.provider} onChange={(v) => setGen({ ...gen, provider: v })} />
          <button className="btn primary" disabled={gen.brief.trim().length < 10 || ['pending', 'processing'].includes(genState?.status)} onClick={generate}><Icon name="sparkle" size={15} /> Generate page</button>
          <GenerationStatus g={genState} onRetry={generate} />
          <p className="faint small">The model writes the page in this component library, so the result stays editable here. It is saved as a new version.</p>
        </aside>

        {/* Centre: preview or code */}
        <div className="site-stage">
          {view === 'preview'
            ? <PagePreview site={site} page={page} device={device} selectedId={selected} onSelect={(id) => setSelected(id)} height="100%" />
            : (
              <div className="code-view">
                <div className="panel-title">{page.path}.html (generated, read-only)</div>
                <pre className="mono code-block" aria-label="Generated HTML">{renderPageHtml(site, page, { cssHref: 'styles.css', imageUrl: (id) => `assets/${id}` })}</pre>
                <div className="panel-title">styles.css (generated from the theme)</div>
                <pre className="mono code-block" style={{ maxHeight: 220 }}>{themeCss(site.theme)}</pre>
                <Field label="Custom CSS (added after the generated styles)">
                  <textarea className="input mono" spellCheck={false} style={{ minHeight: 180, fontSize: 12 }} value={site.customCss} onChange={(e) => { const v = e.target.value; setSite((s) => { s.customCss = v; return s; }, 'css'); }} placeholder=".hero h1 { letter-spacing: -0.03em; }" aria-label="Custom CSS" />
                </Field>
              </div>
            )}
        </div>

        {/* Right: properties */}
        <aside className="card stack design-side" ref={propsRef}>
          {section ? (
            <>
              <div className="row between"><div className="panel-title" style={{ margin: 0 }}>{def.name}</div>
                <div className="row" style={{ gap: 2 }}>
                  <button className="btn ghost icon-only xs" title="Duplicate" aria-label="Duplicate section" onClick={() => { const c = { ...clone(section), id: uid() }; setPage((p) => { p.sections.splice(p.sections.findIndex((x) => x.id === section.id) + 1, 0, c); }); setSelected(c.id); }}><Icon name="copy" size={14} /></button>
                  <button className="btn ghost icon-only xs" title="Delete" aria-label="Delete section" onClick={() => { setPage((p) => { p.sections = p.sections.filter((x) => x.id !== section.id); }); setSelected(null); }}><Icon name="trash" size={14} /></button>
                </div>
              </div>
              {def.variants.length > 1 && <div className="field">Layout<div className="row wrap" style={{ gap: 6 }}>{def.variants.map((v) => <button key={v} className={`chip ${section.variant === v ? 'on' : ''}`} onClick={() => setSection((s) => { s.variant = v; })}>{v}</button>)}</div></div>}
              {!['nav', 'footer', 'html'].includes(section.type) && (
                <>
                  <div className="field">Background<div className="row wrap" style={{ gap: 6 }}>{BACKGROUNDS.map((b) => <button key={b} className={`chip ${section.style.background === b ? 'on' : ''}`} onClick={() => setSection((s) => { s.style.background = b; })}>{b}</button>)}</div></div>
                  <div className="field">Spacing<div className="row wrap" style={{ gap: 6 }}>{PADDINGS.map((p) => <button key={p} className={`chip ${section.style.padding === p ? 'on' : ''}`} onClick={() => setSection((s) => { s.style.padding = p; })}>{{ sm: 'Compact', md: 'Normal', lg: 'Roomy' }[p]}</button>)}</div></div>
                  <Field label="Anchor" hint={`Link to it with #${section.anchor || section.type}`}><input className="input" value={section.anchor ?? ''} placeholder={section.type} onChange={(e) => { const v = slugify(e.target.value); setSection((s) => { s.anchor = v; }, `anchor-${section.id}`); }} /></Field>
                </>
              )}
              {Object.entries(def.fields).map(([k, spec]) => (
                <FieldEditor key={`${section.id}-${k}`} k={`${section.id}-${k}`} spec={spec} value={section.data[k]} pages={site.pages} projectId={asset.projectId} onPickImage={onPickImage}
                  onChange={(v) => setSection((s) => { s.data[k] = v; }, `${section.id}-${k}`)} />
              ))}
              <button className="btn sm ghost" onClick={() => setSelected(null)}>Done</button>
            </>
          ) : (
            <>
              <div className="tabs panel-tabs" style={{ marginBottom: 4 }}>
                {[['page', 'Page'], ['theme', 'Theme'], ['export', 'Export']].map(([id, l]) => <button key={id} className={`tab ${panel === id ? 'on' : ''}`} onClick={() => setPanel(id)}>{l}</button>)}
              </div>
              {panel === 'page' && (
                <>
                  <Field label="Page name"><input className="input" value={page.name} onChange={(e) => { const v = e.target.value; setPage((p) => { p.name = v; }, `pn-${page.id}`); }} /></Field>
                  {page.path !== 'index' && <Field label="File name" hint={`${page.path}.html`}><input className="input" value={page.path} onChange={(e) => { const v = slugify(e.target.value) || page.path; setPage((p) => { p.path = v; }, `pp-${page.id}`); }} /></Field>}
                  <Field label="Browser title"><input className="input" value={page.title} onChange={(e) => { const v = e.target.value; setPage((p) => { p.title = v; }, `pt-${page.id}`); }} /></Field>
                  <Field label="Description (for search engines)"><textarea className="input" value={page.description} onChange={(e) => { const v = e.target.value; setPage((p) => { p.description = v; }, `pd-${page.id}`); }} /></Field>
                  {site.pages.length > 1 && page.path !== 'index' && <button className="btn sm ghost" onClick={() => { if (!window.confirm(`Delete the page "${page.name}"?`)) return; setSite((s) => { s.pages = s.pages.filter((p) => p.id !== page.id); return s; }); setPageId(site.pages[0].id); }}><Icon name="trash" size={14} /> Delete page</button>}
                  <p className="faint small">Click a section in the preview or the outline to edit it.</p>
                </>
              )}
              {panel === 'theme' && (
                <>
                  <Field label="Brand identity" hint="Applies the brand's colours and fonts to the whole site.">
                    <select className="input" value={site.theme.brandId ?? ''} onChange={(e) => changeBrand(e.target.value)}>
                      <option value="">No brand</option>
                      {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  </Field>
                  <div className="field">Mode<div className="row" style={{ gap: 6 }}>{['light', 'dark'].map((m) => <button key={m} className={`chip ${site.theme.mode === m ? 'on' : ''}`} onClick={() => setSite((s) => { s.theme.mode = m; return s; })}>{m}</button>)}</div></div>
                  {['primary', 'secondary', 'accent', 'neutral'].map((r) => <ColourField key={r} label={r[0].toUpperCase() + r.slice(1)} value={site.theme.colors[r]} onChange={(v) => setSite((s) => { s.theme.colors[r] = v; return s; }, `col-${r}`)} />)}
                  {[['headingFont', 'Heading font'], ['bodyFont', 'Body font']].map(([k, l]) => (
                    <Field key={k} label={l}><select className="input" value={site.theme[k]} onChange={(e) => { const v = e.target.value; setSite((s) => { s.theme[k] = v; return s; }); }}>{fonts.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
                  ))}
                  <Field label={`Corner radius: ${site.theme.radius}px`}><input type="range" min={0} max={32} value={site.theme.radius} onChange={(e) => { const v = +e.target.value; setSite((s) => { s.theme.radius = v; return s; }, 'radius'); }} /></Field>
                  <Field label={`Content width: ${site.theme.width}px`}><input type="range" min={720} max={1600} step={20} value={site.theme.width} onChange={(e) => { const v = +e.target.value; setSite((s) => { s.theme.width = v; return s; }, 'width'); }} /></Field>
                </>
              )}
              {panel === 'export' && (
                <>
                  <p className="small muted">Exports use the saved version. Unsaved changes are saved first.</p>
                  {[['zip', 'Static site (HTML + CSS)', 'One HTML file per page, styles.css, images, site.json and a design spec. Upload to any static host.'], ['react', 'React project (Vite)', 'One component per page with the same markup and CSS. Run npm install, then npm run dev.'], ['json', 'Editable JSON', 'The site document, for re-import or other tools.']].map(([f, title, text]) => (
                    <div key={f} className="card stack tight" style={{ padding: 12 }}>
                      <strong className="small">{title}</strong><span className="faint small">{text}</span>
                      <button className="btn sm" disabled={!!exporting} onClick={() => runExport(f)}>{exporting === f ? <Spinner /> : <Icon name="download" size={14} />} Download</button>
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </aside>
      </div>

      {adding && (
        <Modal title="Add a section" onClose={() => setAdding(false)} wide>
          <div className="grid auto">
            {Object.entries(SECTION_TYPES).map(([type, d]) => (
              <button key={type} className="card hover stack tight section-pick" onClick={() => addSection(type)}>
                <strong>{d.name}</strong><span className="faint small">{d.variants.join(' · ')}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {picker && (
        <AssetPicker title="Choose an image" projectId={asset.projectId} types={['image', 'illustration', 'logo', 'icon', 'background', 'texture', 'character']} onClose={() => setPicker(null)}
          onPick={([a]) => { if (!a.previewUrl && !a.fileUrl) { toast('That asset has no image file.', 'error'); return; } picker(a.id); setPicker(null); }} />
      )}
      {versionNote !== null && (
        <Modal title="Save a version" onClose={() => setVersionNote(null)} footer={<><button className="btn ghost" onClick={() => setVersionNote(null)}>Cancel</button><button className="btn primary" disabled={saving} onClick={() => save(true, versionNote.trim() || 'Saved version')}>Save version</button></>}>
          <Field label="What changed?" hint="Shown in the version history."><input className="input" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} placeholder="New pricing section, darker theme" onKeyDown={(e) => e.key === 'Enter' && save(true, versionNote.trim() || 'Saved version')} /></Field>
        </Modal>
      )}
      {showVersions && (
        <Modal title="Version history" onClose={() => setShowVersions(false)}>
          <p className="muted small">Saving, generating and restoring each add a version. Nothing is overwritten.</p>
          {asset.versions.map((v) => (
            <div key={v.id} className="row" style={{ borderBottom: '1px solid var(--border)', padding: '8px 0' }}>
              <span style={{ flex: 1 }}><strong>v{v.versionNumber}</strong> <span className="faint small">{v.changes} · {v.source?.pages?.length ?? 0} page(s) · {fmtDate(v.createdAt)}</span></span>
              {v.versionNumber === asset.currentVersion ? <span className="pill">Current</span> : <button className="btn sm" onClick={() => { setShowVersions(false); restore(v.versionNumber); }}>Restore</button>}
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}

function WebsiteList() {
  const { projectId, project, toast } = useApp();
  const navigate = useNavigate();
  const [sites, setSites] = useState(null);
  const [brands, setBrands] = useState([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', template: 'landing', brandId: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get('/websites', { projectId }).then(setSites).catch((e) => toast(e.message, 'error'));
    api.get('/brands', { projectId }).then((b) => { setBrands(b); setForm((f) => ({ ...f, brandId: b[0]?.id ?? '' })); }).catch(() => {});
  }, [projectId, toast]);
  const templates = useMemo(() => siteTemplates(), []);
  const create = async () => {
    setBusy(true);
    try {
      const tpl = templates.find((t) => t.id === form.template);
      let site = sanitizeSite({ pages: clone(tpl.pages) });
      const brand = brands.find((b) => b.id === form.brandId);
      if (brand) site = applyBrandToSite(site, brand);
      for (const s of site.pages.flatMap((p) => p.sections)) if (['nav', 'footer'].includes(s.type)) {
        if (s.data.brand !== undefined) s.data.brand = form.name.trim();
        if (s.data.text?.startsWith('©')) s.data.text = `© ${form.name.trim()}`;
      }
      const w = await api.post('/websites', { projectId, name: form.name.trim(), site });
      navigate(`/studio/website/${w.id}`);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const remove = async (w) => {
    if (!window.confirm(`Delete "${w.name}"? Its exports stay in export history.`)) return;
    try { await api.del(`/assets/${w.id}`); setSites((x) => x.filter((y) => y.id !== w.id)); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="page" style={{ maxWidth: 1680 }}>
      <div className="page-head">
        <div><h1>Website Design</h1><p className="muted">Build pages from a component library, preview every screen size and export clean source for {project?.name}.</p></div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> New website</button>
      </div>
      {!sites ? <Spinner /> : sites.length ? (
        <div className="grid auto-lg">
          {sites.map((w) => {
            const site = sanitizeSite(w.current?.source);
            return (
              <div key={w.id} className="card flush design-card">
                <Link to={`/studio/website/${w.id}`} aria-label={`Open ${w.name}`} className="site-thumb"><PagePreview site={site} page={site.pages[0]} interactive={false} height={200} /></Link>
                <div style={{ padding: 10 }} className="stack tight">
                  <Link to={`/studio/website/${w.id}`}><strong>{w.name}</strong></Link>
                  <span className="faint small">{site.pages.length} page{site.pages.length > 1 ? 's' : ''} · v{w.currentVersion} · {fmtDate(w.updatedAt)}</span>
                  <div className="row" style={{ gap: 4 }}><button className="btn ghost xs" onClick={() => remove(w)} title="Delete"><Icon name="trash" size={14} /></button></div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty"><Icon name="website" size={28} /><h2>No websites yet</h2><p className="muted">Start from a template or a blank page, then edit sections or generate pages from a brief.</p><button className="btn primary" onClick={() => setCreating(true)}>New website</button></div>
      )}
      {creating && (
        <Modal title="New website" wide onClose={() => setCreating(false)} footer={<><button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button><button className="btn primary" disabled={!form.name.trim() || busy} onClick={create}>{busy ? <Spinner /> : null}Create website</button></>}>
          <div className="stack">
            <Field label="Site name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ferment Lab" /></Field>
            <div className="field">Start from
              <div className="grid cols-2">
                {templates.map((t) => (
                  <button type="button" key={t.id} className={`card hover stack tight section-pick ${form.template === t.id ? 'selected' : ''}`} onClick={() => setForm({ ...form, template: t.id })} aria-pressed={form.template === t.id}>
                    <strong>{t.name}</strong><span className="faint small">{t.description}</span><span className="faint small">{t.pages.length} page{t.pages.length > 1 ? 's' : ''}</span>
                  </button>
                ))}
              </div>
              <span className="faint small">Template copy is placeholder text for you to replace, or generate a page from a brief once the site is created.</span>
            </div>
            <Field label="Brand" hint={brands.length ? 'Colours and fonts come from the brand.' : 'No brands in this project yet. Add one in Graphic Design.'}>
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

export default function WebsiteStudio() {
  const { websiteId } = useParams();
  const { projectId, catalog } = useApp();
  if (!catalog) return <div className="page"><Spinner /></div>;
  if (websiteId) return <WebsiteEditor websiteId={websiteId} />;
  if (!projectId) return <NeedProject workspace="website" title="Website Design" />;
  return <WebsiteList key={projectId} />;
}
