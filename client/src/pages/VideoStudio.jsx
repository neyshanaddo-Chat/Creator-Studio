import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, fmtDate, downloadUrl, pollGeneration } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { useHistory } from '../lib/useHistory.js';
import { Spinner, Field, AssetPicker, Modal, ErrorNote, ColourField } from '../components/ui.jsx';
import { ProviderSelect, GenerationStatus } from '../components/GenerateControls.jsx';
import NeedProject from '../components/NeedProject.jsx';
import { Player, renderVideo, renderGif, capabilities } from '../lib/videoEngine.js';
import {
  ASPECTS, FPS, TRANSITIONS, MOTIONS, TEXT_IN, TEXT_OUT, TEXT_PRESETS, SHOTS, CAMERAS, AUDIO_KINDS, FONTS,
  sanitizeVideo, sanitizeClip, sanitizeText, sanitizeAudio, sanitizeScene, timeline, videoDuration, storyboardToTimeline, newVideo, uid,
} from '../../../shared/video.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const isTyping = (el) => el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
const fmt = (s) => { const m = Math.floor(s / 60); const r = s - m * 60; return `${m}:${r.toFixed(1).padStart(4, '0')}`; };
const fmtShort = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const fileUrl = (id) => `/api/assets/${id}/file`;
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);

function Num({ label, value, onChange, min, max, step = 0.1, suffix }) {
  return <Field label={label}><input className="input" type="number" value={value} min={min} max={max} step={step} onChange={(e) => onChange(num(e.target.value, value))} aria-label={label} />{suffix && <span className="faint small">{suffix}</span>}</Field>;
}
function Range({ label, value, onChange, min, max, step = 0.01, show = (v) => v }) {
  return <Field label={`${label}: ${show(value)}`}><input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(+e.target.value)} /></Field>;
}
function Select({ label, value, onChange, options }) {
  return <Field label={label}><select className="input" value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}>{Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>;
}

/** Scene frame thumbnail: the clip if there is one, else the still. */
function SceneFrame({ scene, aspect }) {
  const a = ASPECTS[aspect];
  return (
    <div className="scene-frame" style={{ aspectRatio: `${a.w} / ${a.h}` }}>
      {scene.videoAssetId ? <video src={fileUrl(scene.videoAssetId)} muted loop playsInline preload="metadata" onMouseEnter={(e) => e.target.play().catch(() => {})} onMouseLeave={(e) => e.target.pause()} />
        : scene.assetId ? <img src={fileUrl(scene.assetId)} alt={scene.title} /> : <span className="faint small">No frame yet</span>}
      {scene.videoAssetId && <span className="pill small scene-badge">Clip</span>}
    </div>
  );
}

function Storyboard({ doc, setDoc, asset, onGenerate, genState, busyKind, onPick, onBuild }) {
  const [sb, setSb] = useState({ scenes: 5, seconds: 30, provider: {} });
  const [titles, setTitles] = useState(false);
  const setScene = (id, fn, key) => setDoc((d) => { fn(d.scenes.find((s) => s.id === id), d); return d; }, key);
  const move = (i, dir) => setDoc((d) => { const j = i + dir; if (j < 0 || j >= d.scenes.length) return d; [d.scenes[i], d.scenes[j]] = [d.scenes[j], d.scenes[i]]; return d; });
  const total = doc.scenes.reduce((n, s) => n + s.duration, 0);
  return (
    <div className="stack">
      <div className="card stack">
        <div className="row between wrap" style={{ gap: 8 }}>
          <div className="panel-title" style={{ margin: 0 }}>Brief and storyboard</div>
          <span className="faint small">{doc.scenes.length} scenes · {fmtShort(total)}</span>
        </div>
        <textarea className="input" value={doc.brief} aria-label="Video brief" placeholder="What the video is for, who it is for, the story, the tone and the call to action."
          onChange={(e) => { const v = e.target.value; setDoc((d) => { d.brief = v; return d; }, 'brief'); }} />
        <div className="row wrap" style={{ gap: 8, alignItems: 'end' }}>
          <Field label="Scenes"><input className="input" type="number" min={1} max={20} value={sb.scenes} style={{ width: 80 }} onChange={(e) => setSb({ ...sb, scenes: +e.target.value })} /></Field>
          <Field label="Total seconds"><input className="input" type="number" min={5} max={600} value={sb.seconds} style={{ width: 90 }} onChange={(e) => setSb({ ...sb, seconds: +e.target.value })} /></Field>
          <div style={{ minWidth: 200 }}><ProviderSelect task="text" value={sb.provider} onChange={(v) => setSb({ ...sb, provider: v })} /></div>
          <button className="btn primary" disabled={doc.brief.trim().length < 5 || busyKind === 'storyboard'} onClick={() => onGenerate({ kind: 'storyboard', sceneCount: sb.scenes, seconds: sb.seconds, ...sb.provider })}><Icon name="sparkle" size={14} /> {doc.scenes.length ? 'Redraft storyboard' : 'Draft storyboard'}</button>
        </div>
        {genState?.kind === 'storyboard' && <GenerationStatus g={genState.g} />}
      </div>

      {doc.scenes.length > 0 && (
        <div className="card row wrap between" style={{ gap: 8 }}>
          <span className="small muted">Turn the scenes into timeline clips: frames and clips become media, scenes without one become title cards. Your edits to existing scene clips are kept.</span>
          <div className="row" style={{ gap: 8 }}>
            <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={titles} onChange={(e) => setTitles(e.target.checked)} /> Scene titles</label>
            <button className="btn primary sm" onClick={() => onBuild(titles)}><Icon name="arrow" size={13} /> Build timeline</button>
          </div>
        </div>
      )}

      <div className="scene-grid">
        {doc.scenes.map((s, i) => (
          <div key={s.id} className="card stack tight scene-card" data-testid="scene">
            <SceneFrame scene={s} aspect={doc.aspect} />
            <div className="row" style={{ gap: 6 }}>
              <strong className="small">{i + 1}.</strong>
              <input className="input" value={s.title} aria-label={`Scene ${i + 1} title`} onChange={(e) => { const v = e.target.value; setScene(s.id, (x) => { x.title = v; }, `st-${s.id}`); }} />
            </div>
            <div className="grid cols-2" style={{ gap: 6 }}>
              <select className="input" value={s.shot} aria-label="Shot" onChange={(e) => { const v = e.target.value; setScene(s.id, (x) => { x.shot = v; }); }}>{Object.entries(SHOTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <select className="input" value={s.camera} aria-label="Camera" onChange={(e) => { const v = e.target.value; setScene(s.id, (x) => { x.camera = v; }); }}>{Object.entries(CAMERAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </div>
            <textarea className="input" rows={3} value={s.description} aria-label={`Scene ${i + 1} description`} placeholder="What the camera sees" onChange={(e) => { const v = e.target.value; setScene(s.id, (x) => { x.description = v; }, `sd-${s.id}`); }} />
            <textarea className="input" rows={2} value={s.voiceover} aria-label={`Scene ${i + 1} voiceover`} placeholder="Voiceover (optional)" onChange={(e) => { const v = e.target.value; setScene(s.id, (x) => { x.voiceover = v; }, `sv-${s.id}`); }} />
            <div className="row wrap" style={{ gap: 6, alignItems: 'center' }}>
              <label className="row small" style={{ gap: 4 }}>Seconds <input className="input" type="number" min={0.5} max={60} step={0.5} value={s.duration} style={{ width: 70 }} aria-label={`Scene ${i + 1} seconds`} onChange={(e) => { const v = +e.target.value; setScene(s.id, (x) => { x.duration = v; }, `sdur-${s.id}`); }} /></label>
              <div style={{ flex: 1 }} />
              <button className="btn ghost icon-only xs" aria-label="Move scene earlier" onClick={() => move(i, -1)}><Icon name="up" size={13} /></button>
              <button className="btn ghost icon-only xs" aria-label="Move scene later" onClick={() => move(i, 1)}><Icon name="down" size={13} /></button>
              <button className="btn ghost icon-only xs" aria-label="Delete scene" onClick={() => setDoc((d) => { d.scenes = d.scenes.filter((x) => x.id !== s.id); return d; })}><Icon name="trash" size={13} /></button>
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn sm" disabled={busyKind === `frame-${s.id}`} onClick={() => onGenerate({ kind: 'frame', sceneId: s.id })}><Icon name="image" size={13} /> Frame</button>
              <button className="btn sm" disabled={busyKind === `clip-${s.id}`} onClick={() => onGenerate({ kind: 'clip', sceneId: s.id, durationSec: Math.round(s.duration) })} title={s.assetId ? 'Animates the frame' : 'From the description'}><Icon name="video" size={13} /> Clip</button>
              <button className="btn sm" disabled={!s.voiceover.trim() || busyKind === `voice-${s.id}`} onClick={() => onGenerate({ kind: 'voice', sceneId: s.id })}><Icon name="music" size={13} /> Voice</button>
              <button className="btn sm ghost" onClick={() => onPick(s.id)}>Library…</button>
            </div>
            {genState?.sceneId === s.id && <GenerationStatus g={genState.g} />}
          </div>
        ))}
        <button className="card scene-add" onClick={() => setDoc((d) => { d.scenes.push(sanitizeScene({ title: `Scene ${d.scenes.length + 1}` })); return d; })}><Icon name="plus" /> Add scene</button>
      </div>
      <p className="faint small">Frames use the image provider, clips the video provider (from the frame when there is one) and voiceovers the voice provider. Each result is saved to the asset library and to this video as a new version. {asset?.name}</p>
    </div>
  );
}

function Timeline({ doc, setDoc, t, onSeek, sel, setSel, lengths, pxs, setPxs }) {
  const tl = useMemo(() => timeline(doc), [doc]);
  const dur = Math.max(videoDuration(doc), ...doc.texts.map((o) => o.start + o.duration), ...doc.audio.map((a) => a.start + (a.duration ?? lengths[a.id] ?? 5)), 5);
  const width = 120 + dur * pxs + 40;
  const ref = useRef(null);
  const drag = useRef(null);
  const timeAt = (clientX) => { const r = ref.current.getBoundingClientRect(); return Math.max(0, (clientX - r.left - 120) / pxs); };
  const startDrag = (e, kind, id, mode) => {
    e.stopPropagation();
    e.preventDefault();
    const list = kind === 'clip' ? doc.clips : kind === 'text' ? doc.texts : doc.audio;
    const item = list.find((x) => x.id === id);
    drag.current = { kind, id, mode, x0: e.clientX, start: item.start ?? 0, duration: item.duration ?? lengths[id] ?? 5, key: `drag-${id}-${Date.now()}` };
    setSel({ kind, id });
    const onMove = (ev) => {
      const d = drag.current;
      if (!d) return;
      const dt = Math.round(((ev.clientX - d.x0) / pxs) * 10) / 10;
      setDoc((x) => {
        const arr = d.kind === 'clip' ? x.clips : d.kind === 'text' ? x.texts : x.audio;
        const it = arr.find((y) => y.id === d.id);
        if (!it) return x;
        if (d.mode === 'move') it.start = Math.max(0, d.start + dt);
        else it.duration = Math.max(0.2, d.duration + dt);
        return x;
      }, d.key);
    };
    const onUp = () => { drag.current = null; window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const ticks = [];
  const every = pxs >= 60 ? 1 : pxs >= 25 ? 2 : 5;
  for (let s = 0; s <= dur; s += every) ticks.push(s);
  return (
    <div className="card vid-timeline" data-testid="timeline">
      <div className="row between wrap" style={{ marginBottom: 6, gap: 8 }}>
        <div className="panel-title" style={{ margin: 0 }}>Timeline · {fmt(videoDuration(doc))}</div>
        <div className="row" style={{ gap: 6 }}>
          <label className="row small" style={{ gap: 6 }}>Zoom <input type="range" min={10} max={160} value={pxs} onChange={(e) => setPxs(+e.target.value)} aria-label="Timeline zoom" /></label>
          <button className="btn xs ghost" onClick={() => { const w = ref.current?.parentElement?.clientWidth ?? 800; setPxs(Math.max(10, Math.min(160, Math.floor((w - 160) / dur)))); }}>Fit</button>
        </div>
      </div>
      <div className="tl-scroll">
        <div className="tl-inner" ref={ref} style={{ width }} onPointerDown={(e) => { if (e.target.closest('.tl-block')) return; onSeek(timeAt(e.clientX)); }}>
          <div className="tl-row tl-ruler"><span className="tl-label" />{ticks.map((s) => <span key={s} className="tl-tick" style={{ left: 120 + s * pxs }}>{fmtShort(s)}</span>)}</div>
          <div className="tl-row"><span className="tl-label">Picture</span>
            {tl.map((x, i) => (
              // Each block ends where the next clip starts, so overlapping transitions never hide a name.
              <div key={x.clip.id} className={`tl-block clip ${sel?.id === x.clip.id ? 'on' : ''}`} style={{ left: 120 + x.start * pxs, width: Math.max(8, ((tl[i + 1]?.start ?? x.end) - x.start) * pxs - 2) }}
                onPointerDown={(e) => { e.stopPropagation(); setSel({ kind: 'clip', id: x.clip.id }); }} role="button" tabIndex={0} aria-label={`Clip ${x.clip.name}`} title={`${x.clip.name} · ${x.clip.duration}s`}>
                {x.trans > 0 && <span className="tl-trans" style={{ width: x.trans * pxs }} title={TRANSITIONS[x.clip.transition.type]} />}
                {x.clip.kind === 'media' && x.clip.mediaType === 'image' && <img src={fileUrl(x.clip.assetId)} alt="" />}
                <span className="tl-name">{x.clip.mediaType === 'video' ? '▶ ' : ''}{x.clip.name}</span>
                <span className="tl-handle" onPointerDown={(e) => startDrag(e, 'clip', x.clip.id, 'resize')} aria-hidden />
              </div>
            ))}
          </div>
          <div className="tl-row"><span className="tl-label">Text</span>
            {doc.texts.map((o) => (
              <div key={o.id} className={`tl-block text ${sel?.id === o.id ? 'on' : ''}`} style={{ left: 120 + o.start * pxs, width: Math.max(8, o.duration * pxs) }}
                onPointerDown={(e) => startDrag(e, 'text', o.id, 'move')} role="button" tabIndex={0} aria-label={`Text ${o.text}`}>
                <span className="tl-name">{o.text}</span>
                <span className="tl-handle" onPointerDown={(e) => startDrag(e, 'text', o.id, 'resize')} aria-hidden />
              </div>
            ))}
          </div>
          <div className="tl-row"><span className="tl-label">Audio</span>
            {doc.audio.map((a) => (
              <div key={a.id} className={`tl-block audio ${a.kind} ${sel?.id === a.id ? 'on' : ''}`} style={{ left: 120 + a.start * pxs, width: Math.max(8, (a.duration ?? lengths[a.id] ?? 5) * pxs) }}
                onPointerDown={(e) => startDrag(e, 'audio', a.id, 'move')} role="button" tabIndex={0} aria-label={`Audio ${a.name}`}>
                <span className="tl-name">{AUDIO_KINDS[a.kind]}: {a.name}</span>
                <span className="tl-handle" onPointerDown={(e) => startDrag(e, 'audio', a.id, 'resize')} aria-hidden />
              </div>
            ))}
          </div>
          <div className="tl-playhead" style={{ left: 120 + t * pxs }} />
        </div>
      </div>
    </div>
  );
}

function ClipPanel({ clip, setClip, doc, setDoc, t, setSel, index }) {
  const x = timeline(doc)[index];
  const split = () => {
    const at = t - x.start;
    if (at <= 0.2 || at >= clip.duration - 0.2) return;
    setDoc((d) => {
      const c = d.clips[index];
      const b = { ...clone(c), id: uid('clp'), name: `${c.name} (2)`, in: c.in + at * c.speed, duration: c.duration - at, transition: { type: 'cut', duration: 0.6 }, sceneId: null };
      c.duration = at;
      d.clips.splice(index + 1, 0, b);
      return d;
    });
  };
  return (
    <>
      <div className="row between"><div className="panel-title" style={{ margin: 0 }}>Clip</div>
        <button className="btn ghost icon-only xs" aria-label="Delete clip" onClick={() => { setDoc((d) => { d.clips.splice(index, 1); return d; }); setSel(null); }}><Icon name="trash" size={14} /></button>
      </div>
      <Field label="Name"><input className="input" value={clip.name} aria-label="Clip name" onChange={(e) => { const v = e.target.value; setClip((c) => { c.name = v; }, `cn-${clip.id}`); }} /></Field>
      <Num label="Duration (s)" value={clip.duration} min={0.2} step={0.1} onChange={(v) => setClip((c) => { c.duration = v; }, `cd-${clip.id}`)} />
      {clip.kind === 'media' && clip.mediaType === 'video' && <Num label="Trim start (s)" value={clip.in} min={0} step={0.1} onChange={(v) => setClip((c) => { c.in = v; }, `ci-${clip.id}`)} />}
      {clip.kind === 'media' && clip.mediaType === 'video' && <Range label="Speed" value={clip.speed} min={0.25} max={4} step={0.05} show={(v) => `${v}×`} onChange={(v) => setClip((c) => { c.speed = v; }, `cs-${clip.id}`)} />}
      {clip.kind === 'media' && clip.mediaType === 'video' && <Range label="Clip sound" value={clip.volume} min={0} max={2} step={0.05} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setClip((c) => { c.volume = v; }, `cv-${clip.id}`)} />}
      {clip.kind === 'title' && <Field label="Title"><textarea className="input" value={clip.title} aria-label="Card title" onChange={(e) => { const v = e.target.value; setClip((c) => { c.title = v; }, `ct-${clip.id}`); }} /></Field>}
      {clip.kind !== 'media' && <ColourField label="Background" value={clip.color} onChange={(v) => setClip((c) => { c.color = v; })} />}
      {clip.kind === 'title' && <ColourField label="Title colour" value={clip.titleColor} onChange={(v) => setClip((c) => { c.titleColor = v; })} />}
      {clip.kind === 'media' && <Select label="Fit" value={clip.fit} options={{ cover: 'Fill the frame', contain: 'Fit inside' }} onChange={(v) => setClip((c) => { c.fit = v; })} />}
      <Select label="Motion" value={clip.motion} options={MOTIONS} onChange={(v) => setClip((c) => { c.motion = v; })} />
      {index > 0 && <Select label="Transition in" value={clip.transition.type} options={TRANSITIONS} onChange={(v) => setClip((c) => { c.transition.type = v; })} />}
      {index > 0 && clip.transition.type !== 'cut' && <Range label="Transition length" value={clip.transition.duration} min={0.1} max={3} step={0.1} show={(v) => `${v}s`} onChange={(v) => setClip((c) => { c.transition.duration = v; }, `ctd-${clip.id}`)} />}
      {clip.kind === 'media' && (
        <>
          <div className="panel-title" style={{ margin: '6px 0 0' }}>Colour</div>
          {[['brightness', 'Brightness'], ['contrast', 'Contrast'], ['saturation', 'Saturation']].map(([k, l]) => <Range key={k} label={l} value={clip.adjust[k]} min={0} max={2} step={0.05} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setClip((c) => { c.adjust[k] = v; }, `ca-${k}-${clip.id}`)} />)}
        </>
      )}
      <div className="row wrap" style={{ gap: 6 }}>
        <button className="btn sm ghost" disabled={index === 0} onClick={() => setDoc((d) => { [d.clips[index - 1], d.clips[index]] = [d.clips[index], d.clips[index - 1]]; return d; })}><Icon name="chevron" size={12} className="flip" /> Earlier</button>
        <button className="btn sm ghost" disabled={index === doc.clips.length - 1} onClick={() => setDoc((d) => { [d.clips[index + 1], d.clips[index]] = [d.clips[index], d.clips[index + 1]]; return d; })}>Later <Icon name="chevron" size={12} /></button>
        <button className="btn sm ghost" disabled={!(t > x.start + 0.2 && t < x.end - 0.2)} onClick={split}><Icon name="scissors" size={12} /> Split at playhead</button>
      </div>
    </>
  );
}

function TextPanel({ o, setText, setDoc, setSel }) {
  return (
    <>
      <div className="row between"><div className="panel-title" style={{ margin: 0 }}>Text</div>
        <button className="btn ghost icon-only xs" aria-label="Delete text" onClick={() => { setDoc((d) => { d.texts = d.texts.filter((x) => x.id !== o.id); return d; }); setSel(null); }}><Icon name="trash" size={14} /></button>
      </div>
      <Field label="Text"><textarea className="input" value={o.text} aria-label="Overlay text" onChange={(e) => { const v = e.target.value; setText((x) => { x.text = v; }, `tt-${o.id}`); }} /></Field>
      <div className="row wrap" style={{ gap: 4 }}>{Object.entries(TEXT_PRESETS).map(([k, p]) => <button key={k} className="chip" onClick={() => setText((x) => { const { label, ...rest } = p; Object.assign(x, rest); })}>{p.label}</button>)}</div>
      <div className="grid cols-2" style={{ gap: 6 }}>
        <Num label="Start (s)" value={o.start} min={0} onChange={(v) => setText((x) => { x.start = v; }, `ts-${o.id}`)} />
        <Num label="Length (s)" value={o.duration} min={0.2} onChange={(v) => setText((x) => { x.duration = v; }, `td-${o.id}`)} />
      </div>
      <Range label="Horizontal" value={o.x} min={0} max={1} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setText((x) => { x.x = v; }, `tx-${o.id}`)} />
      <Range label="Vertical" value={o.y} min={0} max={1} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setText((x) => { x.y = v; }, `ty-${o.id}`)} />
      <Range label="Size" value={o.size} min={0.015} max={0.3} step={0.005} show={(v) => `${Math.round(v * 1000) / 10}%`} onChange={(v) => setText((x) => { x.size = v; }, `tz-${o.id}`)} />
      <div className="grid cols-2" style={{ gap: 6 }}>
        <Select label="Font" value={o.font} options={Object.fromEntries(FONTS.map((f) => [f, f]))} onChange={(v) => setText((x) => { x.font = v; })} />
        <Select label="Weight" value={String(o.weight)} options={{ 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' }} onChange={(v) => setText((x) => { x.weight = +v; })} />
      </div>
      <Select label="Align" value={o.align} options={{ left: 'Left', center: 'Centre', right: 'Right' }} onChange={(v) => setText((x) => { x.align = v; })} />
      <ColourField label="Colour" value={o.color} onChange={(v) => setText((x) => { x.color = v; })} />
      <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={!!o.box} onChange={(e) => { const on = e.target.checked; setText((x) => { x.box = on ? '#000000' : ''; }); }} /> Background box</label>
      {o.box && <ColourField label="Box colour" value={o.box} onChange={(v) => setText((x) => { x.box = v; })} />}
      <div className="grid cols-2" style={{ gap: 6 }}>
        <Select label="Animate in" value={o.animIn} options={TEXT_IN} onChange={(v) => setText((x) => { x.animIn = v; })} />
        <Select label="Animate out" value={o.animOut} options={TEXT_OUT} onChange={(v) => setText((x) => { x.animOut = v; })} />
      </div>
      <Range label="Animation length" value={o.animDur} min={0.1} max={3} step={0.1} show={(v) => `${v}s`} onChange={(v) => setText((x) => { x.animDur = v; }, `tad-${o.id}`)} />
    </>
  );
}

function AudioPanel({ a, setAudio, setDoc, setSel, length }) {
  return (
    <>
      <div className="row between"><div className="panel-title" style={{ margin: 0 }}>Audio</div>
        <button className="btn ghost icon-only xs" aria-label="Delete audio" onClick={() => { setDoc((d) => { d.audio = d.audio.filter((x) => x.id !== a.id); return d; }); setSel(null); }}><Icon name="trash" size={14} /></button>
      </div>
      <Field label="Name"><input className="input" value={a.name} aria-label="Audio name" onChange={(e) => { const v = e.target.value; setAudio((x) => { x.name = v; }, `an-${a.id}`); }} /></Field>
      <Select label="Kind" value={a.kind} options={AUDIO_KINDS} onChange={(v) => setAudio((x) => { x.kind = v; })} />
      <div className="grid cols-2" style={{ gap: 6 }}>
        <Num label="Start (s)" value={a.start} min={0} onChange={(v) => setAudio((x) => { x.start = v; }, `as-${a.id}`)} />
        <Num label="Trim start (s)" value={a.in} min={0} onChange={(v) => setAudio((x) => { x.in = v; }, `ai-${a.id}`)} />
      </div>
      <Field label="Length"><div className="row" style={{ gap: 6 }}>
        <input className="input" type="number" min={0.1} step={0.1} value={a.duration ?? ''} placeholder={length ? `${length.toFixed(1)} (whole file)` : 'whole file'} aria-label="Audio length" onChange={(e) => { const v = e.target.value === '' ? null : +e.target.value; setAudio((x) => { x.duration = v; }, `ad-${a.id}`); }} />
        {a.duration != null && <button className="btn sm ghost" onClick={() => setAudio((x) => { x.duration = null; })}>Whole file</button>}
      </div></Field>
      <Range label="Volume" value={a.volume} min={0} max={2} step={0.05} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setAudio((x) => { x.volume = v; }, `av-${a.id}`)} />
      <div className="grid cols-2" style={{ gap: 6 }}>
        <Num label="Fade in (s)" value={a.fadeIn} min={0} onChange={(v) => setAudio((x) => { x.fadeIn = v; }, `afi-${a.id}`)} />
        <Num label="Fade out (s)" value={a.fadeOut} min={0} onChange={(v) => setAudio((x) => { x.fadeOut = v; }, `afo-${a.id}`)} />
      </div>
      {a.kind !== 'voice' && <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={a.duck} onChange={(e) => { const v = e.target.checked; setAudio((x) => { x.duck = v; }); }} /> Lower under voiceover</label>}
      <audio controls src={fileUrl(a.assetId)} style={{ width: '100%' }} />
    </>
  );
}

function VideoEditor({ videoId }) {
  const { toast } = useApp();
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState('');
  const [savedJson, setSavedJson] = useState('');
  const [view, setView] = useState('edit');
  const [panel, setPanel] = useState('add');
  const [sel, setSel] = useState(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pxs, setPxs] = useState(40);
  const [lengths, setLengths] = useState({});
  const [picker, setPicker] = useState(null);
  const [versionNote, setVersionNote] = useState(null);
  const [showVersions, setShowVersions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [genState, setGenState] = useState(null);
  const [busyKind, setBusyKind] = useState(null);
  const [vo, setVo] = useState({ script: '', provider: {} });
  const [exp, setExp] = useState({ height: 1080, gifWidth: 480, gifFps: 12 });
  const [exporting, setExporting] = useState(null);
  const [caps, setCaps] = useState(null);
  const [brands, setBrands] = useState([]);
  const { doc, commit, undo, redo, reset, canUndo, canRedo } = useHistory(null);
  const canvasRef = useRef(null);
  const player = useRef(null);
  const abort = useRef(null);

  const loadAsset = useCallback((a) => {
    const v = sanitizeVideo(a.current.source);
    setAsset(a); setName(a.name); reset(v); setSavedJson(JSON.stringify(v));
  }, [reset]);
  useEffect(() => { api.get(`/videos/${videoId}`).then((a) => { loadAsset(a); api.get('/brands', { projectId: a.projectId }).then((b) => setBrands(b.items ?? b)).catch(() => {}); }).catch(setError); }, [videoId, loadAsset]);
  useEffect(() => { capabilities().then(setCaps); }, []);

  const setDoc = (fn, key) => commit((d) => sanitizeVideo(fn(clone(d)) ?? d), key);
  const dirty = doc && (JSON.stringify(doc) !== savedJson || name !== asset?.name);
  const duration = doc ? videoDuration(doc) : 0;

  // Preview player follows the document.
  useEffect(() => {
    if (!canvasRef.current || !doc) return;
    // A new canvas mounts each time the Edit view opens; the player follows it.
    if (player.current && player.current.canvas !== canvasRef.current) { player.current.destroy(); player.current = null; }
    if (!player.current) { player.current = new Player(canvasRef.current, (x) => setT(x)); player.current.t = t; player.current.onEnd = () => setPlaying(false); }
    player.current.setDoc(doc);
  }, [doc, view]);
  useEffect(() => () => { player.current?.destroy(); player.current = null; }, []);
  const docKey = doc ? JSON.stringify(doc.audio.map((a) => [a.id, a.assetId, a.in])) : '';
  useEffect(() => { if (doc) import('../lib/videoEngine.js').then((m) => m.audioLengths(doc)).then(setLengths).catch(() => {}); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [docKey]);

  const seek = (x) => { player.current?.seek(x); setT(x); };
  const togglePlay = async () => {
    if (!player.current) return;
    if (playing) { player.current.stop(); setPlaying(false); return; }
    setPlaying(true);
    try { await player.current.play(t); } catch (e) { setPlaying(false); toast(`Playback failed: ${e.message}`, 'error'); }
  };

  const save = async (asVersion, note) => {
    if (!doc || saving) return null;
    setSaving(true);
    try {
      const a = await api.put(`/videos/${asset.id}`, { video: doc, name: name.trim() || asset.name, changes: note || (asVersion ? 'Saved version' : 'Saved') });
      setAsset(a); setSavedJson(JSON.stringify(doc)); setVersionNote(null);
      toast(`Saved as version ${a.currentVersion}`, 'ok');
      return a;
    } catch (e) { toast(e.message, 'error'); return null; } finally { setSaving(false); }
  };
  const ensureSaved = async (why) => !dirty || !!(await save(false, why));
  const restore = async (n) => {
    try { player.current?.stop(); setPlaying(false); await api.post(`/assets/${asset.id}/versions/${n}/restore`); loadAsset(await api.get(`/videos/${asset.id}`)); toast(`Restored version ${n}`, 'ok'); } catch (e) { toast(e.message, 'error'); }
  };

  useEffect(() => {
    const onKey = (e) => {
      if (!doc || isTyping(document.activeElement) || document.querySelector('.modal-back')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(false); }
      else if (e.code === 'Space' && view === 'edit') { e.preventDefault(); togglePlay(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
        e.preventDefault();
        setDoc((d) => { d.clips = d.clips.filter((x) => x.id !== sel.id); d.texts = d.texts.filter((x) => x.id !== sel.id); d.audio = d.audio.filter((x) => x.id !== sel.id); return d; });
        setSel(null);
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

  const generate = async (body) => {
    const key = body.kind === 'storyboard' ? 'storyboard' : body.sceneId ? `${body.kind}-${body.sceneId}` : body.kind;
    setBusyKind(key);
    try {
      if (!(await ensureSaved('Saved before generating'))) return;
      const g = await api.post(`/videos/${asset.id}/generate`, body);
      const state = { kind: body.kind, sceneId: body.sceneId ?? null, g };
      setGenState(state);
      if (g.status === 'failed') return;
      const done = await pollGeneration(g.id, (x) => setGenState({ ...state, g: x }));
      if (done.status === 'completed') {
        loadAsset(await api.get(`/videos/${asset.id}`));
        toast({ storyboard: 'Storyboard drafted', frame: 'Frame generated and added to the scene', clip: 'Clip generated and placed on the timeline', voice: 'Voiceover generated and added to the audio track' }[body.kind], 'ok');
      }
    } catch (e) { toast(e.message, 'error'); } finally { setBusyKind(null); }
  };

  const addClip = (a) => {
    const mime = a.current?.file?.mime ?? '';
    if (!/^(image|video)\//.test(mime)) { toast('Choose an image or a video.', 'error'); return; }
    const id = uid('clp');
    const isVideo = mime.startsWith('video/');
    const finish = (len) => {
      setDoc((d) => { d.clips.push(sanitizeClip({ id, kind: 'media', assetId: a.id, mediaType: isVideo ? 'video' : 'image', name: a.name.slice(0, 80), duration: isVideo ? Math.min(30, len ?? 5) : 4, srcDuration: len ?? null, transition: { type: d.clips.length ? 'dissolve' : 'cut', duration: 0.5 } })); return d; });
      setSel({ kind: 'clip', id });
    };
    if (!isVideo) return finish(null);
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => finish(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => toast('This browser cannot read that video file.', 'error');
    v.src = fileUrl(a.id);
  };
  const addText = (preset) => {
    const id = uid('txt');
    const { label, ...p } = TEXT_PRESETS[preset];
    setDoc((d) => { d.texts.push(sanitizeText({ ...p, id, text: label === 'Caption' ? 'Caption text' : label, start: Math.min(t, Math.max(0, videoDuration(d) - 1)), duration: 3 })); return d; });
    setSel({ kind: 'text', id });
  };
  const addAudio = (a) => {
    const mime = a.current?.file?.mime ?? '';
    if (!(mime.startsWith('audio/') && mime !== 'audio/midi')) { toast('Choose a WAV, MP3, FLAC or OGG file.', 'error'); return; }
    const id = uid('aud');
    const kind = a.type === 'music' || (a.tags ?? []).includes('music') ? 'music' : (a.tags ?? []).includes('voiceover') ? 'voice' : 'sfx';
    setDoc((d) => { d.audio.push(sanitizeAudio({ id, assetId: a.id, name: a.name.slice(0, 80), kind, start: kind === 'music' ? 0 : t, fadeOut: kind === 'music' ? 1.5 : 0, duck: kind === 'music' })); return d; });
    setSel({ kind: 'audio', id });
  };
  const pickForScene = (sceneId, a) => {
    const mime = a.current?.file?.mime ?? '';
    if (!/^(image|video)\//.test(mime)) { toast('Choose an image or a video.', 'error'); return; }
    setDoc((d) => { const s = d.scenes.find((x) => x.id === sceneId); if (mime.startsWith('video/')) s.videoAssetId = a.id; else s.assetId = a.id; return d; });
  };

  const exportServer = async (format) => {
    setExporting(format);
    try {
      if (!(await ensureSaved('Saved before export'))) return;
      const r = await api.post(`/videos/${asset.id}/export`, { format });
      downloadUrl(r.downloadUrl, r.name); toast(`Exported ${r.name}`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setExporting(null); }
  };
  const exportRender = async (format) => {
    const ctl = new AbortController();
    abort.current = ctl;
    setExporting({ format, p: 0, label: 'Preparing' });
    try {
      if (!(await ensureSaved('Saved before rendering'))) return;
      player.current?.stop(); setPlaying(false);
      const onProgress = (p, label) => setExporting({ format, p, label });
      const out = format === 'gif'
        ? await renderGif(doc, { width: exp.gifWidth, fps: exp.gifFps, onProgress, signal: ctl.signal })
        : await renderVideo(doc, { format, height: exp.height, onProgress, signal: ctl.signal });
      setExporting({ format, p: 1, label: 'Uploading' });
      const r = await api.upload(`/videos/${asset.id}/render-upload?format=${format}`, out.blob);
      downloadUrl(r.downloadUrl, r.name);
      toast(`Rendered ${r.name} (${out.width}×${out.height}${out.audioCodec ? `, ${out.audioCodec.toUpperCase()} audio` : ''})${format !== 'gif' ? '. Saved to the asset library.' : ''}`, 'ok');
    } catch (e) { if (e.name !== 'AbortError') toast(e.message, 'error'); else toast('Export cancelled'); } finally { setExporting(null); abort.current = null; }
  };

  if (error) return <div className="page"><ErrorNote error={error} /><Link className="btn" to="/studio/video">Back to videos</Link></div>;
  if (!doc) return <div className="page"><Spinner /></div>;
  const selIndex = sel?.kind === 'clip' ? doc.clips.findIndex((c) => c.id === sel.id) : -1;
  const selClip = selIndex >= 0 ? doc.clips[selIndex] : null;
  const selText = sel?.kind === 'text' ? doc.texts.find((x) => x.id === sel.id) : null;
  const selAudio = sel?.kind === 'audio' ? doc.audio.find((x) => x.id === sel.id) : null;
  const a = ASPECTS[doc.aspect];
  const busyExport = !!exporting;

  return (
    <div className="page design-page" style={{ maxWidth: 'none' }}>
      <div className="design-bar card">
        <Link className="btn ghost sm" to="/studio/video" onClick={(e) => { if (dirty && !window.confirm('Leave without saving your changes?')) e.preventDefault(); }}><Icon name="chevron" size={14} className="flip" /> Videos</Link>
        <input className="input design-name" style={{ maxWidth: 220 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="Video name" />
        <div className="tabs" role="tablist">{[['storyboard', 'Storyboard'], ['edit', 'Edit']].map(([k, l]) => <button key={k} role="tab" aria-selected={view === k} className={`tab ${view === k ? 'on' : ''}`} onClick={() => { player.current?.stop(); setPlaying(false); setView(k); }}>{l}</button>)}</div>
        <select className="input" style={{ width: 'auto' }} value={doc.aspect} aria-label="Aspect ratio" onChange={(e) => { const v = e.target.value; setDoc((d) => { d.aspect = v; return d; }); }}>{Object.entries(ASPECTS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select>
        <select className="input" style={{ width: 'auto' }} value={doc.fps} aria-label="Frame rate" onChange={(e) => { const v = +e.target.value; setDoc((d) => { d.fps = v; return d; }); }}>{FPS.map((f) => <option key={f} value={f}>{f} fps</option>)}</select>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost icon-only" onClick={undo} disabled={!canUndo} aria-label="Undo"><Icon name="undo" size={16} /></button>
          <button className="btn sm ghost icon-only" onClick={redo} disabled={!canRedo} aria-label="Redo"><Icon name="redo" size={16} /></button>
        </div>
        <div style={{ flex: 1 }} />
        {dirty && <span className="pill warn">Unsaved</span>}
        <button className="btn sm" onClick={() => setShowVersions(true)}><Icon name="history" size={14} /> Versions</button>
        <button className="btn sm" onClick={() => save(false)} disabled={saving || !dirty}>Save</button>
        <button className="btn sm primary" onClick={() => setVersionNote('')} disabled={saving}>Save version</button>
      </div>

      {view === 'storyboard' ? (
        <Storyboard doc={doc} setDoc={setDoc} asset={asset} onGenerate={generate} genState={genState} busyKind={busyKind} onPick={(id) => setPicker({ for: 'scene', id })}
          onBuild={(titles) => { setDoc((d) => storyboardToTimeline(d, { titles, keep: d.clips.some((c) => !c.sceneId) && !(d.clips.length === 1 && d.clips[0].kind === 'title' && d.clips[0].title === 'Untitled') })); setView('edit'); toast('Timeline built from the storyboard', 'ok'); }} />
      ) : (
        <div className="vid-grid">
          <div className="vid-main">
            <div className="card vid-stage">
              <div className="vid-canvas-wrap" style={{ aspectRatio: `${a.w} / ${a.h}`, maxWidth: a.w >= a.h ? '100%' : `calc(56vh * ${a.w / a.h})` }}>
                <canvas ref={canvasRef} data-testid="preview" aria-label="Video preview" />
              </div>
              <div className="row wrap" style={{ gap: 8, marginTop: 8, alignItems: 'center' }}>
                <button className={`btn sm ${playing ? '' : 'primary'}`} onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} disabled={!duration}>{playing ? '❚❚ Pause' : '▶ Play'}</button>
                <button className="btn sm ghost" onClick={() => seek(0)} aria-label="Go to start">⏮</button>
                <input type="range" min={0} max={Math.max(0.01, duration)} step={1 / doc.fps} value={Math.min(t, duration)} onChange={(e) => seek(+e.target.value)} aria-label="Scrub" style={{ flex: 1, minWidth: 120 }} />
                <span className="mono small" data-testid="time">{fmt(t)} / {fmt(duration)}</span>
              </div>
            </div>
            <Timeline doc={doc} setDoc={setDoc} t={t} onSeek={seek} sel={sel} setSel={(s) => { setSel(s); if (s) setPanel('inspect'); }} lengths={lengths} pxs={pxs} setPxs={setPxs} />
          </div>

          <aside className="card stack vid-side">
            <div className="tabs panel-tabs app-tabs" style={{ marginBottom: 4 }}>
              {[['add', 'Add'], ['inspect', 'Selected'], ['voice', 'Voice'], ['export', 'Export']].map(([id, l]) => <button key={id} className={`tab ${panel === id ? 'on' : ''}`} onClick={() => setPanel(id)}>{l}</button>)}
            </div>
            {panel === 'add' && (
              <>
                <div className="panel-title" style={{ margin: 0 }}>Picture</div>
                <div className="row wrap" style={{ gap: 6 }}>
                  <button className="btn sm" onClick={() => setPicker({ for: 'clip' })}><Icon name="image" size={13} /> Image or video</button>
                  <button className="btn sm" onClick={() => { const id = uid('clp'); setDoc((d) => { d.clips.push(sanitizeClip({ id, kind: 'title', title: 'Title', duration: 3, transition: { type: d.clips.length ? 'fade' : 'cut', duration: 0.6 } })); return d; }); setSel({ kind: 'clip', id }); setPanel('inspect'); }}>Title card</button>
                  <button className="btn sm" onClick={() => { const id = uid('clp'); setDoc((d) => { d.clips.push(sanitizeClip({ id, kind: 'color', duration: 2 })); return d; }); setSel({ kind: 'clip', id }); setPanel('inspect'); }}>Colour</button>
                </div>
                <div className="panel-title" style={{ margin: '8px 0 0' }}>Text</div>
                <div className="row wrap" style={{ gap: 6 }}>{Object.entries(TEXT_PRESETS).map(([k, p]) => <button key={k} className="btn sm" onClick={() => { addText(k); setPanel('inspect'); }}>{p.label}</button>)}</div>
                <div className="panel-title" style={{ margin: '8px 0 0' }}>Sound</div>
                <button className="btn sm" onClick={() => setPicker({ for: 'audio' })}><Icon name="music" size={13} /> Music or sound from library</button>
                <p className="faint small">Music Studio mixdowns appear in the library as "Song (mix)".</p>
                <div className="panel-title" style={{ margin: '8px 0 0' }}>Brand</div>
                <select className="input" value={doc.brandId ?? ''} aria-label="Brand" onChange={(e) => { const v = e.target.value || null; setDoc((d) => { d.brandId = v; return d; }); }}>
                  <option value="">No brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <ColourField label="Background" value={doc.background} onChange={(v) => setDoc((d) => { d.background = v; return d; })} />
                <Range label="Master volume" value={doc.master.volume} min={0} max={2} step={0.05} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setDoc((d) => { d.master.volume = v; return d; }, 'mv')} />
                <Range label="Music under voiceover" value={doc.master.duckLevel} min={0} max={1} step={0.05} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setDoc((d) => { d.master.duckLevel = v; return d; }, 'duck')} />
              </>
            )}
            {panel === 'inspect' && (selClip ? <ClipPanel clip={selClip} index={selIndex} doc={doc} setDoc={setDoc} t={t} setSel={setSel} setClip={(fn, key) => setDoc((d) => { fn(d.clips[selIndex]); return d; }, key)} />
              : selText ? <TextPanel o={selText} setDoc={setDoc} setSel={setSel} setText={(fn, key) => setDoc((d) => { fn(d.texts.find((x) => x.id === selText.id)); return d; }, key)} />
                : selAudio ? <AudioPanel a={selAudio} setDoc={setDoc} setSel={setSel} length={lengths[selAudio.id]} setAudio={(fn, key) => setDoc((d) => { fn(d.audio.find((x) => x.id === selAudio.id)); return d; }, key)} />
                  : <p className="faint small">Select a clip, text or sound on the timeline.</p>)}
            {panel === 'voice' && (
              <>
                <p className="small muted">A voiceover from a script, added to the audio track at the start. Music is lowered underneath it. Scene voiceovers are on the Storyboard tab.</p>
                <textarea className="input" style={{ minHeight: 100 }} value={vo.script} aria-label="Voiceover script" placeholder="The script to read" onChange={(e) => setVo({ ...vo, script: e.target.value })} />
                <ProviderSelect task="voice" value={vo.provider} onChange={(v) => setVo({ ...vo, provider: v })} />
                <button className="btn primary" disabled={vo.script.trim().length < 3 || busyKind === 'voice'} onClick={() => generate({ kind: 'voice', brief: vo.script, ...vo.provider })}><Icon name="sparkle" size={14} /> Generate voiceover</button>
                {genState?.kind === 'voice' && !genState.sceneId && <GenerationStatus g={genState.g} />}
              </>
            )}
            {panel === 'export' && (
              <>
                <p className="small muted">Exports use the saved version; unsaved changes are saved first. Video is rendered frame by frame in your browser, so it takes about as long as the video, or longer for big sizes.</p>
                {caps && !caps.webcodecs && <div className="notice small">This browser cannot encode video. Use a current Chrome, Edge or Safari for MP4, WebM and GIF.</div>}
                <Field label="Video size"><select className="input" value={exp.height} aria-label="Export size" onChange={(e) => setExp({ ...exp, height: +e.target.value })}>{[[1080, '1080p'], [720, '720p'], [480, '480p']].map(([h, l]) => <option key={h} value={h}>{l}</option>)}</select></Field>
                {[['mp4', 'MP4 (H.264)', caps?.mp4 ? `Plays everywhere. Audio: ${caps.aac ? 'AAC' : 'Opus (this browser has no AAC encoder; plays in browsers and VLC, not in QuickTime)'}.` : 'Not available in this browser.', caps && !caps.mp4],
                  ['webm', 'WebM (VP9 + Opus)', caps?.webm ? 'For the web. Smaller files.' : 'Not available in this browser.', caps && !caps.webm]].map(([f, title, note, off]) => (
                  <div key={f} className="card stack tight" style={{ padding: 12 }}>
                    <strong className="small">{title}</strong><span className="faint small">{note}</span>
                    <button className="btn sm" disabled={busyExport || off} onClick={() => exportRender(f)}><Icon name="download" size={14} /> Render {f.toUpperCase()}</button>
                  </div>
                ))}
                <div className="card stack tight" style={{ padding: 12 }}>
                  <strong className="small">Animated GIF</strong><span className="faint small">No sound. Up to 60 seconds.</span>
                  <div className="grid cols-2" style={{ gap: 6 }}>
                    <select className="input" value={exp.gifWidth} aria-label="GIF width" onChange={(e) => setExp({ ...exp, gifWidth: +e.target.value })}>{[320, 480, 640].map((w) => <option key={w} value={w}>{w}px wide</option>)}</select>
                    <select className="input" value={exp.gifFps} aria-label="GIF frame rate" onChange={(e) => setExp({ ...exp, gifFps: +e.target.value })}>{[8, 12, 15].map((f) => <option key={f} value={f}>{f} fps</option>)}</select>
                  </div>
                  <button className="btn sm" disabled={busyExport} onClick={() => exportRender('gif')}><Icon name="download" size={14} /> Render GIF</button>
                </div>
                {exporting && typeof exporting === 'object' && (
                  <div className="card stack tight" style={{ padding: 12 }} data-testid="export-progress">
                    <span className="small">{exporting.format.toUpperCase()}: {exporting.label}</span>
                    <progress max={1} value={exporting.p} style={{ width: '100%' }} />
                    <button className="btn sm ghost" onClick={() => abort.current?.abort()}>Cancel</button>
                  </div>
                )}
                <div className="row wrap" style={{ gap: 6 }}>
                  <button className="btn sm ghost" disabled={busyExport || !doc.scenes.length} onClick={() => exportServer('storyboard')}>Storyboard ZIP</button>
                  <button className="btn sm ghost" disabled={busyExport || !doc.texts.length} onClick={() => exportServer('srt')}>Captions (SRT)</button>
                  <button className="btn sm ghost" disabled={busyExport} onClick={() => exportServer('json')}>Editable JSON</button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {picker && (
        <AssetPicker title={picker.for === 'audio' ? 'Choose music or sound' : 'Choose an image or video'} projectId={asset.projectId}
          types={picker.for === 'audio' ? ['music', 'audio'] : undefined}
          onClose={() => setPicker(null)}
          onPick={([x]) => { if (picker.for === 'clip') addClip(x); else if (picker.for === 'audio') addAudio(x); else pickForScene(picker.id, x); setPicker(null); if (picker.for !== 'scene') setPanel('inspect'); }} />
      )}
      {versionNote !== null && (
        <Modal title="Save a version" onClose={() => setVersionNote(null)} footer={<><button className="btn ghost" onClick={() => setVersionNote(null)}>Cancel</button><button className="btn primary" disabled={saving} onClick={() => save(true, versionNote.trim() || 'Saved version')}>Save version</button></>}>
          <Field label="What changed?" hint="Shown in the version history."><input className="input" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} placeholder="Tighter opening, new music" onKeyDown={(e) => e.key === 'Enter' && save(true, versionNote.trim() || 'Saved version')} /></Field>
        </Modal>
      )}
      {showVersions && (
        <Modal title="Version history" onClose={() => setShowVersions(false)}>
          <p className="muted small">Saving, generating and restoring each add a version. Nothing is overwritten.</p>
          {asset.versions.map((v) => (
            <div key={v.id} className="row" style={{ borderBottom: '1px solid var(--border)', padding: '8px 0' }}>
              <span style={{ flex: 1 }}><strong>v{v.versionNumber}</strong> <span className="faint small">{v.changes} · {v.source?.scenes?.length ?? 0} scenes · {v.source?.clips?.length ?? 0} clips · {fmtDate(v.createdAt)}</span></span>
              {v.versionNumber === asset.currentVersion ? <span className="pill">Current</span> : <button className="btn sm" onClick={() => { setShowVersions(false); restore(v.versionNumber); }}>Restore</button>}
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}

function VideoList() {
  const { projectId, project, toast } = useApp();
  const navigate = useNavigate();
  const [videos, setVideos] = useState(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', aspect: '16:9', template: 'blank', brief: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/videos', { projectId }).then(setVideos).catch((e) => toast(e.message, 'error')); }, [projectId, toast]);
  const create = async () => {
    setBusy(true);
    try {
      const v = await api.post('/videos', { projectId, name: form.name.trim(), video: newVideo({ aspect: form.aspect, template: form.template, brief: form.brief }) });
      navigate(`/studio/video/${v.id}`);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const remove = async (a) => {
    if (!window.confirm(`Delete "${a.name}"? Its renders stay in the library.`)) return;
    try { await api.del(`/assets/${a.id}`); setVideos((x) => x.filter((y) => y.id !== a.id)); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Video Studio</h1><p className="muted">Plan with storyboards, edit on a timeline with transitions, text animation, music and voiceover, and export MP4, WebM and GIF for {project?.name}.</p></div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> New video</button>
      </div>
      {!videos ? <Spinner /> : videos.length ? (
        <div className="grid auto-lg">
          {videos.map((a) => (
            <div key={a.id} className="card stack tight">
              <Link to={`/studio/video/${a.id}`} className="row" style={{ gap: 10 }}><span className="music-badge"><Icon name="video" size={20} /></span><strong>{a.name}</strong></Link>
              <span className="faint small">{ASPECTS[a.metadata?.aspect]?.label ?? 'Video'} · {fmtShort(a.metadata?.seconds ?? 0)} · {a.metadata?.scenes ?? 0} scenes · {a.metadata?.clips ?? 0} clips · v{a.currentVersion} · {fmtDate(a.updatedAt)}</span>
              <div className="row" style={{ gap: 4 }}>{a.metadata?.renderAssetId && <span className="pill ok small">Render in library</span>}<button className="btn ghost xs" onClick={() => remove(a)} title="Delete"><Icon name="trash" size={14} /></button></div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty"><Icon name="video" size={28} /><h2>No videos yet</h2><p className="muted">Start from a storyboard template or a blank timeline.</p><button className="btn primary" onClick={() => setCreating(true)}>New video</button></div>
      )}
      {creating && (
        <Modal title="New video" onClose={() => setCreating(false)} footer={<><button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button><button className="btn primary" disabled={!form.name.trim() || busy} onClick={create}>{busy ? <Spinner /> : null}Create video</button></>}>
          <div className="stack">
            <Field label="Video name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Launch teaser" /></Field>
            <Field label="Format"><select className="input" value={form.aspect} onChange={(e) => setForm({ ...form, aspect: e.target.value })}>{Object.entries(ASPECTS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></Field>
            <div className="row wrap" style={{ gap: 6 }}>{[['blank', 'Blank timeline'], ['promo', 'Product promo storyboard'], ['social', 'Social clip storyboard']].map(([k, l]) => <button key={k} type="button" className={`chip ${form.template === k ? 'on' : ''}`} onClick={() => setForm({ ...form, template: k })}>{l}</button>)}</div>
            <Field label="Brief (optional)"><textarea className="input" value={form.brief} onChange={(e) => setForm({ ...form, brief: e.target.value })} placeholder="A 30-second teaser for the spring launch, upbeat, ending on the logo" /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function VideoStudio() {
  const { videoId } = useParams();
  const { projectId, catalog } = useApp();
  if (!catalog) return <div className="page"><Spinner /></div>;
  if (videoId) return <VideoEditor videoId={videoId} />;
  if (!projectId) return <NeedProject workspace="video" title="Video Studio" />;
  return <VideoList key={projectId} />;
}
