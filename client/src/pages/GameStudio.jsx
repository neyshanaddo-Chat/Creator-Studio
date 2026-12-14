import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api, fmtDate, downloadUrl, pollGeneration } from '../lib/api.js';
import { useApp } from '../lib/store.jsx';
import { useHistory } from '../lib/useHistory.js';
import { Spinner, Field, Modal, ErrorNote, AssetPicker } from '../components/ui.jsx';
import { ProviderSelect, GenerationStatus } from '../components/GenerateControls.jsx';
import NeedProject from '../components/NeedProject.jsx';
import {
  TILES, GENRES, TARGETS, THEMES, MATERIALS, SYSTEMS, SCRIPT_KINDS, TEMPLATES, LIMITS, ROBLOX_DEFAULTS,
  sanitizeGame, newGame, gameChecks, levelChecks, reachable, jumpReach, setTile, resizeRows, blankRows, luauCheck, sanitizeScript, uid,
} from '../../../shared/game.js';
import { runGame, createSim, stepSim, drawSim, solveLevel, BOT_INPUTS } from '../../../shared/gameRuntime.js';
import { buildParts, systemScripts } from '../../../shared/roblox.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const isTyping = (el) => el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
const PALETTE = ['#', '=', '^', 'o', 'S', 'C', 'G', 'E', 'J', '.'];

/** Draws one editor tile. */
function drawTile(ctx, ch, x, y, s, th) {
  const px = x * s, py = y * s;
  if (ch === '#' || ch === '=') {
    ctx.fillStyle = ch === '#' ? th.ground : th.block; ctx.fillRect(px, py, s, s);
    ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.strokeRect(px + 0.5, py + 0.5, s - 1, s - 1);
  } else if (ch === '^') {
    ctx.fillStyle = th.hazard; ctx.beginPath();
    for (let k = 0; k < 3; k++) { ctx.moveTo(px + (k * s) / 3, py + s); ctx.lineTo(px + ((k + 0.5) * s) / 3, py + s * 0.3); ctx.lineTo(px + ((k + 1) * s) / 3, py + s); }
    ctx.fill();
  } else if (ch === 'o') { ctx.fillStyle = th.coin; ctx.beginPath(); ctx.arc(px + s / 2, py + s / 2, s * 0.3, 0, Math.PI * 2); ctx.fill(); }
  else if (ch === 'E') { ctx.fillStyle = th.enemy; ctx.fillRect(px + s * 0.15, py + s * 0.25, s * 0.7, s * 0.75); ctx.fillStyle = '#fff'; ctx.fillRect(px + s * 0.5, py + s * 0.4, s * 0.2, s * 0.18); }
  else if (ch === 'J') { ctx.fillStyle = th.accent; ctx.fillRect(px + s * 0.1, py + s * 0.72, s * 0.8, s * 0.28); }
  else if (ch === 'S' || ch === 'C' || ch === 'G') {
    ctx.fillStyle = ch === 'S' ? '#1f6feb' : th.accent; ctx.fillRect(px + s * 0.2, py + s * 0.1, s * 0.08, s * 0.9);
    ctx.beginPath(); ctx.moveTo(px + s * 0.28, py + s * 0.1); ctx.lineTo(px + s * 0.85, py + s * 0.3); ctx.lineTo(px + s * 0.28, py + s * 0.5); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.round(s * 0.32)}px system-ui`; ctx.fillText(ch, px + s * 0.36, py + s * 0.42);
  }
}

function TileSwatch({ ch, theme }) {
  const ref = useRef(null);
  useEffect(() => { const c = ref.current; const ctx = c.getContext('2d'); ctx.clearRect(0, 0, 28, 28); ctx.fillStyle = theme.sky; ctx.fillRect(0, 0, 28, 28); drawTile(ctx, ch, 0, 0, 28, theme); }, [ch, theme]);
  return <canvas ref={ref} width={28} height={28} className="gm-swatch" aria-hidden />;
}

/** Paintable tile grid. Left button paints, right button (or the eraser) clears. */
function LevelCanvas({ level, theme, zoom, tool, onPaint, onStroke, overlay, path }) {
  const ref = useRef(null);
  const painting = useRef(null);
  const W = level.rows[0].length, H = level.rows.length, s = zoom;
  useEffect(() => {
    const c = ref.current;
    const dpr = window.devicePixelRatio || 1;
    c.width = W * s * dpr; c.height = H * s * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = theme.sky; ctx.fillRect(0, 0, W * s, H * s);
    if (overlay) { ctx.fillStyle = 'rgba(52,199,89,.28)'; for (const k of overlay) { const [x, y] = k.split(',').map(Number); ctx.fillRect(x * s, (y - 1) * s, s, s * 2); } }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) drawTile(ctx, level.rows[y][x], x, y, s, theme);
    ctx.strokeStyle = 'rgba(0,0,0,.07)'; ctx.lineWidth = 1;
    for (let x = 0; x <= W; x++) { ctx.beginPath(); ctx.moveTo(x * s + 0.5, 0); ctx.lineTo(x * s + 0.5, H * s); ctx.stroke(); }
    for (let y = 0; y <= H; y++) { ctx.beginPath(); ctx.moveTo(0, y * s + 0.5); ctx.lineTo(W * s, y * s + 0.5); ctx.stroke(); }
    if (path?.length) {
      ctx.strokeStyle = '#ff2d95'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 4]); ctx.beginPath();
      path.forEach((p, i) => { const X = (p.x / 4) * s, Y = (p.y / 4) * s; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
      ctx.stroke(); ctx.setLineDash([]);
    }
  }, [level, theme, s, overlay, path, W, H]);
  const cell = (e) => { const r = ref.current.getBoundingClientRect(); return { x: Math.floor((e.clientX - r.left) / s), y: Math.floor((e.clientY - r.top) / s) }; };
  const paint = (e) => { const { x, y } = cell(e); const ch = painting.current; if (x >= 0 && y >= 0 && x < W && y < H && level.rows[y][x] !== ch) onPaint(x, y, ch); };
  return (
    <canvas ref={ref} className="gm-canvas" style={{ width: W * s, height: H * s }} data-testid="level-canvas" aria-label={`Level grid, ${W} by ${H} tiles`}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); painting.current = e.button === 2 ? '.' : tool; onStroke(); paint(e); }}
      onPointerMove={(e) => { if (painting.current !== null) paint(e); }}
      onPointerUp={() => { painting.current = null; }} onPointerCancel={() => { painting.current = null; }} />
  );
}

/** The play test: runs the shared runtime; a bot route can be replayed exactly. */
function PlayTest({ game, levelIndex, mode, replay, onDone }) {
  const ref = useRef(null);
  const runner = useRef(null);
  const [status, setStatus] = useState('');
  useEffect(() => {
    const canvas = ref.current;
    if (replay) {
      const sim = createSim(game, levelIndex, { mode: 'roblox' });
      let tick = 0, raf = 0, last = 0, acc = 0;
      const ctx = canvas.getContext('2d');
      const frame = (t) => {
        acc += last ? Math.min(0.1, (t - last) / 1000) : 0; last = t;
        while (acc >= 1 / 120 && sim.state === 'playing') { stepSim(sim, 1 / 120, BOT_INPUTS[replay[Math.floor(tick / 15)]] ?? {}); tick++; acc -= 1 / 120; }
        const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
        if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawSim(ctx, sim, w, h);
        if (sim.state === 'playing') raf = requestAnimationFrame(frame); else { setStatus(sim.state === 'dead' ? 'The replay failed.' : 'The bot reached the goal.'); onDone?.(); }
      };
      raf = requestAnimationFrame(frame);
      setStatus('Replaying the route the bot found…');
      return () => cancelAnimationFrame(raf);
    }
    runner.current = runGame(canvas, game, { startLevel: levelIndex, mode, onEvent: (e, sim) => {
      if (e.type === 'win') setStatus(`Finished in ${sim.time.toFixed(1)}s with ${sim.coins} coins and ${sim.deaths} resets.`);
      if (e.type === 'gameover') setStatus('Game over. Press R to restart.');
    } });
    setStatus('');
    canvas.focus();
    return () => runner.current?.stop();
  }, [game, levelIndex, mode, replay]);
  const hold = (k) => ({
    onPointerDown: (e) => { e.preventDefault(); if (runner.current) runner.current.input[k] = true; },
    onPointerUp: () => { if (runner.current) runner.current.input[k] = false; },
    onPointerLeave: () => { if (runner.current) runner.current.input[k] = false; },
  });
  return (
    <div className="stack tight">
      <div className="gm-play">
        <canvas ref={ref} tabIndex={0} data-testid="play-canvas" aria-label="Play test. Arrow keys or WASD to move, Space to jump, R to restart." />
        {!replay && <div className="gm-pad"><button className="btn" {...hold('left')} aria-label="Move left">◀</button><button className="btn" {...hold('right')} aria-label="Move right">▶</button><button className="btn" {...hold('jump')} aria-label="Jump">▲</button></div>}
      </div>
      <div className="row between wrap small">
        <span className="faint">{replay ? 'Bot replay' : 'Arrows or WASD to move, Space to jump, R to restart.'} Physics are Roblox units: 1 tile is 4 studs.</span>
        <span data-testid="play-status">{status}</span>
        {!replay && <button className="btn sm ghost" onClick={() => runner.current?.restart(levelIndex)}>Restart</button>}
      </div>
    </div>
  );
}

/** A 3/4 view of the Roblox map: every part drawn as a shaded box, viewed from the front right. */
function RobloxPreview({ game }) {
  const ref = useRef(null);
  const parts = useMemo(() => buildParts(game).filter((p) => p.transparency < 1), [game]);
  useEffect(() => {
    const c = ref.current;
    if (!parts.length) return;
    const P = (x, y, z) => [x - z * 0.55, -y + z * 0.35];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of parts) for (const dx of [-1, 1]) for (const dy of [-1, 1]) for (const dz of [-1, 1]) {
      const [sx, sy] = P(p.position[0] + (dx * p.size[0]) / 2, p.position[1] + (dy * p.size[1]) / 2, p.position[2] + (dz * p.size[2]) / 2);
      minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
    }
    const w = c.clientWidth || 900, dpr = window.devicePixelRatio || 1;
    const k = Math.min((w - 20) / (maxX - minX), 240 / (maxY - minY));
    const h = Math.max(120, Math.round((maxY - minY) * k + 20));
    c.style.height = `${h}px`;
    c.width = w * dpr; c.height = h * dpr;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = game.theme.sky; ctx.fillRect(0, 0, w, h);
    const tx = (pt) => [10 + (pt[0] - minX) * k, 10 + (pt[1] - minY) * k];
    const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); return `rgb(${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * f)).join(',')})`; };
    const sorted = [...parts].sort((a, b) => (a.position[1] - a.size[1] / 2) - (b.position[1] - b.size[1] / 2) || a.position[0] - b.position[0]);
    for (const p of sorted) {
      const [x, y, z] = p.position, [sx, sy, sz] = p.size;
      const x0 = x - sx / 2, x1 = x + sx / 2, y0 = y - sy / 2, y1 = y + sy / 2, z0 = z - sz / 2, z1 = z + sz / 2;
      const face = (pts, col) => { ctx.beginPath(); pts.map((q) => tx(P(...q))).forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b))); ctx.closePath(); ctx.globalAlpha = 1 - (p.transparency || 0); ctx.fillStyle = col; ctx.fill(); };
      face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], shade(p.color, 1));
      face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], shade(p.color, 0.82));
      face([[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]], shade(p.color, 0.62));
      ctx.globalAlpha = 1;
    }
  }, [parts, game.theme.sky]);
  return <canvas ref={ref} className="gm-preview3d" aria-label={`Roblox map preview, ${parts.length} visible parts`} data-testid="roblox-preview" />;
}

function ScriptView({ s, onChange, onRemove, readOnly }) {
  const [open, setOpen] = useState(!readOnly && !s.source);
  const check = useMemo(() => luauCheck(s.source), [s.source]);
  return (
    <div className="card stack tight gm-script" data-testid="script">
      <div className="row between wrap" style={{ gap: 6 }}>
        <div className="row" style={{ gap: 6 }}>
          <Icon name="code" size={16} />
          {readOnly ? <strong>{s.name}</strong> : <input className="input" style={{ width: 180 }} value={s.name} aria-label="Script name" onChange={(e) => onChange({ name: e.target.value })} />}
          {readOnly ? <span className="pill small">{SCRIPT_KINDS[s.kind]}</span> : <select className="input" style={{ width: 'auto' }} value={s.kind} aria-label="Script kind" onChange={(e) => onChange({ kind: e.target.value })}>{Object.entries(SCRIPT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
          <span className={`pill small ${check.ok ? 'ok' : 'danger'}`} title={check.errors.join(' ')}>{check.ok ? 'Syntax OK' : check.errors[0]}</span>
        </div>
        <div className="row" style={{ gap: 4 }}>
          {!readOnly && <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={s.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} /> On</label>}
          <button className="btn sm ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide' : readOnly ? 'View' : 'Edit'}</button>
          {!readOnly && <button className="btn sm ghost icon-only" onClick={onRemove} aria-label={`Remove ${s.name}`}><Icon name="trash" size={14} /></button>}
        </div>
      </div>
      {s.description && <span className="small faint">{s.description}</span>}
      {open && <textarea className="input gm-code" spellCheck={false} readOnly={readOnly} value={s.source} aria-label={`${s.name} source`} onChange={(e) => onChange({ source: e.target.value })} rows={Math.min(28, s.source.split('\n').length + 2)} />}
    </div>
  );
}

function GameEditor({ gameId }) {
  const { toast } = useApp();
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState('');
  const [savedJson, setSavedJson] = useState('');
  const [tab, setTab] = useState('levels');
  const [li, setLi] = useState(0);
  const [tool, setTool] = useState('#');
  const [zoom, setZoom] = useState(22);
  const [showReach, setShowReach] = useState(false);
  const [solve, setSolve] = useState(null);
  const [playKey, setPlayKey] = useState(0);
  const [replay, setReplay] = useState(null);
  const stroke = useRef(0);
  const [showVersions, setShowVersions] = useState(false);
  const [versionNote, setVersionNote] = useState(null);
  const [saving, setSaving] = useState(false);
  const [gen, setGen] = useState(null);
  const [busy, setBusy] = useState(null);
  const [picker, setPicker] = useState(false);
  const [ai, setAi] = useState({ brief: '', levels: 2, level: '', script: '', scriptKind: 'server', icon: '', provider: {} });
  const { doc, commit, undo, redo, reset, canUndo, canRedo } = useHistory(null);

  const loadAsset = useCallback((a) => {
    const g = sanitizeGame(a.current.source);
    setAsset(a); setName(a.name); reset(g); setSavedJson(JSON.stringify(g));
  }, [reset]);
  useEffect(() => { api.get(`/games/${gameId}`).then(loadAsset).catch(setError); }, [gameId, loadAsset]);

  const setDoc = (fn, key) => commit((d) => sanitizeGame(fn(clone(d)) ?? d), key);
  const dirty = doc && (JSON.stringify(doc) !== savedJson || name !== asset?.name);
  const level = doc?.levels[Math.min(li, (doc?.levels.length ?? 1) - 1)];
  const checks = useMemo(() => (doc ? gameChecks(doc) : []), [doc]);
  const reach = useMemo(() => (doc && level && showReach ? reachable(level.rows, doc.physics).seen : null), [doc, level, showReach]);
  const playGame = useMemo(() => doc, [playKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSolve(null); }, [level?.rows, doc?.physics]);

  const save = async (asVersion, note) => {
    if (!doc || saving) return null;
    setSaving(true);
    try {
      const a = await api.put(`/games/${asset.id}`, { game: doc, name: name.trim() || asset.name, changes: note || (asVersion ? 'Saved version' : 'Saved') });
      setAsset(a); setSavedJson(JSON.stringify(doc)); setVersionNote(null);
      toast(`Saved as version ${a.currentVersion}`, 'ok');
      return a;
    } catch (e) { toast(e.message, 'error'); return null; } finally { setSaving(false); }
  };
  const restore = async (n) => {
    try { await api.post(`/assets/${asset.id}/versions/${n}/restore`); loadAsset(await api.get(`/games/${asset.id}`)); toast(`Restored version ${n}`, 'ok'); } catch (e) { toast(e.message, 'error'); }
  };
  useEffect(() => {
    const onKey = (e) => {
      if (!doc || isTyping(document.activeElement) || document.querySelector('.modal-back')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(false); }
      else if (tab === 'levels' && !mod) { const i = '1234567890'.indexOf(e.key); if (i >= 0 && PALETTE[i]) setTool(PALETTE[i]); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    const h = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const generate = async (body, what, done) => {
    setBusy(what);
    try {
      if (dirty && !(await save(false, 'Saved before generating'))) return;
      const g = await api.post(`/games/${asset.id}/generate`, { ...body, ...ai.provider });
      setGen(g);
      if (g.status === 'failed') return;
      const fin = await pollGeneration(g.id, setGen);
      if (fin.status === 'completed') { const a = await api.get(`/games/${asset.id}`); loadAsset(a); toast(done, 'ok'); return a; }
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
    return null;
  };
  const exportServer = async (format) => {
    setBusy(`export-${format}`);
    try {
      if (dirty && !(await save(false, 'Saved before export'))) return;
      const r = await api.post(`/games/${asset.id}/export`, { format });
      downloadUrl(r.downloadUrl, r.name);
      toast(`Exported ${r.name}`, 'ok');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  const runSolve = () => {
    setSolve({ running: true });
    setTimeout(() => {
      const t0 = performance.now();
      const r = solveLevel(doc, li);
      // Trace the route for the overlay.
      let path = null;
      if (r.solved) {
        const sim = createSim(doc, li, { mode: 'roblox' });
        path = [{ x: sim.player.x + 1, y: sim.player.y + 2.5 }];
        for (const a of r.actions) { stepSim(sim, r.step, BOT_INPUTS[a]); path.push({ x: sim.player.x + 1, y: sim.player.y + 2.5 }); }
      }
      setSolve({ ...r, path, ms: Math.round(performance.now() - t0) });
    }, 30);
  };

  if (error) return <div className="page"><ErrorNote error={error} /><Link className="btn" to="/studio/game">Back to games</Link></div>;
  if (!doc) return <div className="page"><Spinner /></div>;
  const reachInfo = jumpReach(doc.physics);
  const setLevel = (fn, key) => setDoc((g) => { fn(g.levels[li]); return g; }, key);
  const scripts = systemScripts(doc);
  const errors = checks.filter((c) => c.severity === 'error');

  return (
    <div className="page design-page" style={{ maxWidth: 1680 }}>
      <div className="design-bar card">
        <Link className="btn ghost sm" to="/studio/game" onClick={(e) => { if (dirty && !window.confirm('Leave without saving your changes?')) e.preventDefault(); }}><Icon name="chevron" size={14} className="flip" /> Games</Link>
        <input className="input design-name" style={{ maxWidth: 220 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="Game name" />
        <div className="tabs" role="tablist" style={{ margin: 0, border: 0 }}>
          {[['design', 'Design'], ['levels', `Levels (${doc.levels.length})`], ['play', 'Play test'], ...(doc.target === 'roblox' ? [['roblox', 'Roblox']] : []), ['export', 'Export']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => { setTab(k); setReplay(null); if (k === 'play') setPlayKey((n) => n + 1); }}>{l}</button>)}
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost icon-only" onClick={undo} disabled={!canUndo} aria-label="Undo"><Icon name="undo" size={16} /></button>
          <button className="btn sm ghost icon-only" onClick={redo} disabled={!canRedo} aria-label="Redo"><Icon name="redo" size={16} /></button>
        </div>
        <div style={{ flex: 1 }} />
        <span className="pill small">{TARGETS[doc.target]}</span>
        {dirty && <span className="pill warn">Unsaved</span>}
        <button className="btn sm" onClick={() => setShowVersions(true)}><Icon name="history" size={14} /> Versions</button>
        <button className="btn sm" onClick={() => save(false)} disabled={saving || !dirty}>Save</button>
        <button className="btn sm primary" onClick={() => setVersionNote('')} disabled={saving}>Save version</button>
      </div>

      {gen && ['pending', 'processing', 'failed'].includes(gen.status) && <div style={{ marginBottom: 12 }}><GenerationStatus g={gen} /></div>}

      {tab === 'design' && (
        <div className="gm-two">
          <div className="card stack">
            <div className="panel-title">Game</div>
            <div className="grid cols-2">
              <Field label="Title"><input className="input" value={doc.title} onChange={(e) => { const v = e.target.value; setDoc((g) => { g.title = v; return g; }, 'title'); }} placeholder="Lava Leap Obby" /></Field>
              <Field label="Platform"><select className="input" value={doc.target} onChange={(e) => { const v = e.target.value; setDoc((g) => { g.target = v; return g; }); }}>{Object.entries(TARGETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            </div>
            <Field label="Pitch"><textarea className="input" value={doc.pitch} onChange={(e) => { const v = e.target.value; setDoc((g) => { g.pitch = v; return g; }, 'pitch'); }} placeholder="Two sentences a player would read on the game page." /></Field>
            <Field label="Genre"><select className="input" value={doc.genre} onChange={(e) => { const v = e.target.value; setDoc((g) => { g.genre = v; return g; }); }}>{Object.entries(GENRES).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select></Field>
            <span className="small faint">{GENRES[doc.genre].description}</span>
            {[['coreLoop', 'Core loop'], ['controls', 'Controls'], ['winCondition', 'Win condition'], ['loseCondition', 'Lose condition'], ['audience', 'Audience'], ['progression', 'Progression'], ['notes', 'Notes']].map(([k, l]) => (
              <Field key={k} label={l}><textarea className="input" value={doc.design[k]} style={{ minHeight: k === 'notes' ? 100 : 54 }} onChange={(e) => { const v = e.target.value; setDoc((g) => { g.design[k] = v; return g; }, k); }} /></Field>
            ))}
          </div>
          <div className="stack">
            <div className="card stack">
              <div className="panel-title"><Icon name="sparkle" size={14} /> Design from a brief</div>
              <Field label="Brief"><textarea className="input" value={ai.brief} aria-label="Game brief" onChange={(e) => setAi({ ...ai, brief: e.target.value })} placeholder="A candy-land obby for younger players with gentle jumps, lots of coins and a final tower climb." /></Field>
              <div className="row" style={{ gap: 8, alignItems: 'end' }}>
                <Field label="Levels"><select className="input" value={ai.levels} onChange={(e) => setAi({ ...ai, levels: +e.target.value })}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
                <button className="btn primary" disabled={!!busy || ai.brief.trim().length < 8} onClick={() => generate({ kind: 'design', brief: ai.brief, levels: ai.levels }, 'design', 'Design and levels added')}>{busy === 'design' ? <Spinner /> : <Icon name="sparkle" size={14} />} Design game</button>
              </div>
              <span className="small faint">Fills empty design fields and adds levels. Levels must pass validation (tiles, one spawn, a goal) or nothing changes.</span>
              <details className="adv"><summary>Provider</summary><div style={{ paddingTop: 6 }}><ProviderSelect task="text" value={ai.provider} onChange={(v) => setAi({ ...ai, provider: v })} /></div></details>
            </div>
            <div className="card stack">
              <div className="panel-title">Look</div>
              <Field label="Theme"><select className="input" value={doc.theme.preset} onChange={(e) => { const v = e.target.value; setDoc((g) => { g.theme = { preset: v }; return g; }); }}>{Object.entries(THEMES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select></Field>
              <div className="gm-colors">
                {['sky', 'ground', 'block', 'hazard', 'coin', 'accent', 'enemy'].map((k) => (
                  <label key={k} className="field small">{k[0].toUpperCase() + k.slice(1)}<input type="color" value={doc.theme[k]} onChange={(e) => { const v = e.target.value; setDoc((g) => { g.theme[k] = v; return g; }, `c-${k}`); }} /></label>
                ))}
              </div>
            </div>
            <div className="card stack">
              <div className="panel-title">Physics</div>
              <div className="grid cols-2">
                {[['gravity', 'Gravity (studs/s²)', 20, 600, 0.1], ['walkSpeed', 'Walk speed (studs/s)', 4, 100, 1], ['jumpPower', 'Jump power', 10, 200, 1], ['jumpPadPower', 'Jump pad power', 20, 300, 1], ['enemySpeed', 'Enemy speed', 1, 60, 1]].map(([k, l, min, max, step]) => (
                  <Field key={k} label={l}><input className="input" type="number" min={min} max={max} step={step} value={doc.physics[k]} onChange={(e) => { const v = e.target.value; setDoc((g) => { g.physics[k] = +v; return g; }, `p-${k}`); }} /></Field>
                ))}
              </div>
              <span className="small faint" data-testid="reach">A jump rises {reachInfo.heightStuds.toFixed(1)} studs ({reachInfo.up} tile{reachInfo.up === 1 ? '' : 's'}) and clears {reachInfo.gap}-tile gaps. Jump pads reach {reachInfo.padUp} tiles. Roblox defaults: gravity {ROBLOX_DEFAULTS.gravity}, walk speed {ROBLOX_DEFAULTS.walkSpeed}, jump power {ROBLOX_DEFAULTS.jumpPower}.</span>
              <button className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => setDoc((g) => { Object.assign(g.physics, ROBLOX_DEFAULTS); return g; })}>Use Roblox defaults</button>
            </div>
          </div>
        </div>
      )}

      {tab === 'levels' && level && (
        <div className="gm-levels">
          <div className="card stack gm-side">
            <div className="panel-title">Levels</div>
            {doc.levels.map((l, i) => (
              <div key={l.id} className={`gm-level-row ${i === li ? 'on' : ''}`}>
                <button className="linkish" onClick={() => setLi(i)} aria-current={i === li}>{i + 1}. {l.name}</button>
                <span className="faint small">{l.rows[0].length}×{l.rows.length}</span>
                <button className="btn xs ghost" disabled={i === 0} onClick={() => { setDoc((g) => { const [x] = g.levels.splice(i, 1); g.levels.splice(i - 1, 0, x); return g; }); setLi(i - 1); }} aria-label={`Move ${l.name} up`}>↑</button>
                <button className="btn xs ghost" disabled={doc.levels.length < 2} onClick={() => { if (window.confirm(`Delete ${l.name}?`)) { setDoc((g) => { g.levels.splice(i, 1); return g; }); setLi(Math.max(0, i - 1)); } }} aria-label={`Delete ${l.name}`}><Icon name="trash" size={12} /></button>
              </div>
            ))}
            <div className="row wrap" style={{ gap: 4 }}>
              <button className="btn sm" disabled={doc.levels.length >= LIMITS.levels} onClick={() => { setDoc((g) => { g.levels.push({ name: `Level ${g.levels.length + 1}`, rows: blankRows(48, 12) }); return g; }); setLi(doc.levels.length); }}><Icon name="plus" size={14} /> New level</button>
              <button className="btn sm ghost" disabled={doc.levels.length >= LIMITS.levels} onClick={() => { setDoc((g) => { g.levels.splice(li + 1, 0, { ...clone(g.levels[li]), id: uid('lvl'), name: `${g.levels[li].name} copy` }); return g; }); setLi(li + 1); }}><Icon name="copy" size={14} /> Duplicate</button>
            </div>
            <div className="panel-title" style={{ marginTop: 8 }}>Tiles</div>
            <div className="gm-palette" role="radiogroup" aria-label="Tile">
              {PALETTE.map((ch, i) => (
                <button key={ch} role="radio" aria-checked={tool === ch} className={`gm-tile ${tool === ch ? 'on' : ''}`} onClick={() => setTool(ch)} title={`${TILES[ch].name} (key ${(i + 1) % 10})`}>
                  <TileSwatch ch={ch} theme={doc.theme} /><span className="small">{ch === '.' ? 'Eraser' : TILES[ch].name}</span>
                </button>
              ))}
            </div>
            <span className="small faint">Drag to paint, right-click to erase. Number keys pick tiles.</span>
            <div className="panel-title" style={{ marginTop: 8 }}><Icon name="sparkle" size={14} /> New level with AI</div>
            <textarea className="input" value={ai.level} aria-label="Level idea" onChange={(e) => setAi({ ...ai, level: e.target.value })} placeholder="A tower climb with jump pads and two enemies guarding the top." />
            <button className="btn sm" disabled={!!busy || ai.level.trim().length < 8 || doc.levels.length >= LIMITS.levels} onClick={async () => { const a = await generate({ kind: 'level', brief: ai.level }, 'level', 'Level added'); if (a) setLi(sanitizeGame(a.current.source).levels.length - 1); }}>{busy === 'level' ? <Spinner /> : null}Draw level</button>
          </div>
          <div className="stack" style={{ minWidth: 0 }}>
            <div className="card row wrap" style={{ gap: 8 }}>
              <input className="input" style={{ width: 220 }} value={level.name} aria-label="Level name" onChange={(e) => { const v = e.target.value; setLevel((l) => { l.name = v; }, 'lname'); }} />
              <label className="row small" style={{ gap: 4 }}>Width <input className="input" type="number" style={{ width: 70 }} min={LIMITS.minW} max={LIMITS.maxW} value={level.rows[0].length} aria-label="Width in tiles" onChange={(e) => { const v = +e.target.value; setLevel((l) => { l.rows = resizeRows(l.rows, v, l.rows.length); }, 'w'); }} /></label>
              <label className="row small" style={{ gap: 4 }}>Height <input className="input" type="number" style={{ width: 70 }} min={LIMITS.minH} max={LIMITS.maxH} value={level.rows.length} aria-label="Height in tiles" onChange={(e) => { const v = +e.target.value; setLevel((l) => { l.rows = resizeRows(l.rows, l.rows[0].length, v); }, 'h'); }} /></label>
              <label className="row small" style={{ gap: 4 }}>Zoom <input type="range" min={10} max={40} value={zoom} onChange={(e) => setZoom(+e.target.value)} aria-label="Zoom" /></label>
              <label className="row small" style={{ gap: 4 }}><input type="checkbox" checked={showReach} onChange={(e) => setShowReach(e.target.checked)} /> Show where players can stand</label>
              <div style={{ flex: 1 }} />
              <button className="btn sm" onClick={runSolve} disabled={solve?.running} data-testid="solve">{solve?.running ? <Spinner /> : <Icon name="check" size={14} />} Prove it's beatable</button>
              <button className="btn sm primary" onClick={() => { setTab('play'); setReplay(null); setPlayKey((n) => n + 1); }}><Icon name="arrow" size={14} /> Play this level</button>
            </div>
            {solve && !solve.running && (
              <div className={`notice ${solve.solved ? '' : 'warn'}`} data-testid="solve-result">
                <Icon name={solve.solved ? 'check' : 'alert'} />
                <div className="stack tight">
                  <strong>{solve.solved ? `Beatable: a bot finished it in ${solve.seconds.toFixed(1)} s of game time.` : `No route found. The bot got as far as column ${solve.furthestCol + 1} of ${level.rows[0].length}.`}</strong>
                  <span className="small muted">{solve.solved ? 'The pink line is its route. It uses the same physics as the play test and the Roblox settings.' : 'Look near that column for a jump that is too high or a gap that is too wide. The search is thorough but not exhaustive.'}</span>
                  {solve.solved && <button className="btn sm" style={{ justifySelf: 'start' }} onClick={() => { setReplay(solve.actions); setTab('play'); setPlayKey((n) => n + 1); }}>Watch the bot</button>}
                </div>
              </div>
            )}
            <div className="card gm-scroll"><LevelCanvas level={level} theme={doc.theme} zoom={zoom} tool={tool} overlay={reach} path={solve?.path}
              onStroke={() => { stroke.current++; }} onPaint={(x, y, ch) => setLevel((l) => { l.rows = setTile(l.rows, x, y, ch); }, `paint-${stroke.current}`)} /></div>
            {levelChecks(level, doc.physics).length > 0 && <ul className="mk-checks">{levelChecks(level, doc.physics).map((c, i) => <li key={i} className={c.severity === 'error' ? 'error' : 'warn'}>{c.message}</li>)}</ul>}
          </div>
        </div>
      )}

      {tab === 'play' && (
        <div className="stack">
          <div className="row wrap" style={{ gap: 8 }}>
            <Field label="Level"><select className="input" value={li} onChange={(e) => { setLi(+e.target.value); setReplay(null); setPlayKey((n) => n + 1); }}>{doc.levels.map((l, i) => <option key={l.id} value={i}>{i + 1}. {l.name}</option>)}</select></Field>
            {replay && <button className="btn sm" onClick={() => { setReplay(null); setPlayKey((n) => n + 1); }}>Play it yourself</button>}
          </div>
          {playGame?.levels[li] && <PlayTest key={`${playKey}-${li}`} game={playGame} levelIndex={li} mode={doc.target} replay={replay} />}
        </div>
      )}

      {tab === 'roblox' && (
        <div className="stack">
          <div className="card stack">
            <div className="row between wrap"><div className="panel-title">Roblox map</div><span className="small faint">{buildParts(doc).length} parts · levels side by side along X · 1 tile = 4 studs</span></div>
            <RobloxPreview game={doc} />
          </div>
          <div className="gm-two">
            <div className="card stack">
              <div className="panel-title">Game systems</div>
              {Object.entries(SYSTEMS).map(([k, s]) => (
                <label key={k} className="gm-system">
                  <input type="checkbox" checked={doc.roblox.systems[k]} onChange={(e) => { const v = e.target.checked; setDoc((g) => { g.roblox.systems[k] = v; return g; }); }} />
                  <span className="stack tight"><strong>{s.label}</strong><span className="small faint">{s.description}</span></span>
                </label>
              ))}
            </div>
            <div className="card stack">
              <div className="panel-title">Settings</div>
              <div className="grid cols-2">
                <Field label="Track depth (studs)"><input className="input" type="number" min={4} max={64} value={doc.roblox.depth} onChange={(e) => { const v = +e.target.value; setDoc((g) => { g.roblox.depth = v; return g; }, 'depth'); }} /></Field>
                <Field label="Coin value"><input className="input" type="number" min={1} max={1000} value={doc.roblox.coinValue} onChange={(e) => { const v = +e.target.value; setDoc((g) => { g.roblox.coinValue = v; return g; }, 'cv'); }} /></Field>
                <Field label="Coins come back after (s)" hint="0 = never"><input className="input" type="number" min={0} max={600} value={doc.roblox.coinRespawn} onChange={(e) => { const v = +e.target.value; setDoc((g) => { g.roblox.coinRespawn = v; return g; }, 'cr'); }} /></Field>
                <Field label="Respawn time (s)"><input className="input" type="number" min={0} max={30} step={0.5} value={doc.roblox.respawnTime} onChange={(e) => { const v = +e.target.value; setDoc((g) => { g.roblox.respawnTime = v; return g; }, 'rt'); }} /></Field>
                <Field label="Ground material"><select className="input" value={doc.theme.groundMaterial} onChange={(e) => { const v = e.target.value; setDoc((g) => { g.theme.groundMaterial = v; return g; }); }}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</select></Field>
                <Field label="Block material"><select className="input" value={doc.theme.blockMaterial} onChange={(e) => { const v = e.target.value; setDoc((g) => { g.theme.blockMaterial = v; return g; }); }}>{MATERIALS.map((m) => <option key={m}>{m}</option>)}</select></Field>
              </div>
              <div className="panel-title" style={{ marginTop: 6 }}>Game icon</div>
              <div className="row wrap" style={{ gap: 8 }}>
                {doc.roblox.iconAssetId ? <img className="gm-icon" src={`/api/assets/${doc.roblox.iconAssetId}/file`} alt="Game icon" /> : <span className="gm-icon empty"><Icon name="image" /></span>}
                <div className="stack tight" style={{ flex: 1, minWidth: 200 }}>
                  <input className="input" value={ai.icon} onChange={(e) => setAi({ ...ai, icon: e.target.value })} placeholder="Optional: what the icon shows" aria-label="Icon idea" />
                  <div className="row wrap" style={{ gap: 4 }}>
                    <button className="btn sm" disabled={!!busy} onClick={() => generate({ kind: 'icon', brief: ai.icon }, 'icon', 'Icon generated')}>{busy === 'icon' ? <Spinner /> : <Icon name="sparkle" size={14} />} Generate icon</button>
                    <button className="btn sm ghost" onClick={() => setPicker(true)}>Choose from library</button>
                    {doc.roblox.iconAssetId && <button className="btn sm ghost" onClick={() => setDoc((g) => { g.roblox.iconAssetId = null; return g; })}>Remove</button>}
                  </div>
                  <span className="small faint">Roblox experience icons are 512×512; upload it on the Creator Dashboard after publishing.</span>
                </div>
              </div>
            </div>
          </div>
          <div className="card stack">
            <div className="row between wrap"><div className="panel-title">Scripts</div><span className="small faint">Generated from the systems above, plus your own. All Luau.</span></div>
            {scripts.map((s) => <ScriptView key={s.name} s={s} readOnly />)}
            {doc.roblox.scripts.map((s, i) => (
              <ScriptView key={s.id} s={s} onRemove={() => setDoc((g) => { g.roblox.scripts.splice(i, 1); return g; })}
                onChange={(patch) => setDoc((g) => { Object.assign(g.roblox.scripts[i], patch); return g; }, `scr-${s.id}-${Object.keys(patch)[0]}`)} />
            ))}
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn sm" disabled={doc.roblox.scripts.length >= LIMITS.scripts} onClick={() => setDoc((g) => { g.roblox.scripts.push(sanitizeScript({ name: 'MyScript', kind: 'server', source: '-- Server script\nlocal Players = game:GetService("Players")\n\nPlayers.PlayerAdded:Connect(function(player)\n\tprint(player.Name .. " joined")\nend)\n' })); return g; })}><Icon name="plus" size={14} /> New script</button>
            </div>
            <div className="gm-ai-script">
              <div className="panel-title"><Icon name="sparkle" size={14} /> Write a script with AI</div>
              <textarea className="input" value={ai.script} aria-label="Script description" onChange={(e) => setAi({ ...ai, script: e.target.value })} placeholder="Give every player a speed boost for 5 seconds when they touch a checkpoint." />
              <div className="row wrap" style={{ gap: 6 }}>
                <select className="input" style={{ width: 'auto' }} value={ai.scriptKind} aria-label="AI script kind" onChange={(e) => setAi({ ...ai, scriptKind: e.target.value })}>{Object.entries(SCRIPT_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <button className="btn sm primary" disabled={!!busy || ai.script.trim().length < 8} onClick={() => generate({ kind: 'script', brief: ai.script, scriptKind: ai.scriptKind }, 'script', 'Script added')}>{busy === 'script' ? <Spinner /> : null}Write script</button>
              </div>
              <span className="small faint">The model is told which tags, attributes, stats and settings this place has. The script must pass the syntax check to be added; test it in Roblox Studio before publishing.</span>
            </div>
          </div>
        </div>
      )}

      {tab === 'export' && (
        <div className="gm-two">
          <div className="card stack">
            <div className="panel-title">Before you export</div>
            {checks.length ? <ul className="mk-checks">{checks.map((c, i) => <li key={i} className={c.severity === 'error' ? 'error' : c.severity === 'warning' ? 'warn' : 'info'}>{c.message}</li>)}</ul> : <p className="small"><Icon name="check" size={14} /> No problems found.</p>}
            {errors.length > 0 && <p className="small warn-text">Fix the errors above to export a build.</p>}
          </div>
          <div className="card stack">
            {doc.target === 'roblox' && (
              <>
                <div className="panel-title">Roblox</div>
                <button className="btn primary" disabled={!!busy || errors.length > 0} onClick={() => exportServer('rojo')}><Icon name="download" size={14} /> Roblox project (.zip)</button>
                <span className="small faint">A Rojo 7 project (default.project.json, Luau scripts, the map as .model.json) plus a ready-built .rbxlx place, the game design document and the icon.</span>
                <button className="btn" disabled={!!busy || errors.length > 0} onClick={() => exportServer('rbxlx')}><Icon name="download" size={14} /> Place file (.rbxlx)</button>
                <span className="small faint">Open it in Roblox Studio with File &gt; Open from File, press Play, then publish.</span>
              </>
            )}
            <div className="panel-title">Web</div>
            <button className={`btn ${doc.target === 'web' ? 'primary' : ''}`} disabled={!!busy || errors.length > 0} onClick={() => exportServer('web')}><Icon name="download" size={14} /> Playable web game (.zip)</button>
            <span className="small faint">One index.html that runs anywhere, with keyboard and touch controls.</span>
            <button className="btn" disabled={!!busy} onClick={() => exportServer('json')}><Icon name="download" size={14} /> Editable JSON</button>
          </div>
        </div>
      )}

      {picker && (
        <AssetPicker title="Choose the game icon" projectId={asset.projectId} types={['icon', 'image', 'illustration', 'logo']} onClose={() => setPicker(false)}
          onPick={([x]) => { if (!(x.current?.file?.mime ?? '').startsWith('image/')) { toast('Choose an image.', 'error'); return; } setDoc((g) => { g.roblox.iconAssetId = x.id; return g; }); setPicker(false); }} />
      )}
      {versionNote !== null && (
        <Modal title="Save a version" onClose={() => setVersionNote(null)} footer={<><button className="btn ghost" onClick={() => setVersionNote(null)}>Cancel</button><button className="btn primary" disabled={saving} onClick={() => save(true, versionNote.trim() || 'Saved version')}>Save version</button></>}>
          <Field label="What changed?" hint="Shown in the version history."><input className="input" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} placeholder="Harder second stage" onKeyDown={(e) => e.key === 'Enter' && save(true, versionNote.trim() || 'Saved version')} /></Field>
        </Modal>
      )}
      {showVersions && (
        <Modal title="Version history" onClose={() => setShowVersions(false)}>
          {asset.versions.map((v) => (
            <div key={v.id} className="row" style={{ borderBottom: '1px solid var(--border)', padding: '8px 0' }}>
              <span style={{ flex: 1 }}><strong>v{v.versionNumber}</strong> <span className="faint small">{v.changes} · {v.source?.levels?.length ?? 0} levels · {fmtDate(v.createdAt)}</span></span>
              {v.versionNumber === asset.currentVersion ? <span className="pill">Current</span> : <button className="btn sm" onClick={() => { setShowVersions(false); restore(v.versionNumber); }}>Restore</button>}
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}

function GameList() {
  const { projectId, project, toast } = useApp();
  const navigate = useNavigate();
  const [list, setList] = useState(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', template: 'roblox-obby' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/games', { projectId }).then(setList).catch((e) => toast(e.message, 'error')); }, [projectId, toast]);
  const create = async () => {
    setBusy(true);
    try {
      const a = await api.post('/games', { projectId, name: form.name.trim(), game: newGame(form.template) });
      navigate(`/studio/game/${a.id}`);
    } catch (e) { toast(e.message, 'error'); setBusy(false); }
  };
  const remove = async (a) => {
    if (!window.confirm(`Delete "${a.name}"?`)) return;
    try { await api.del(`/assets/${a.id}`); setList((x) => x.filter((y) => y.id !== a.id)); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Game Studio</h1><p className="muted">Design games, draw levels, play test them in the browser, and build Roblox experiences with ready-made game systems and Luau scripts for {project?.name}.</p></div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" /> New game</button>
      </div>
      {!list ? <Spinner /> : list.length ? (
        <div className="grid auto-lg">
          {list.map((a) => (
            <div key={a.id} className="card stack tight">
              <Link to={`/studio/game/${a.id}`} className="row" style={{ gap: 10 }}><span className="music-badge"><Icon name="game" size={20} /></span><strong>{a.name}</strong></Link>
              <span className="faint small">{TARGETS[a.metadata?.target] ?? 'Game'} · {GENRES[a.metadata?.genre]?.name ?? ''} · {a.metadata?.levels ?? 0} levels · {a.metadata?.coins ?? 0} coins · v{a.currentVersion} · {fmtDate(a.updatedAt)}</span>
              <div className="row" style={{ gap: 4 }}><button className="btn ghost xs" onClick={() => remove(a)} aria-label={`Delete ${a.name}`}><Icon name="trash" size={14} /></button></div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty"><Icon name="game" size={28} /><h2>No games yet</h2><p className="muted">Start from a Roblox obby, a coin run, a web platformer or a blank level.</p><button className="btn primary" onClick={() => setCreating(true)}>New game</button></div>
      )}
      {creating && (
        <Modal title="New game" wide onClose={() => setCreating(false)} footer={<><button className="btn ghost" onClick={() => setCreating(false)}>Cancel</button><button className="btn primary" disabled={!form.name.trim() || busy} onClick={create}>{busy ? <Spinner /> : null}Create game</button></>}>
          <div className="stack">
            <Field label="Game name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Lava Leap" /></Field>
            <div className="field">Start from
              <div className="mk-templates">
                {Object.entries(TEMPLATES).map(([k, t]) => (
                  <button key={k} type="button" className={`mk-tpl ${form.template === k ? 'on' : ''}`} onClick={() => setForm({ ...form, template: k })} aria-pressed={form.template === k}>
                    <strong>{t.label} <span className="pill small">{t.target === 'roblox' ? 'Roblox' : 'Web'}</span></strong><span className="small faint">{t.description}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function GameStudio() {
  const { gameId } = useParams();
  const { projectId, catalog } = useApp();
  if (!catalog) return <div className="page"><Spinner /></div>;
  if (gameId) return <GameEditor gameId={gameId} />;
  if (!projectId) return <NeedProject workspace="game" title="Game Studio" />;
  return <GameList key={projectId} />;
}
