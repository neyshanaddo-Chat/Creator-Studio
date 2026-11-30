import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, fmtDate, downloadUrl, pollGeneration } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { useHistory } from '../lib/useHistory.js';
import { Spinner, Field, AssetPicker, Modal, ErrorNote } from '../components/ui.jsx';
import { ProviderSelect, GenerationStatus } from '../components/GenerateControls.jsx';
import NeedProject from '../components/NeedProject.jsx';
import { play, audition, renderOffline, encodeWav, zipFiles } from '../lib/musicEngine.js';
import {
  KEYS, SCALES, TIME_SIGS, DRUM_LANES, DRUM_KITS, SYNTHS, MOODS, GENRES, sanitizeSong, composeSong, generatePattern, ROLE_OF,
  stepsPerBar, scalePitches, noteName, totalBars, songSeconds, timeline, uid,
} from '../../../shared/music.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const isTyping = (el) => el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const label = (s) => s.replace(/([A-Z])/g, ' $1').toLowerCase();
const COLORS = ['#ff6a13', '#3d8bff', '#22c55e', '#e11d48', '#a855f7', '#eab308', '#14b8a6', '#f97316'];

/** Step grid for drums or piano roll for synths. */
function PatternEditor({ song, track, pattern, onChange, newLen, scaleOnly }) {
  const spb = stepsPerBar(song);
  const steps = pattern.bars * spb;
  const bass = ROLE_OF(track) === 'bass';
  const rows = track.kind === 'drums'
    ? DRUM_LANES.map((l, i) => ({ p: i, label: l }))
    : (scaleOnly ? scalePitches(song, bass ? 28 : 52, bass ? 55 : 86) : Array.from({ length: bass ? 28 : 35 }, (_, i) => (bass ? 28 : 52) + i)).reverse().map((p) => ({ p, label: noteName(p), root: p % 12 === KEYS.indexOf(song.key) }));
  const covering = (p, s) => pattern.notes.find((n) => n.p === p && s >= n.s && s < n.s + n.l);
  const toggle = (p, s, e) => {
    const hit = covering(p, s);
    if (hit) onChange(pattern.notes.filter((n) => n !== hit));
    else {
      const l = track.kind === 'drums' ? 1 : Math.min(newLen, steps - s);
      onChange([...pattern.notes.filter((n) => !(n.p === p && n.s >= s && n.s < s + l)), { s, p, l, v: e.shiftKey ? 1 : 0.8 }]);
      audition(song, track, p);
    }
  };
  return (
    <div className="roll" role="grid" aria-label={`${track.name} ${pattern.name}`} style={{ '--steps': steps }}>
      {rows.map((r) => (
        <div key={r.p} className={`roll-row ${r.root ? 'root' : ''}`} role="row">
          <span className="roll-label">{r.label}</span>
          <div className="roll-cells">
            {Array.from({ length: steps }, (_, s) => {
              const n = covering(r.p, s);
              const head = n && n.s === s;
              return <button key={s} type="button" role="gridcell" aria-label={`${r.label} step ${s + 1}${n ? ' on' : ''}`} aria-pressed={!!n}
                className={`roll-cell ${s % spb === 0 ? 'bar' : s % 4 === 0 ? 'beat' : ''} ${n ? 'on' : ''} ${head ? 'head' : ''} ${n && n.v >= 0.95 ? 'accent' : ''}`}
                onClick={(e) => toggle(r.p, s, e)} />;
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function MusicEditor({ songId }) {
  const { toast } = useApp();
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const [trackId, setTrackId] = useState(null);
  const [sectionId, setSectionId] = useState(null);
  const [panel, setPanel] = useState('song');
  const [playing, setPlaying] = useState(null);
  const [pos, setPos] = useState(0);
  const [loop, setLoop] = useState(false);
  const [newLen, setNewLen] = useState(2);
  const [scaleOnly, setScaleOnly] = useState(true);
  const [picker, setPicker] = useState(null);
  const [versionNote, setVersionNote] = useState(null);
  const [showVersions, setShowVersions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(null);
  const [name, setName] = useState('');
  const [savedJson, setSavedJson] = useState('');
  const [gen, setGen] = useState({ kind: 'music', brief: '', durationSec: 30, instrumental: true, provider: {} });
  const [genState, setGenState] = useState(null);
  const { doc: song, commit, undo, redo, reset, canUndo, canRedo } = useHistory(null);
  const player = useRef(null);

  const loadAsset = useCallback((a) => {
    const s = sanitizeSong(a.current.source);
    setAsset(a); setName(a.name); reset(s); setSavedJson(JSON.stringify(s));
    setTrackId((cur) => (s.tracks.some((t) => t.id === cur) ? cur : s.tracks.find((t) => t.kind !== 'audio')?.id ?? s.tracks[0]?.id ?? null));
    setSectionId((cur) => (s.sections.some((x) => x.id === cur) ? cur : s.sections[0].id));
  }, [reset]);
  useEffect(() => { api.get(`/music/${songId}`).then(loadAsset).catch(setError); }, [songId, loadAsset]);
  useEffect(() => () => player.current?.stop(), []);

  const track = song?.tracks.find((t) => t.id === trackId) ?? null;
  const section = song?.sections.find((s) => s.id === sectionId) ?? song?.sections[0];
  const pattern = track && track.kind !== 'audio' ? (track.patterns.find((p) => p.id === section?.play[track.id]) ?? track.patterns[0]) : null;
  const dirty = song && (JSON.stringify(song) !== savedJson || name !== asset?.name);
  const tl = useMemo(() => (song ? timeline(song) : []), [song]);

  const setSong = (fn, key) => commit((s) => sanitizeSong(fn(clone(s)) ?? s), key);
  const setTrack = (fn, key) => setSong((s) => { fn(s.tracks.find((t) => t.id === track.id), s); return s; }, key);
  const setPattern = (fn, key) => setTrack((t) => { fn(t.patterns.find((p) => p.id === pattern.id)); }, key);

  // Transport.
  const stop = useCallback(() => { player.current?.stop(); player.current = null; setPlaying(null); }, []);
  const start = async (fromBar = 0, toBar) => {
    stop();
    try {
      const ctrl = await play(song, { fromBar, toBar, onEnd: () => { if (loop && toBar) start(fromBar, toBar); else stop(); } });
      player.current = ctrl;
      setPlaying({ fromBar, toBar });
    } catch (e) { toast(`Playback failed: ${e.message}`, 'error'); }
  };
  useEffect(() => {
    if (!playing) return undefined;
    let raf;
    const tick = () => { if (player.current) setPos(player.current.position()); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  // Edits while playing restart playback from the current bar so changes are heard.
  const songKey = song ? JSON.stringify(song) : '';
  const lastKey = useRef(songKey);
  useEffect(() => {
    if (lastKey.current !== songKey && playing && player.current) { const at = Math.floor(player.current.position()); start(playing.toBar ? playing.fromBar : at, playing.toBar); }
    lastKey.current = songKey;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songKey]);
  const sectionRange = () => { const x = tl.find((t) => t.section.id === section.id); return [x.startBar, x.startBar + section.bars]; };

  useEffect(() => {
    const onKey = (e) => {
      if (!song || isTyping(document.activeElement) || document.querySelector('.modal-back')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(false); }
      else if (e.code === 'Space') { e.preventDefault(); playing ? stop() : start(0); }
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
    if (!song || saving) return null;
    setSaving(true);
    try {
      const a = await api.put(`/music/${asset.id}`, { song, name: name.trim() || asset.name, changes: note || (asVersion ? 'Saved version' : 'Saved') });
      setAsset(a); setSavedJson(JSON.stringify(song)); setVersionNote(null);
      toast(`Saved as version ${a.currentVersion}`, 'ok');
      return a;
    } catch (e) { toast(e.message, 'error'); return null; } finally { setSaving(false); }
  };
  const restore = async (n) => {
    try { stop(); await api.post(`/assets/${asset.id}/versions/${n}/restore`); loadAsset(await api.get(`/music/${asset.id}`)); toast(`Restored version ${n}`, 'ok'); } catch (e) { toast(e.message, 'error'); }
  };
  const ensureSaved = async (why) => !dirty || !!(await save(false, why));

  const exportServer = async (format, tid) => {
    setBusy(format + (tid ?? ''));
    try {
      if (!(await ensureSaved('Saved before export'))) return;
      const exp = await api.post(`/music/${asset.id}/export`, { format, trackId: tid });
      downloadUrl(exp.downloadUrl, exp.name); toast(`Exported ${exp.name}`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const exportRender = async (format) => {
    setBusy(format);
    try {
      if (!(await ensureSaved('Saved before rendering'))) return;
      let blob;
      if (format === 'wav') blob = encodeWav(await renderOffline(song));
      else {
        const files = [];
        for (const t of song.tracks.filter((x) => !x.mute)) files.push({ name: `${String(files.length + 1).padStart(2, '0')}-${t.name.replace(/[^\w\- ]+/g, '').trim() || 'track'}.wav`, blob: encodeWav(await renderOffline(song, { only: t.id })) });
        blob = await zipFiles(files);
      }
      const exp = await api.upload(`/music/${asset.id}/render-upload?format=${format}`, blob);
      downloadUrl(exp.downloadUrl, exp.name);
      toast(format === 'wav' ? `Rendered ${exp.name}. The mix is saved in the asset library.` : `Rendered ${exp.name}`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const generate = async () => {
    try {
      if (!(await ensureSaved('Saved before generating'))) return;
      const g = await api.post(`/music/${asset.id}/generate`, { kind: gen.kind, brief: gen.brief, durationSec: gen.kind === 'voice' ? undefined : gen.durationSec, instrumental: gen.instrumental, ...gen.provider });
      setGenState(g);
      if (g.status === 'failed') return;
      const done = await pollGeneration(g.id, setGenState);
      if (done.status === 'completed') { loadAsset(await api.get(`/music/${asset.id}`)); toast('Audio generated and added as a new audio track', 'ok'); }
    } catch (e) { toast(e.message, 'error'); }
  };

  const addTrack = (kind, instrument, assetPick) => {
    const id = uid('trk');
    setSong((s) => {
      const t = { id, kind, instrument, name: kind === 'drums' ? 'Drums' : kind === 'audio' ? (assetPick?.name ?? 'Audio') : SYNTHS[instrument], patterns: kind === 'audio' ? [] : [{ id: uid('pat'), name: 'Pattern 1', bars: kind === 'drums' ? 1 : 4, notes: [] }], clip: kind === 'audio' ? { assetId: assetPick?.id ?? null, offsetBars: 0, gain: 1 } : null };
      s.tracks.push(t);
      for (const sec of s.sections) { sec.play[id] = t.patterns[0]?.id ?? null; sec.levels[id] = 1; }
      return s;
    });
    setTrackId(id);
  };
  const regenerate = (role) => {
    const p = generatePattern(song, role, Math.floor(Math.random() * 1e6));
    setTrack((t, s) => { p.name = `${p.name} ${t.patterns.length + 1}`; t.patterns.push(p); s.sections.find((x) => x.id === section.id).play[t.id] = p.id; });
    toast(`New ${role} pattern in ${section.name}. The previous pattern is kept.`, 'ok');
  };

  if (error) return <div className="page"><ErrorNote error={error} /><Link className="btn" to="/studio/music">Back to songs</Link></div>;
  if (!song) return <div className="page"><Spinner /></div>;
  const bars = totalBars(song);
  const pxBar = 26;
  const curSec = (pos / bars) * songSeconds(song);

  return (
    <div className="page design-page" style={{ maxWidth: 'none' }}>
      <div className="design-bar card">
        <Link className="btn ghost sm" to="/studio/music" onClick={(e) => { if (dirty && !window.confirm('Leave without saving your changes?')) e.preventDefault(); else stop(); }}><Icon name="chevron" size={14} className="flip" /> Songs</Link>
        <input className="input design-name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Song name" />
        <button className={`btn sm ${playing ? '' : 'primary'}`} onClick={() => (playing ? stop() : start(0))} aria-label={playing ? 'Stop' : 'Play'}>{playing ? '■ Stop' : '▶ Play'}</button>
        <button className="btn sm" onClick={() => { const [a, b] = sectionRange(); start(a, b); }}>▶ {section.name}</button>
        <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop</label>
        <span className="mono small" data-testid="position">{playing ? `${Math.floor(pos) + 1}.${Math.floor((pos % 1) * 4) + 1}` : '1.1'} · {fmtTime(playing ? curSec : 0)} / {fmtTime(songSeconds(song))}</span>
        <label className="row small" style={{ gap: 4 }}>BPM <input className="input" type="number" min={40} max={220} style={{ width: 70 }} value={song.bpm} onChange={(e) => { const v = +e.target.value; if (v >= 40 && v <= 220) setSong((s) => { s.bpm = v; return s; }, 'bpm'); }} aria-label="Tempo" /></label>
        <select className="input" style={{ width: 'auto' }} value={song.key} onChange={(e) => { const v = e.target.value; setSong((s) => { s.key = v; return s; }); }} aria-label="Key">{KEYS.map((k) => <option key={k}>{k}</option>)}</select>
        <select className="input" style={{ width: 'auto' }} value={song.scale} onChange={(e) => { const v = e.target.value; setSong((s) => { s.scale = v; return s; }); }} aria-label="Scale">{Object.keys(SCALES).map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
        <select className="input" style={{ width: 'auto' }} value={song.timeSig} onChange={(e) => { const v = e.target.value; setSong((s) => { s.timeSig = v; return s; }); }} aria-label="Time signature">{Object.keys(TIME_SIGS).map((k) => <option key={k}>{k}</option>)}</select>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost icon-only" onClick={undo} disabled={!canUndo} aria-label="Undo"><Icon name="undo" size={16} /></button>
          <button className="btn sm ghost icon-only" onClick={redo} disabled={!canRedo} aria-label="Redo"><Icon name="redo" size={16} /></button>
        </div>
        <div style={{ flex: 1 }} />
        {dirty && <span className="pill warn">Unsaved</span>}
        <button className="btn sm" onClick={() => setShowVersions(true)}><Icon name="history" size={14} /> Versions</button>
        <button className="btn sm" onClick={() => save(false)} disabled={saving || !dirty}>{saving ? <Spinner /> : null}Save</button>
        <button className="btn sm primary" onClick={() => setVersionNote('')} disabled={saving}>Save version</button>
      </div>

      <div className="music-grid">
        <div className="music-col">
        <div className="card music-arrange" data-testid="arrangement">
          <div className="row between" style={{ marginBottom: 8 }}>
            <div className="panel-title" style={{ margin: 0 }}>Arrangement · {bars} bars</div>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm" onClick={() => { const id = uid('sec'); setSong((s) => { const i = s.sections.findIndex((x) => x.id === section.id); s.sections.splice(i + 1, 0, { ...clone(section), id, name: `${section.name} copy` }); return s; }); setSectionId(id); }}><Icon name="copy" size={13} /> Duplicate section</button>
              <button className="btn sm" onClick={() => { const id = uid('sec'); setSong((s) => { s.sections.push({ id, name: `Section ${s.sections.length + 1}`, bars: 4, play: Object.fromEntries(s.tracks.map((t) => [t.id, null])), levels: Object.fromEntries(s.tracks.map((t) => [t.id, 1])) }); return s; }); setSectionId(id); }}><Icon name="plus" size={13} /> Section</button>
            </div>
          </div>
          <div className="arr-scroll">
            <div className="arr-table" style={{ width: 170 + bars * pxBar }}>
              <div className="arr-row arr-head">
                <span className="arr-name" />
                {tl.map(({ section: s }) => <button key={s.id} className={`arr-sec ${s.id === section.id ? 'on' : ''}`} style={{ width: s.bars * pxBar }} onClick={() => { setSectionId(s.id); setPanel('section'); }} title={`${s.name}, ${s.bars} bars`}>{s.name}</button>)}
              </div>
              {song.tracks.map((t, ti) => (
                <div key={t.id} className={`arr-row ${t.id === trackId ? 'on' : ''}`}>
                  <button className="arr-name" onClick={() => setTrackId(t.id)} style={{ borderLeftColor: COLORS[ti % COLORS.length] }}>
                    <span className="layer-name">{t.name}</span>
                    {t.mute && <span className="pill small">M</span>}{t.solo && <span className="pill accent small">S</span>}
                  </button>
                  {t.kind === 'audio' ? (
                    <div className="arr-audio" style={{ width: bars * pxBar }}>
                      {t.clip?.assetId && <span className="arr-clip" style={{ marginLeft: t.clip.offsetBars * pxBar, background: COLORS[ti % COLORS.length] }}>{t.name}</span>}
                    </div>
                  ) : tl.map(({ section: s }) => {
                    const pid = s.play[t.id];
                    const pi = t.patterns.findIndex((p) => p.id === pid);
                    return (
                      <select key={s.id} className={`arr-cell ${pid ? 'filled' : ''}`} style={{ width: s.bars * pxBar, '--c': COLORS[ti % COLORS.length] }} value={pid ?? ''} aria-label={`${t.name} in ${s.name}`}
                        onChange={(e) => { const v = e.target.value || null; setSong((x) => { x.sections.find((y) => y.id === s.id).play[t.id] = v; return x; }); setTrackId(t.id); setSectionId(s.id); }}>
                        <option value="">—</option>
                        {t.patterns.map((p, i) => <option key={p.id} value={p.id}>{pi === i ? '' : ''}{p.name}</option>)}
                      </select>
                    );
                  })}
                </div>
              ))}
              {playing && <div className="arr-playhead" style={{ left: 170 + pos * pxBar }} />}
            </div>
          </div>
          <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
            <button className="btn sm ghost" onClick={() => addTrack('drums', '808')}><Icon name="plus" size={13} /> Drum track</button>
            <select className="input" style={{ width: 'auto' }} value="" onChange={(e) => e.target.value && addTrack('synth', e.target.value)} aria-label="Add instrument track"><option value="">+ Instrument track…</option>{Object.entries(SYNTHS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <button className="btn sm ghost" onClick={() => setPicker('new')}><Icon name="plus" size={13} /> Audio from library</button>
          </div>
        </div>


        <div className="card music-editor">
          {pattern ? (
            <>
              <div className="row wrap between" style={{ gap: 8, marginBottom: 8 }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  <strong className="small">{track.name}</strong>
                  <select className="input" style={{ width: 'auto' }} value={pattern.id} aria-label="Pattern" onChange={(e) => { const v = e.target.value; setSong((s) => { s.sections.find((x) => x.id === section.id).play[track.id] = v; return s; }); }}>{track.patterns.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                  <input className="input" style={{ width: 130 }} value={pattern.name} onChange={(e) => { const v = e.target.value; setPattern((p) => { p.name = v; }, `pn-${pattern.id}`); }} aria-label="Pattern name" />
                  <select className="input" style={{ width: 'auto' }} value={pattern.bars} aria-label="Pattern length" onChange={(e) => { const v = +e.target.value; setPattern((p) => { p.bars = v; }); }}>{[1, 2, 4, 8].map((b) => <option key={b} value={b}>{b} bar{b > 1 ? 's' : ''}</option>)}</select>
                  <span className="faint small">{section.play[track.id] === pattern.id ? `in ${section.name}` : `silent in ${section.name}; editing ${pattern.name}`}</span>
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  {track.kind === 'synth' && <select className="input" style={{ width: 'auto' }} value={newLen} onChange={(e) => setNewLen(+e.target.value)} aria-label="Note length">{[1, 2, 4, 8, 16].map((l) => <option key={l} value={l}>{l === 1 ? '1/16' : l === 2 ? '1/8' : l === 4 ? '1/4' : l === 8 ? '1/2' : '1 bar'} notes</option>)}</select>}
                  {track.kind === 'synth' && <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={scaleOnly} onChange={(e) => setScaleOnly(e.target.checked)} /> Scale notes</label>}
                  <button className="btn sm" onClick={() => { const p = { ...clone(pattern), id: uid('pat'), name: `${pattern.name} copy` }; setTrack((t, s) => { t.patterns.push(p); s.sections.find((x) => x.id === section.id).play[t.id] = p.id; }); }}><Icon name="copy" size={13} /> Copy</button>
                  <button className="btn sm" onClick={() => regenerate(ROLE_OF(track))} title="Music-theory pattern generator, not AI"><Icon name="sparkle" size={13} /> New {ROLE_OF(track)} pattern</button>
                  <button className="btn sm ghost" onClick={() => setPattern((p) => { p.notes = []; })}>Clear</button>
                </div>
              </div>
              <PatternEditor song={song} track={track} pattern={pattern} newLen={newLen} scaleOnly={scaleOnly} onChange={(notes) => setPattern((p) => { p.notes = notes; }, `notes-${pattern.id}`)} />
              <p className="faint small" style={{ margin: '6px 0 0' }}>Click to add or remove notes. Shift-click adds an accent. Patterns loop to fill the section.</p>
            </>
          ) : <p className="faint small">{track?.kind === 'audio' ? 'Audio tracks play their file from the chosen bar. Use the track panel to move or replace it.' : 'Add a track to start.'}</p>}
        </div>

        </div>
        <div className="music-col">
        <aside className="card stack music-track">
          {track ? (
            <>
              <div className="row between"><div className="panel-title" style={{ margin: 0 }}>Track</div>
                <button className="btn ghost icon-only xs" aria-label="Delete track" onClick={() => { if (!window.confirm(`Delete the track "${track.name}"?`)) return; setSong((s) => { s.tracks = s.tracks.filter((t) => t.id !== track.id); return s; }); setTrackId(null); }}><Icon name="trash" size={14} /></button>
              </div>
              <Field label="Name"><input className="input" value={track.name} onChange={(e) => { const v = e.target.value; setTrack((t) => { t.name = v; }, `tn-${track.id}`); }} aria-label="Track name" /></Field>
              {track.kind !== 'audio' && <Field label="Instrument"><select className="input" value={track.instrument} onChange={(e) => { const v = e.target.value; setTrack((t) => { t.instrument = v; }); }}>{Object.entries(track.kind === 'drums' ? DRUM_KITS : SYNTHS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
              <div className="row" style={{ gap: 6 }}>
                <button className={`chip ${track.mute ? 'on' : ''}`} onClick={() => setTrack((t) => { t.mute = !t.mute; })} aria-pressed={track.mute}>Mute</button>
                <button className={`chip ${track.solo ? 'on' : ''}`} onClick={() => setTrack((t) => { t.solo = !t.solo; })} aria-pressed={track.solo}>Solo</button>
              </div>
              {[['volume', 'Volume', 0, 1.5, 0.01], ['pan', 'Pan', -1, 1, 0.05], ['reverb', 'Reverb', 0, 1, 0.01], ['delay', 'Delay', 0, 1, 0.01], ['cutoff', 'Filter cutoff (Hz)', 200, 20000, 50]].map(([k, l, mn, mx, st]) => (
                <Field key={k} label={`${l}: ${k === 'cutoff' ? track[k] : Math.round(track[k] * 100) / 100}`}><input type="range" min={mn} max={mx} step={st} value={track[k]} aria-label={l} onChange={(e) => { const v = +e.target.value; setTrack((t) => { t[k] = v; }, `${k}-${track.id}`); }} /></Field>
              ))}
              {track.kind === 'audio' && (
                <>
                  <Field label="Starts at bar"><input className="input" type="number" min={1} value={(track.clip?.offsetBars ?? 0) + 1} onChange={(e) => { const v = Math.max(0, +e.target.value - 1); setTrack((t) => { t.clip.offsetBars = v; }); }} /></Field>
                  <Field label={`Clip gain: ${track.clip?.gain}`}><input type="range" min={0} max={2} step={0.05} value={track.clip?.gain ?? 1} onChange={(e) => { const v = +e.target.value; setTrack((t) => { t.clip.gain = v; }, `cg-${track.id}`); }} /></Field>
                  <button className="btn sm" onClick={() => setPicker('replace')}>{track.clip?.assetId ? 'Replace audio' : 'Choose audio'}</button>
                  {track.clip?.assetId && <audio controls src={`/api/assets/${track.clip.assetId}/file`} style={{ width: '100%' }} />}
                </>
              )}
            </>
          ) : <p className="faint small">Choose a track in the arrangement.</p>}
        </aside>
        <aside className="card stack music-side">
          <div className="tabs panel-tabs app-tabs" style={{ marginBottom: 4 }}>
            {[['song', 'Song'], ['section', 'Section'], ['generate', 'Generate'], ['export', 'Export']].map(([id, l]) => <button key={id} className={`tab ${panel === id ? 'on' : ''}`} onClick={() => setPanel(id)}>{l}</button>)}
          </div>
          {panel === 'song' && (
            <>
              <Field label="Genre"><select className="input" value={song.genre} onChange={(e) => { const v = e.target.value; setSong((s) => { s.genre = v; return s; }); }}>{Object.entries(GENRES).map(([k, g]) => <option key={k} value={k}>{g.name}</option>)}</select></Field>
              <Field label="Mood"><select className="input" value={song.mood} onChange={(e) => { const v = e.target.value; setSong((s) => { s.mood = v; return s; }); }}>{MOODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
              <Field label={`Energy: ${song.energy} of 5`}><input type="range" min={1} max={5} value={song.energy} onChange={(e) => { const v = +e.target.value; setSong((s) => { s.energy = v; return s; }, 'energy'); }} /></Field>
              <Field label={`Swing: ${song.swing}%`}><input type="range" min={0} max={60} value={song.swing} onChange={(e) => { const v = +e.target.value; setSong((s) => { s.swing = v; return s; }, 'swing'); }} /></Field>
              <Field label="Brief"><textarea className="input" value={song.brief} onChange={(e) => { const v = e.target.value; setSong((s) => { s.brief = v; return s; }, 'brief'); }} placeholder="What the music is for: a character theme, a game level, an advert…" /></Field>
              <button className="btn sm" onClick={() => { if (!window.confirm('Replace all tracks and sections with a new arrangement for this genre and mood? The current one stays in version history once saved.')) return; commit(composeSong({ genre: song.genre, mood: song.mood, energy: song.energy, key: song.key, scale: song.scale, timeSig: song.timeSig, seed: Math.floor(Math.random() * 1e6), brief: song.brief })); setTrackId(null); setSectionId(null); }}><Icon name="sparkle" size={13} /> Compose a new arrangement</button>
              <div className="panel-title" style={{ margin: '8px 0 0' }}>Master</div>
              <Field label={`Master volume: ${song.master.volume}`}><input type="range" min={0} max={1.5} step={0.01} value={song.master.volume} onChange={(e) => { const v = +e.target.value; setSong((s) => { s.master.volume = v; return s; }, 'mv'); }} /></Field>
              <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={song.master.compress} onChange={(e) => { const v = e.target.checked; setSong((s) => { s.master.compress = v; return s; }); }} /> Bus compressor (glue)</label>
              <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={song.master.limit} onChange={(e) => { const v = e.target.checked; setSong((s) => { s.master.limit = v; return s; }); }} /> Limiter (mastering)</label>
              <p className="faint small">Patterns come from a music-theory generator (scales, progressions and genre rhythms), not AI. Every note stays editable.</p>
            </>
          )}
          {panel === 'section' && (
            <>
              <Field label="Section name"><input className="input" value={section.name} onChange={(e) => { const v = e.target.value; setSong((s) => { s.sections.find((x) => x.id === section.id).name = v; return s; }, `sn-${section.id}`); }} aria-label="Section name" /></Field>
              <Field label="Length in bars"><input className="input" type="number" min={1} max={64} value={section.bars} onChange={(e) => { const v = +e.target.value; if (v >= 1 && v <= 64) setSong((s) => { s.sections.find((x) => x.id === section.id).bars = v; return s; }); }} aria-label="Section bars" /></Field>
              <div className="panel-title" style={{ margin: '6px 0 0' }}>Volume automation</div>
              {song.tracks.map((t) => (
                <Field key={t.id} label={`${t.name}: ${Math.round((section.levels[t.id] ?? 1) * 100)}%`}><input type="range" min={0} max={1.5} step={0.05} value={section.levels[t.id] ?? 1} aria-label={`${t.name} level in ${section.name}`} onChange={(e) => { const v = +e.target.value; setSong((s) => { s.sections.find((x) => x.id === section.id).levels[t.id] = v; return s; }, `lv-${section.id}-${t.id}`); }} /></Field>
              ))}
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn sm ghost" onClick={() => setSong((s) => { const i = s.sections.findIndex((x) => x.id === section.id); if (i > 0) [s.sections[i - 1], s.sections[i]] = [s.sections[i], s.sections[i - 1]]; return s; })}><Icon name="up" size={13} /> Earlier</button>
                <button className="btn sm ghost" onClick={() => setSong((s) => { const i = s.sections.findIndex((x) => x.id === section.id); if (i < s.sections.length - 1) [s.sections[i + 1], s.sections[i]] = [s.sections[i], s.sections[i + 1]]; return s; })}><Icon name="down" size={13} /> Later</button>
                {song.sections.length > 1 && <button className="btn sm ghost" onClick={() => { setSong((s) => { s.sections = s.sections.filter((x) => x.id !== section.id); return s; }); setSectionId(null); }}><Icon name="trash" size={13} /> Delete</button>}
              </div>
            </>
          )}
          {panel === 'generate' && (
            <>
              <div className="row wrap" style={{ gap: 6 }}>{[['music', 'Complete track'], ['sfx', 'Sound effect'], ['voice', 'Voiceover']].map(([k, l]) => <button key={k} className={`chip ${gen.kind === k ? 'on' : ''}`} onClick={() => setGen({ ...gen, kind: k })}>{l}</button>)}</div>
              <textarea className="input" style={{ minHeight: 90 }} value={gen.brief} onChange={(e) => setGen({ ...gen, brief: e.target.value })} aria-label="Generation brief"
                placeholder={gen.kind === 'music' ? 'Optional direction, added to the genre, mood, tempo, key, instruments and structure of this song.' : gen.kind === 'sfx' ? 'Describe the sound: heavy door creaking open in a stone hall' : 'The script to read'} />
              {gen.kind !== 'voice' && <Field label={`Length: ${gen.durationSec}s`}><input type="range" min={gen.kind === 'sfx' ? 1 : 10} max={gen.kind === 'sfx' ? 30 : 300} value={gen.durationSec} onChange={(e) => setGen({ ...gen, durationSec: +e.target.value })} /></Field>}
              {gen.kind === 'music' && <label className="row small" style={{ gap: 8 }}><input type="checkbox" checked={gen.instrumental} onChange={(e) => setGen({ ...gen, instrumental: e.target.checked })} /> Instrumental</label>}
              <ProviderSelect task={{ music: 'music', sfx: 'audio', voice: 'voice' }[gen.kind]} value={gen.provider} onChange={(v) => setGen({ ...gen, provider: v })} />
              <button className="btn primary" disabled={(gen.kind !== 'music' && gen.brief.trim().length < 3) || ['pending', 'processing'].includes(genState?.status)} onClick={generate}><Icon name="sparkle" size={15} /> Generate {gen.kind === 'music' ? 'track' : gen.kind === 'sfx' ? 'sound' : 'voiceover'}</button>
              <GenerationStatus g={genState} onRetry={generate} />
              <p className="faint small">Generated audio is a finished recording (MP3), saved to the asset library and added here as an audio track. For editable parts, use the pattern tracks.</p>
            </>
          )}
          {panel === 'export' && (
            <>
              <p className="small muted">Exports use the saved version. Unsaved changes are saved first. Audio is rendered in your browser.</p>
              {[['wav', 'WAV mixdown', 'The full song, mixed and mastered, 44.1 kHz stereo. Also saved to the asset library for video and marketing.', () => exportRender('wav')],
                ['stems', 'Stems (ZIP of WAVs)', 'One WAV per unmuted track with its effects, aligned to bar 1.', () => exportRender('stems')],
                ['mid', 'MIDI', 'All pattern tracks with tempo, time signature and the arrangement. Drums on channel 10.', () => exportServer('mid')],
                ['json', 'Editable JSON', 'The song document.', () => exportServer('json')]].map(([f, title, text, fn]) => (
                <div key={f} className="card stack tight" style={{ padding: 12 }}>
                  <strong className="small">{title}</strong><span className="faint small">{text}</span>
                  <button className="btn sm" disabled={!!busy} onClick={fn}>{busy === f ? <Spinner /> : <Icon name="download" size={14} />} {f === 'wav' || f === 'stems' ? 'Render and download' : 'Download'}</button>
                </div>
              ))}
              {track && track.kind !== 'audio' && <button className="btn sm ghost" disabled={!!busy} onClick={() => exportServer('mid', track.id)}>MIDI for {track.name} only</button>}
              <p className="faint small">MP3 and FLAC: generated tracks arrive as MP3 from the provider. Encoding your own mix to MP3 or FLAC needs an encoder that is not built in yet; use WAV.</p>
            </>
          )}
        </aside>
        </div>
      </div>

      {picker && (
        <AssetPicker title="Choose audio" projectId={asset.projectId} types={['music', 'audio']} onClose={() => setPicker(null)}
          onPick={([a]) => {
            if (!a.current?.file?.mime?.startsWith('audio/') || a.current.file.mime === 'audio/midi') { toast('Choose a WAV, MP3, FLAC or OGG file.', 'error'); return; }
            if (picker === 'new') addTrack('audio', 'audio', a); else setTrack((t) => { t.clip.assetId = a.id; t.name = a.name.slice(0, 60); });
            setPicker(null);
          }} />
      )}
      {versionNote !== null && (
        <Modal title="Save a version" onClose={() => setVersionNote(null)} footer={<><button className="btn ghost" onClick={() => setVersionNote(null)}>Cancel</button><button className="btn primary" disabled={saving} onClick={() => save(true, versionNote.trim() || 'Saved version')}>Save version</button></>}>
          <Field label="What changed?" hint="Shown in the version history."><input className="input" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} placeholder="Darker chorus, slower tempo" onKeyDown={(e) => e.key === 'Enter' && save(true, versionNote.trim() || 'Saved version')} /></Field>
        </Modal>
      )}
      {showVersions && (
        <Modal title="Version history" onClose={() => setShowVersions(false)}>
          <p className="muted small">Saving, generating and restoring each add a version. Nothing is overwritten.</p>
          {asset.versions.map((v) => (
            <div key={v.id} className="row" style={{ borderBottom: '1px solid var(--border)', padding: '8px 0' }}>
              <span style={{ flex: 1 }}><strong>v{v.versionNumber}</strong> <span className="faint small">{v.changes} · {v.source?.bpm} BPM · {v.source?.tracks?.length ?? 0} tracks · {fmtDate(v.createdAt)}</span></span>
              {v.versionNumber === asset.currentVersion ? <span className="pill">Current</span> : <button className="btn sm" onClick={() => { setShowVersions(false); restore(v.versionNumber); }}>Restore</button>}
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}

function MusicList() {
  const { projectId, project, toast } = useApp();
  const navigate = useNavigate();
  const [songs, setSongs] = useState(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', genre: 'hiphop', mood: 'chill', start: 'compose', brief: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/music', { projectId }).then(setSongs).catch((e) => toast(e.message, 'error')); }, [projectId, toast]);
  const create = async () => {
    setBusy(true);
    try {
      const song = form.start === 'compose' ? composeSong({ genre: form.genre, mood: form.mood, seed: Math.floor(Math.random() * 1e6), brief: form.brief }) : sanitizeSong({ genre: form.genre, mood: form.mood, bpm: GENRES[form.genre].bpm[0], brief: form.brief, tracks: [{ id: 'trk1', name: 'Drums', kind: 'drums', patterns: [{ id: 'p1', name: 'Pattern 1', bars: 1, notes: [] }] }], sections: [{ name: 'Loop', bars: 4, play: { trk1: 'p1' } }] });
      const a = await api.post('/music', { projectId, name: form.name.trim(), song });
      navigate(`/studio/music/${a.id}`);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const remove = async (a) => {
    if (!window.confirm(`Delete "${a.name}"? Its exports and mixdowns stay in the library.`)) return;
    try { await api.del(`/assets/${a.id}`); setSongs((x) => x.filter((y) => y.id !== a.id)); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Music Studio</h1><p className="muted">Compose editable beats, basslines, chords and melodies, arrange and mix them, and generate finished tracks, sound effects and voiceovers for {project?.name}.</p></div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> New song</button>
      </div>
      {!songs ? <Spinner /> : songs.length ? (
        <div className="grid auto-lg">
          {songs.map((a) => (
            <div key={a.id} className="card stack tight">
              <Link to={`/studio/music/${a.id}`} className="row" style={{ gap: 10 }}><span className="music-badge"><Icon name="music" size={20} /></span><strong>{a.name}</strong></Link>
              <span className="faint small">{GENRES[a.current?.source?.genre]?.name ?? 'Song'} · {a.metadata?.bpm} BPM · {a.metadata?.key} · {fmtTime(a.metadata?.seconds ?? 0)} · v{a.currentVersion} · {fmtDate(a.updatedAt)}</span>
              <div className="row" style={{ gap: 4 }}>{a.metadata?.mixAssetId && <span className="pill ok small">Mixdown in library</span>}<button className="btn ghost xs" onClick={() => remove(a)} title="Delete"><Icon name="trash" size={14} /></button></div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty"><Icon name="music" size={28} /><h2>No songs yet</h2><p className="muted">Pick a genre and mood to get a full starting arrangement you can edit note by note.</p><button className="btn primary" onClick={() => setCreating(true)}>New song</button></div>
      )}
      {creating && (
        <Modal title="New song" onClose={() => setCreating(false)} footer={<><button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button><button className="btn primary" disabled={!form.name.trim() || busy} onClick={create}>{busy ? <Spinner /> : null}Create song</button></>}>
          <div className="stack">
            <Field label="Song name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Night Drive" /></Field>
            <div className="grid cols-2">
              <Field label="Genre"><select className="input" value={form.genre} onChange={(e) => setForm({ ...form, genre: e.target.value })}>{Object.entries(GENRES).map(([k, g]) => <option key={k} value={k}>{g.name}</option>)}</select></Field>
              <Field label="Mood"><select className="input" value={form.mood} onChange={(e) => setForm({ ...form, mood: e.target.value })}>{MOODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
            </div>
            <div className="row" style={{ gap: 6 }}>{[['compose', 'Compose a starting arrangement'], ['blank', 'Blank']].map(([k, l]) => <button key={k} type="button" className={`chip ${form.start === k ? 'on' : ''}`} onClick={() => setForm({ ...form, start: k })}>{l}</button>)}</div>
            <Field label="Brief (optional)"><textarea className="input" value={form.brief} onChange={(e) => setForm({ ...form, brief: e.target.value })} placeholder="Theme for a masked street runner, tense and driving" /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function MusicStudio() {
  const { songId } = useParams();
  const { projectId, catalog } = useApp();
  if (!catalog) return <div className="page"><Spinner /></div>;
  if (songId) return <MusicEditor songId={songId} />;
  if (!projectId) return <NeedProject workspace="music" title="Music Studio" />;
  return <MusicList key={projectId} />;
}
