import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, pollGeneration, fmtDate, downloadUrl } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { Spinner, Field, OptionInput, AssetPicker, UploadButton, Thumb, GenerationRow, Modal, ErrorNote } from '../components/ui.jsx';
import { StylePicker, PalettePicker, loadPalettes } from '../components/StylePicker.jsx';
import { ProviderSelect, GenerationStatus } from '../components/GenerateControls.jsx';
import AssetDetail, { ExportPanel } from '../components/AssetDetail.jsx';
import NeedProject from '../components/NeedProject.jsx';

const IDENTITY_FIELDS = ['name', 'kind', 'description', 'personality', 'history', 'appearance', 'clothing', 'equipment', 'presentation', 'style', 'palette', 'lockedFeatures'];
const pick = (c) => Object.fromEntries(IDENTITY_FIELDS.map((k) => [k, c[k]]));

function ChipToggles({ options, value = [], onChange }) {
  return <div className="row wrap">{options.map((o) => <button key={o} className={`chip ${value.includes(o) ? 'on' : ''}`} onClick={() => onChange(value.includes(o) ? value.filter((x) => x !== o) : [...value, o])}>{o}</button>)}</div>;
}

function ItemRows({ rows, onChange, kind, catalog }) {
  const C = catalog.character;
  const materials = catalog.materials;
  const update = (i, patch) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const remove = (i) => onChange(rows.filter((_, j) => j !== i));
  const groups = kind === 'clothing' ? C.GARMENT_SLOTS.map((g) => ({ key: g.slot, label: g.label, items: g.items })) : C.EQUIPMENT_CATEGORIES.map((g) => ({ key: g.category, label: g.label, items: g.items }));
  const keyOf = (r) => (kind === 'clothing' ? r.slot : r.category);
  return (
    <div className="stack">
      {rows.length === 0 && <p className="muted small">Nothing added yet. Add individual pieces below; each one is kept exactly when generating.</p>}
      {rows.map((r, i) => {
        const group = groups.find((g) => g.key === keyOf(r)) ?? groups[0];
        return (
          <div key={i} className="card stack tight" style={{ padding: 10 }}>
            <div className="row between"><span className="pill">{group.label}</span><button className="btn sm ghost icon-only" onClick={() => remove(i)} aria-label="Remove"><Icon name="close" size={14} /></button></div>
            <div className="garment">
              <OptionInput listId={`${kind}-${i}-item`} value={r.item} onChange={(v) => update(i, { item: v })} options={group.items} placeholder="Item" />
              <select className="input" value={r.material ?? ''} onChange={(e) => update(i, { material: e.target.value })} aria-label="Material"><option value="">Material</option>{materials.map((m) => <option key={m}>{m}</option>)}</select>
              <input type="color" value={r.colour ?? '#222222'} onChange={(e) => update(i, { colour: e.target.value })} aria-label="Colour" />
              <span />
            </div>
            <input className="input" value={r.details ?? ''} onChange={(e) => update(i, { details: e.target.value })} placeholder={kind === 'clothing' ? 'Details: fit, graphics, distressing…' : 'Details: shape, decoration…'} />
            {kind === 'equipment' && <input className="input" value={r.attachments ?? ''} onChange={(e) => update(i, { attachments: e.target.value })} placeholder="Attachments" />}
          </div>
        );
      })}
      <div className="row wrap">{groups.map((g) => <button key={g.key} className="chip" onClick={() => onChange([...rows, kind === 'clothing' ? { slot: g.key, item: g.items[0], material: '', colour: '#222222' } : { category: g.key, item: g.items[0], material: '', colour: '#888888' }])}><Icon name="plus" size={12} /> {g.label}</button>)}</div>
    </div>
  );
}

function NewCharacterModal({ projectId, onClose, onCreated, initialTemplate }) {
  const { catalog, toast } = useApp();
  const [templates, setTemplates] = useState([]);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('human');
  const [template, setTemplate] = useState(initialTemplate ?? '');
  const [error, setError] = useState(null);
  useEffect(() => { api.get('/templates', { workspace: 'character' }).then(setTemplates); }, []);
  const create = async () => {
    try {
      const t = templates.find((x) => x.id === template);
      const data = t ? structuredClone(t.data) : {};
      if (data.palette?.paletteId && !data.palette.colors) {
        const p = (await loadPalettes()).find((x) => x.id === data.palette.paletteId);
        if (p) data.palette = { paletteId: p.id, colors: { ...p.colors }, finish: p.finish };
      }
      const c = await api.post('/characters', { projectId, name, ...data, kind: t?.data.kind ?? kind });
      toast(`${c.name} created`, 'ok'); onCreated(c);
    } catch (e) { setError(e); }
  };
  return (
    <Modal title="New character" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name.trim()} onClick={create}>Create character</button></>}>
      <div className="stack">
        <ErrorNote error={error} />
        <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kai Ember" /></Field>
        <Field label="Type"><select className="input" value={kind} onChange={(e) => setKind(e.target.value)} disabled={!!template}>{catalog.character.CHARACTER_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></Field>
        <div className="field">Start from
          <div className="stack tight">
            <button className={`list-item ${!template ? 'on' : ''}`} onClick={() => setTemplate('')}><Icon name="plus" /> Blank character</button>
            {templates.map((t) => <button key={t.id} className={`list-item ${template === t.id ? 'on' : ''}`} onClick={() => setTemplate(t.id)}><Icon name="character" /><div><strong>{t.name}</strong><div className="faint small">{t.description}</div></div></button>)}
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function CharacterStudio() {
  const { projectId, project, catalog, toast, user, refreshProject } = useApp();
  const { characterId } = useParams();
  const [search, setSearch] = useSearchParams();
  const nav = useNavigate();
  const [list, setList] = useState(null);
  const [ch, setCh] = useState(null);
  const [draft, setDraft] = useState(null);
  const [tab, setTab] = useState('identity');
  const [selectedArt, setSelectedArt] = useState(null);
  const [gen, setGen] = useState(null);
  const [genOpts, setGenOpts] = useState({ aspect: 'portrait', count: 1, useReferences: true });
  const [transformStyle, setTransformStyle] = useState({});
  const [history, setHistory] = useState([]);
  const [versions, setVersions] = useState([]);
  const [diff, setDiff] = useState(null);
  const [picker, setPicker] = useState(false);
  const [creating, setCreating] = useState(!!search.get('template'));
  const [detail, setDetail] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const [writing, setWriting] = useState(null);
  const [sheetKey, setSheetKey] = useState(0);
  const [versionNote, setVersionNote] = useState(null);
  const advanced = user.preferences.mode === 'advanced';

  const dirty = useMemo(() => ch && draft && JSON.stringify(pick(ch)) !== JSON.stringify(pick(draft)), [ch, draft]);
  const setD = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const setAppearance = (patch) => setDraft((d) => ({ ...d, appearance: { ...d.appearance, ...patch } }));
  const setPresentation = (patch) => setDraft((d) => ({ ...d, presentation: { ...d.presentation, ...patch } }));

  const loadList = useCallback(() => projectId && api.get('/characters', { projectId }).then(setList), [projectId]);
  useEffect(() => { setList(null); loadList(); }, [loadList]);

  const loadCharacter = useCallback(async (id) => {
    const c = await api.get(`/characters/${id}`);
    setCh(c); setDraft(c);
    setSelectedArt((s) => (s && [...c.assets.artwork, ...c.assets.approved].some((a) => a.id === s) ? s : (c.assets.approved[0] ?? c.assets.artwork[0])?.id ?? null));
    api.get('/generations', { subjectId: id, limit: 20 }).then((r) => setHistory(r.items));
    api.get(`/characters/${id}/versions`).then(setVersions);
    setSheetKey((k) => k + 1);
    return c;
  }, []);

  useEffect(() => {
    if (characterId) loadCharacter(characterId).catch(() => { toast('Character not found', 'error'); nav('/studio/character'); });
    else { setCh(null); setDraft(null); }
  }, [characterId, loadCharacter, nav, toast]);
  useEffect(() => { if (!characterId && list?.length) nav(`/studio/character/${list[0].id}`, { replace: true }); }, [list, characterId, nav]);
  useEffect(() => { if (ch && projectId && ch.projectId !== projectId) nav('/studio/character', { replace: true }); }, [projectId, ch, nav]);

  const save = useCallback(async ({ version = false, changes } = {}) => {
    try {
      const c = await api.patch(`/characters/${draft.id}`, { ...pick(draft), saveVersion: version, changes: changes ?? 'Saved identity' });
      setCh(c); setDraft(c); setSheetKey((k) => k + 1); loadList();
      if (version) { setVersions(await api.get(`/characters/${c.id}/versions`)); toast(`Identity saved as version ${c.currentVersion}`, 'ok'); } else toast('Saved', 'ok');
      return c;
    } catch (e) { toast(e.message, 'error'); return null; }
  }, [draft, loadList, toast]);

  useEffect(() => {
    const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (dirty) save(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dirty, save]);

  const runGeneration = async (body) => {
    if (dirty && !(await save())) return;
    try {
      const g = await api.post(`/characters/${ch.id}/generate`, { ...genOpts, ...body });
      setGen(g);
      setHistory((h) => [g, ...h]);
      const final = await pollGeneration(g.id, setGen);
      setHistory((h) => h.map((x) => (x.id === final.id ? final : x)));
      if (final.status === 'completed') {
        const c = await loadCharacter(ch.id);
        setSelectedArt(final.outputAssetIds[0] ?? selectedArt);
        refreshProject();
        return c;
      }
    } catch (e) { toast(e.message, 'error'); }
  };

  const draftText = async (field) => {
    if (dirty && !(await save())) return;
    setWriting(field);
    try {
      const g = await api.post(`/characters/${ch.id}/write`, { field });
      setGen(g);
      const final = await pollGeneration(g.id, setGen);
      if (final.status === 'completed') { setD({ [field]: final.outputText }); toast(`Draft ${field} added. Review it, then save.`, 'ok'); }
    } catch (e) { toast(e.message, 'error'); }
    setWriting(null);
  };

  const link = async (assetId, role) => { try { await api.post(`/characters/${ch.id}/assets`, { assetId, role }); await loadCharacter(ch.id); toast(role === 'approved' ? 'Approved. Approved artwork is used as a reference to keep the character consistent.' : `Added as ${role}`, 'ok'); } catch (e) { toast(e.message, 'error'); } };
  const unlink = async (assetId, role) => { await api.del(`/characters/${ch.id}/assets/${assetId}/${role}`); await loadCharacter(ch.id); };

  if (!catalog) return <div className="page"><Spinner /></div>;
  if (!projectId) return <NeedProject workspace="character" title="Character Design" />;

  const art = ch ? [...ch.assets.approved, ...ch.assets.artwork.filter((a) => !ch.assets.approved.some((x) => x.id === a.id))] : [];
  const current = art.find((a) => a.id === selectedArt);
  const C = catalog.character;

  return (
    <div className="page" style={{ maxWidth: 1680 }}>
      <div className="page-head">
        <div><h1>Character Design</h1><p className="muted">Design a persistent identity, then generate it in any style without losing who they are.</p></div>
        {ch && (
          <div className="row wrap">
            {dirty && <span className="pill warn">Unsaved changes</span>}
            <button className="btn" onClick={() => save()} disabled={!dirty}>Save</button>
            <button className="btn primary" onClick={() => setVersionNote('')}><Icon name="history" /> Save version</button>
          </div>
        )}
      </div>

      <div className="workspace">
        {/* -------- left: characters -------- */}
        <aside className="card stack">
          <div className="row between"><div className="panel-title" style={{ margin: 0 }}>{project?.name ?? 'Project'}</div><button className="btn sm" onClick={() => setCreating(true)}><Icon name="plus" size={14} /> New</button></div>
          {!list ? <Spinner /> : list.length ? list.map((c) => (
            <button key={c.id} className={`list-item ${ch?.id === c.id ? 'on' : ''}`} onClick={() => nav(`/studio/character/${c.id}`)}>
              <Thumb asset={c.coverAssetId ? { previewUrl: `/api/assets/${c.coverAssetId}/file`, name: c.name } : null} />
              <div style={{ minWidth: 0 }}><strong>{c.name}</strong><div className="faint small">{C.CHARACTER_KINDS.find((k) => k.id === c.kind)?.name} · v{c.currentVersion}</div></div>
            </button>
          )) : <p className="muted small">No characters in this project yet.</p>}
          {ch && (
            <>
              <div className="divider" style={{ margin: '6px 0' }} />
              <div className="panel-title" style={{ margin: 0 }}>Generation history</div>
              {history.length ? history.slice(0, 8).map((g) => <GenerationRow key={g.id} g={g} />) : <p className="muted small">Nothing generated yet.</p>}
            </>
          )}
        </aside>

        {/* -------- centre: stage -------- */}
        <div className="stack">
          {!ch ? (
            <div className="stage"><div className="empty" style={{ border: 0 }}><Icon name="character" size={30} /><h2>Create your first character</h2><p className="muted">Start blank or from a template like Street runner or Cyber ronin.</p><button className="btn primary" onClick={() => setCreating(true)}>New character</button></div></div>
          ) : (
            <>
              <div className="stage">
                {current
                  ? <img src={`/api/assets/${current.id}/file?v=${current.currentVersion}`} alt={`${ch.name} artwork`} />
                  : <img key={sheetKey} src={`/api/characters/${ch.id}/sheet.svg?k=${sheetKey}`} alt={`${ch.name} dossier sheet`} style={{ maxHeight: '78vh' }} />}
                <div className="stage-bar">
                  <div className="row">{current ? <><span className="pill">{current.name}</span>{current.approved && <span className="pill ok">Approved</span>}{current.currentVersion > 1 && <span className="pill">v{current.currentVersion}</span>}</> : <span className="pill">Dossier sheet · built from the saved identity{dirty ? ' (save to refresh)' : ''}</span>}</div>
                  {current && (
                    <div className="row wrap">
                      {!current.approved && <button className="btn sm" onClick={() => link(current.id, 'approved')}><Icon name="check" size={14} /> Approve</button>}
                      <button className="btn sm" onClick={() => setDetail(current.id)}><Icon name="history" size={14} /> Versions</button>
                    </div>
                  )}
                </div>
              </div>
              <div className="filmstrip">
                <button className={`thumb ${!current ? 'on' : ''}`} onClick={() => setSelectedArt(null)} title="Dossier sheet" style={{ display: 'grid', placeItems: 'center' }}><Icon name="layers" /></button>
                {art.map((a) => <div key={a.id} className={`thumb ${selectedArt === a.id ? 'on' : ''}`} onClick={() => setSelectedArt(a.id)} role="button" tabIndex={0} title={a.name}>{a.previewUrl ? <img src={a.previewUrl} alt={a.name} loading="lazy" /> : <Icon name="image" />}</div>)}
              </div>

              <div className="card stack">
                <div className="row between wrap">
                  <h3>Generate artwork</h3>
                  <div className="row wrap">
                    <select className="input" style={{ width: 130 }} value={genOpts.aspect} onChange={(e) => setGenOpts((o) => ({ ...o, aspect: e.target.value }))} aria-label="Aspect ratio">{['portrait', 'square', 'landscape'].map((a) => <option key={a}>{a}</option>)}</select>
                    <select className="input" style={{ width: 110 }} value={genOpts.count} onChange={(e) => setGenOpts((o) => ({ ...o, count: +e.target.value }))} aria-label="Number of images">{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} image{n > 1 ? 's' : ''}</option>)}</select>
                    <button className="btn primary" onClick={() => runGeneration({})} disabled={['pending', 'processing'].includes(gen?.status)}><Icon name="sparkle" /> Generate</button>
                  </div>
                </div>
                <GenerationStatus g={gen} onRetry={() => runGeneration({})} />
                <details className="adv" open={advanced}>
                  <summary>Style transformation and advanced options</summary>
                  <div className="stack" style={{ paddingTop: 8 }}>
                    <p className="muted small">Regenerate this character in another art direction. Appearance, outfit, equipment, colours and consistency anchors stay locked. {current ? 'The result is saved as a new version of the selected artwork, so the original is kept.' : 'Select an artwork to save the result as a variation of it.'}</p>
                    <StylePicker value={transformStyle} onChange={setTransformStyle} />
                    <div className="row wrap">
                      <button className="btn" disabled={!transformStyle.styleId || ['pending', 'processing'].includes(gen?.status)} onClick={() => runGeneration({ style: transformStyle, targetAssetId: current?.id })}><Icon name="styles" /> {current ? 'Transform selected artwork' : 'Generate in this style'}</button>
                    </div>
                    <label className="row small"><input type="checkbox" checked={genOpts.useReferences} onChange={(e) => setGenOpts((o) => ({ ...o, useReferences: e.target.checked }))} /> Use reference and approved images for consistency ({ch.assets.reference.length + ch.assets.approved.length})</label>
                    <ProviderSelect task={genOpts.useReferences && ch.assets.reference.length + ch.assets.approved.length ? 'image-edit' : 'text-to-image'} value={genOpts} onChange={(v) => setGenOpts((o) => ({ ...o, providerId: v.providerId, modelId: v.modelId }))} />
                    <Field label="Extra direction (optional)"><input className="input" value={genOpts.extra ?? ''} onChange={(e) => setGenOpts((o) => ({ ...o, extra: e.target.value }))} placeholder="e.g. rain-soaked rooftop at dusk" /></Field>
                    <div><button className="btn sm ghost" onClick={async () => { if (dirty) await save(); setPrompt(await api.post(`/characters/${ch.id}/prompt`, { extra: genOpts.extra })); }}>Show the exact prompt that will be sent</button></div>
                    {prompt && <pre className="mono card" style={{ whiteSpace: 'pre-wrap', maxHeight: 260, overflow: 'auto' }}>{prompt.prompt}</pre>}
                  </div>
                </details>
              </div>
            </>
          )}
        </div>

        {/* -------- right: editor -------- */}
        {draft && (
          <aside className="card right">
            <div className="tabs" style={{ marginTop: -4 }}>
              {[['identity', 'Identity'], ['look', 'Appearance'], ['outfit', 'Outfit'], ['gear', 'Gear'], ['pose', 'Pose'], ['style', 'Style'], ['refs', 'References'], ['history', 'History']].map(([k, l]) => <button key={k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
            </div>

            {tab === 'identity' && (
              <div className="stack">
                <Field label="Name"><input className="input" value={draft.name} onChange={(e) => setD({ name: e.target.value })} /></Field>
                <Field label="Type"><select className="input" value={draft.kind} onChange={(e) => setD({ kind: e.target.value })}>{C.CHARACTER_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></Field>
                <Field label="Concept"><textarea className="input" value={draft.description} onChange={(e) => setD({ description: e.target.value })} placeholder="Who are they, in one or two sentences?" /></Field>
                {['personality', 'history'].map((f) => (
                  <Field key={f} label={<span className="row between" style={{ width: '100%' }}>{f === 'history' ? 'History' : 'Personality'}<button className="btn sm ghost" onClick={(e) => { e.preventDefault(); draftText(f); }} disabled={!!writing}>{writing === f ? <Spinner /> : <Icon name="sparkle" size={14} />} Draft with AI</button></span>}>
                    <textarea className="input" style={{ minHeight: 110 }} value={draft[f]} onChange={(e) => setD({ [f]: e.target.value })} />
                  </Field>
                ))}
                <div className="field">Consistency anchors
                  <span className="faint small">Features that must never change between generations.</span>
                  {draft.lockedFeatures.map((f, i) => <div key={i} className="row"><Icon name="lock" size={14} className="faint" /><input className="input" value={f} onChange={(e) => setD({ lockedFeatures: draft.lockedFeatures.map((x, j) => (j === i ? e.target.value : x)) })} /><button className="btn sm ghost icon-only" onClick={() => setD({ lockedFeatures: draft.lockedFeatures.filter((_, j) => j !== i) })} aria-label="Remove"><Icon name="close" size={14} /></button></div>)}
                  <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => setD({ lockedFeatures: [...draft.lockedFeatures, ''] })}><Icon name="plus" size={14} /> Add anchor</button>
                </div>
              </div>
            )}

            {tab === 'look' && (
              <div className="stack">
                <div className="grid cols-2">
                  {C.APPEARANCE_FIELDS.map((f) => <Field key={f.key} label={f.label}><OptionInput listId={`ap-${f.key}`} value={draft.appearance[f.key]} onChange={(v) => setAppearance({ [f.key]: v })} options={f.options} /></Field>)}
                </div>
                <div className="field">Scars, tattoos and markings<ChipToggles options={C.MARKINGS} value={draft.appearance.markings} onChange={(v) => setAppearance({ markings: v })} /></div>
                <div className="field">Masks, prosthetics and cybernetics<ChipToggles options={C.MODIFICATIONS} value={draft.appearance.modifications} onChange={(v) => setAppearance({ modifications: v })} /></div>
                <Field label="Other details"><textarea className="input" value={draft.appearance.notes ?? ''} onChange={(e) => setAppearance({ notes: e.target.value })} placeholder="Freckles across the nose, chipped front tooth…" /></Field>
              </div>
            )}

            {tab === 'outfit' && <ItemRows kind="clothing" rows={draft.clothing} onChange={(v) => setD({ clothing: v })} catalog={catalog} />}
            {tab === 'gear' && <ItemRows kind="equipment" rows={draft.equipment} onChange={(v) => setD({ equipment: v })} catalog={catalog} />}

            {tab === 'pose' && (
              <div className="stack">
                <div className="field">Presentation
                  <div className="stack tight">{C.PRESENTATIONS.map((p) => <button key={p.id} className={`list-item ${draft.presentation.layout === p.id ? 'on' : ''}`} onClick={() => setPresentation({ layout: p.id })}><div><strong>{p.name}</strong><div className="faint small">{p.framing}</div></div></button>)}</div>
                </div>
                <Field label="Pose"><OptionInput listId="poses" value={draft.presentation.pose} onChange={(v) => setPresentation({ pose: v })} options={C.POSES} /></Field>
                <Field label="Expression"><OptionInput listId="expr" value={draft.presentation.expression} onChange={(v) => setPresentation({ expression: v })} options={C.APPEARANCE_FIELDS.find((f) => f.key === 'expression').options} /></Field>
                <Field label="Camera angle"><OptionInput listId="cam" value={draft.presentation.camera} onChange={(v) => setPresentation({ camera: v })} options={C.CAMERA_ANGLES} /></Field>
              </div>
            )}

            {tab === 'style' && (
              <div className="stack">
                <div className="panel-title" style={{ margin: 0 }}>Default art direction</div>
                <StylePicker value={draft.style} onChange={(v) => setD({ style: v })} />
                <div className="divider" />
                <div className="panel-title" style={{ margin: 0 }}>Colour scheme</div>
                <PalettePicker value={draft.palette} onChange={(v) => setD({ palette: v })} />
              </div>
            )}

            {tab === 'refs' && (
              <div className="stack">
                <p className="muted small">Reference images guide generation and keep the character consistent. Any asset from any workspace can be used.</p>
                <div className="row wrap"><button className="btn sm" onClick={() => setPicker(true)}><Icon name="assets" size={14} /> From library</button><UploadButton className="btn sm" projectId={projectId} workspace="character" label="Upload" onUploaded={(a) => link(a.id, 'reference')} /></div>
                {['reference', 'approved'].map((role) => (
                  <div key={role} className="stack tight">
                    <div className="panel-title" style={{ margin: '8px 0 0' }}>{role === 'reference' ? 'Reference images' : 'Approved artwork'}</div>
                    {ch.assets[role].length ? <div className="grid cols-3">{ch.assets[role].map((a) => (
                      <div key={a.id} className="stack tight"><Thumb asset={a} rounded /><button className="btn sm ghost" onClick={() => unlink(a.id, role)}>Remove</button></div>
                    ))}</div> : <p className="faint small">None yet.</p>}
                  </div>
                ))}
              </div>
            )}

            {tab === 'history' && (
              <div className="stack">
                <div className="panel-title" style={{ margin: 0 }}>Identity versions</div>
                {versions.map((v, i) => (
                  <div key={v.id} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ flex: 1 }}><strong>v{v.versionNumber}</strong>{v.versionNumber === ch.currentVersion && <span className="pill ok" style={{ marginLeft: 6 }}>current</span>}<div className="faint small">{v.changes} · {fmtDate(v.createdAt)}</div></div>
                    {versions[i + 1] && <button className="btn sm ghost icon-only" title="What changed" onClick={async () => setDiff(await api.get(`/characters/${ch.id}/versions/compare`, { a: versions[i + 1].versionNumber, b: v.versionNumber }))}><Icon name="compare" size={14} /></button>}
                    {v.versionNumber !== ch.currentVersion && <button className="btn sm ghost icon-only" title="Restore" onClick={async () => { const c = await api.post(`/characters/${ch.id}/versions/${v.versionNumber}/restore`); setCh(c); setDraft(c); setVersions(await api.get(`/characters/${ch.id}/versions`)); setSheetKey((k) => k + 1); toast(`Restored v${v.versionNumber} as a new version`, 'ok'); }}><Icon name="restore" size={14} /></button>}
                  </div>
                ))}
                {diff && <div className="card small"><div className="row between"><strong>v{diff.from.versionNumber} → v{diff.to.versionNumber}</strong><button className="btn sm ghost" onClick={() => setDiff(null)}>Hide</button></div>{diff.changes.map((d) => <div key={d.path} style={{ padding: '4px 0' }}><span className="mono">{d.path}</span><div className="diff-from">{JSON.stringify(d.from)}</div><div className="diff-to">{JSON.stringify(d.to)}</div></div>)}</div>}
                <div className="divider" />
                <div className="panel-title" style={{ margin: 0 }}>Variations</div>
                <div className="row wrap">
                  <button className="btn sm" onClick={async () => { const c = await api.post(`/characters/${ch.id}/duplicate`, {}); toast('Variation created with the same references', 'ok'); loadList(); nav(`/studio/character/${c.id}`); }}><Icon name="copy" size={14} /> Duplicate identity</button>
                  <button className="btn sm" onClick={async () => { const { name, ...data } = pick(draft); await api.post('/templates', { workspace: 'character', name: `${name} template`, description: draft.description.slice(0, 200), data }); toast('Saved as a template', 'ok'); }}>Save as template</button>
                </div>
                <div className="divider" />
                <div className="panel-title" style={{ margin: 0 }}>Export character</div>
                <div className="row wrap">
                  {[['zip', 'Character pack (ZIP)'], ['json', 'Identity JSON'], ['svg', 'Dossier SVG']].map(([f, l]) => (
                    <button key={f} className="btn sm" onClick={async () => { try { const e = await api.post(`/characters/${ch.id}/export`, { format: f }); downloadUrl(e.downloadUrl, e.name); toast(`Exported ${e.name}`, 'ok'); } catch (err) { toast(err.message, 'error'); } }}><Icon name="download" size={14} /> {l}</button>
                  ))}
                </div>
                {current && <><div className="panel-title" style={{ margin: '8px 0 0' }}>Selected artwork</div><ExportPanel asset={current} /></>}
              </div>
            )}
          </aside>
        )}
      </div>

      {creating && <NewCharacterModal projectId={projectId} initialTemplate={search.get('template')} onClose={() => { setCreating(false); if (search.get('template')) setSearch({}); }} onCreated={(c) => { setCreating(false); setSearch({}); loadList(); nav(`/studio/character/${c.id}`); }} />}
      {picker && <AssetPicker projectId={projectId} multiple onClose={() => setPicker(false)} onPick={async (as) => { setPicker(false); for (const a of as) await api.post(`/characters/${ch.id}/assets`, { assetId: a.id, role: 'reference' }); loadCharacter(ch.id); toast(`${as.length} reference${as.length > 1 ? 's' : ''} added`, 'ok'); }} />}
      {versionNote !== null && (
        <Modal title="Save identity version" onClose={() => setVersionNote(null)} footer={<><button className="btn ghost" onClick={() => setVersionNote(null)}>Cancel</button><button className="btn primary" onClick={async () => { const note = versionNote.trim(); setVersionNote(null); await save({ version: true, changes: note || 'Saved identity version' }); }}>Save version</button></>}>
          <Field label="What changed? (optional)"><input className="input" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} placeholder="e.g. Winter outfit, new scar" onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.closest('.modal').querySelector('.btn.primary').click()} /></Field>
          <p className="faint small" style={{ marginTop: 8 }}>Versions are snapshots of the whole identity. You can compare and restore them from the History tab.</p>
        </Modal>
      )}
      {detail && <AssetDetail id={detail} onClose={() => { setDetail(null); loadCharacter(ch.id); }} />}
    </div>
  );
}
