/**
 * Game Studio runtime: the 2D simulation and renderer used by the play test in the browser and by
 * the exported web game. It has no imports on purpose: the web export inlines this file's source.
 *
 * Units are Roblox studs (1 tile = 4 studs) and seconds, with y pointing down. The character is a
 * 2 × 5 stud box. Physics follow the game's settings (gravity, walk speed, jump power), so a level
 * that plays here plays much the same in the Roblox build.
 */

export const RUNTIME_VERSION = 1;
const TILE = 4;
const PW = 2;
const PH = 5;
const solidCh = (ch) => ch === '#' || ch === '=';

function rangeOf(rows, x, y) {
  const at = (xx, yy) => (yy < 0 || yy >= rows.length || xx < 0 || xx >= rows[0].length ? '#' : rows[yy][xx]);
  const ok = (xx) => xx >= 0 && xx < rows[0].length && !solidCh(at(xx, y)) && at(xx, y) !== '^' && solidCh(at(xx, y + 1));
  let a = x, b = x;
  while (a > x - 8 && ok(a - 1)) a--;
  while (b < x + 8 && ok(b + 1)) b++;
  return { from: a, to: b };
}

/** A fresh simulation for one level. mode 'roblox' has no lives; 'web' uses game.web.lives (0 = unlimited). */
export function createSim(game, levelIndex = 0, { mode = game.target, carry = null } = {}) {
  const level = game.levels[levelIndex];
  const rows = level.rows;
  const H = rows.length, W = rows[0].length;
  const P = game.physics;
  const sim = {
    game, levelIndex, level, rows, W, H, mode,
    time: carry?.time ?? 0, levelTime: 0,
    coins: carry?.coins ?? 0, deaths: carry?.deaths ?? 0,
    lives: carry?.lives ?? (mode === 'web' && game.web.lives > 0 ? game.web.lives : Infinity),
    state: 'playing', // playing | dead | complete | won | over
    stateTime: 0,
    player: { x: 0, y: 0, vx: 0, vy: 0, onGround: false, facing: 1 },
    checkpoint: null, spawn: null,
    taken: new Set(), reached: new Set(),
    enemies: [], events: [],
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const ch = rows[y][x];
    if (ch === 'S') sim.spawn = { x, y };
    if (ch === 'E') { const r = rangeOf(rows, x, y); sim.enemies.push({ x: x * TILE + 0.5, y: y * TILE + 1, w: 3, h: 3, min: r.from * TILE + 0.5, max: (r.to + 1) * TILE - 3.5, dir: 1 }); }
  }
  if (!sim.spawn) sim.spawn = { x: 1, y: 0 };
  sim.checkpoint = sim.spawn;
  respawn(sim);
  return sim;
}

function respawn(sim) {
  const c = sim.checkpoint;
  Object.assign(sim.player, { x: c.x * TILE + (TILE - PW) / 2, y: (c.y + 1) * TILE - PH - 0.01, vx: 0, vy: 0, onGround: false });
}

const tile = (sim, tx, ty) => (tx < 0 || tx >= sim.W ? '#' : ty < 0 || ty >= sim.H ? '.' : sim.rows[ty][tx]);
function hitsSolid(sim, x, y, w, h) {
  for (let ty = Math.floor(y / TILE); ty <= Math.floor((y + h - 1e-6) / TILE); ty++)
    for (let tx = Math.floor(x / TILE); tx <= Math.floor((x + w - 1e-6) / TILE); tx++) if (solidCh(tile(sim, tx, ty))) return { tx, ty };
  return null;
}
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
function cellsUnder(sim, box, fn) {
  for (let ty = Math.floor(box.y / TILE); ty <= Math.floor((box.y + box.h - 1e-6) / TILE); ty++)
    for (let tx = Math.floor(box.x / TILE); tx <= Math.floor((box.x + box.w - 1e-6) / TILE); tx++)
      if (ty >= 0 && ty < sim.H && tx >= 0 && tx < sim.W) fn(sim.rows[ty][tx], tx, ty);
}

function die(sim) {
  if (sim.state !== 'playing') return;
  sim.deaths++;
  if (sim.lives !== Infinity) sim.lives--;
  sim.state = sim.lives <= 0 ? 'over' : 'dead';
  sim.stateTime = 0;
  sim.events.push({ type: sim.state === 'over' ? 'gameover' : 'death' });
}

/** Advances the simulation. input: { left, right, jump } booleans. */
export function stepSim(sim, dt, input = {}) {
  const STEP = 1 / 120;
  let left = Math.min(dt, 5);
  while (left > 1e-9) { const h = Math.min(STEP, left); tick(sim, h, input); left -= h; }
  return sim;
}

function tick(sim, dt, input) {
  const P = sim.game.physics;
  sim.time += dt;
  sim.stateTime += dt;
  for (const e of sim.enemies) {
    if (e.max - e.min < 0.5) continue;
    e.x += e.dir * P.enemySpeed * dt;
    if (e.x > e.max) { e.x = e.max; e.dir = -1; } else if (e.x < e.min) { e.x = e.min; e.dir = 1; }
  }
  if (sim.state === 'dead') { if (sim.stateTime >= Math.min(1, sim.game.roblox.respawnTime || 0.6)) { sim.state = 'playing'; respawn(sim); } return; }
  if (sim.state !== 'playing') return;
  sim.levelTime += dt;
  const p = sim.player;
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  p.vx = dir * P.walkSpeed;
  if (dir) p.facing = dir;
  if (input.jump && p.onGround) { p.vy = -P.jumpPower; p.onGround = false; sim.events.push({ type: 'jump' }); }
  p.vy = Math.min(p.vy + P.gravity * dt, 250);
  // Horizontal move and resolve.
  p.x += p.vx * dt;
  p.x = Math.max(0, Math.min(sim.W * TILE - PW, p.x));
  let hit = hitsSolid(sim, p.x, p.y, PW, PH);
  if (hit) { if (p.vx > 0) p.x = hit.tx * TILE - PW - 1e-4; else if (p.vx < 0) p.x = (hit.tx + 1) * TILE + 1e-4; }
  // Vertical move and resolve.
  p.y += p.vy * dt;
  p.onGround = false;
  hit = hitsSolid(sim, p.x, p.y, PW, PH);
  if (hit) {
    if (p.vy > 0) { p.y = hit.ty * TILE - PH - 1e-4; p.onGround = true; } else { p.y = (hit.ty + 1) * TILE + 1e-4; }
    p.vy = 0;
  }
  if (p.y > sim.H * TILE + 12) return die(sim);
  const box = { x: p.x, y: p.y, w: PW, h: PH };
  let dead = false, goal = false, pad = false;
  cellsUnder(sim, box, (ch, tx, ty) => {
    const k = `${tx},${ty}`;
    if (ch === '^') dead = true;
    else if (ch === 'o' && !sim.taken.has(k) && overlap(box, { x: tx * TILE + 0.75, y: ty * TILE + 0.75, w: 2.5, h: 2.5 })) { sim.taken.add(k); sim.coins += sim.game.roblox.coinValue; sim.events.push({ type: 'coin' }); }
    else if (ch === 'C' && !sim.reached.has(k)) { sim.reached.add(k); sim.checkpoint = { x: tx, y: ty }; sim.events.push({ type: 'checkpoint' }); }
    else if (ch === 'G') goal = true;
    else if (ch === 'J' && p.vy >= 0 && p.y + PH >= (ty + 1) * TILE - 1.2) pad = true;
  });
  if (pad) { p.vy = -P.jumpPadPower; p.onGround = false; sim.events.push({ type: 'pad' }); }
  for (const e of sim.enemies) if (overlap(box, e)) dead = true;
  if (dead) return die(sim);
  if (goal) {
    const last = sim.levelIndex >= sim.game.levels.length - 1;
    sim.state = last ? 'won' : 'complete';
    sim.stateTime = 0;
    sim.events.push({ type: last ? 'win' : 'level' });
  }
}

/** Carries score between levels. */
export function nextSim(sim) {
  return createSim(sim.game, sim.levelIndex + 1, { mode: sim.mode, carry: { time: sim.time, coins: sim.coins, deaths: sim.deaths, lives: sim.lives } });
}

// ---------- drawing ----------

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)))));
  return `rgb(${c.join(',')})`;
}

/** Draws the simulation into a 2D context of size w × h (CSS pixels). */
export function drawSim(ctx, sim, w, h, { hud = true } = {}) {
  const th = sim.game.theme;
  const scale = Math.max(2, Math.min(14, h / (sim.H * TILE)));
  const T = TILE * scale;
  const worldW = sim.W * T, worldH = sim.H * T;
  const p = sim.player;
  let camX = p.x * scale + (PW * scale) / 2 - w / 2;
  camX = Math.max(0, Math.min(Math.max(0, worldW - w), camX));
  // Short levels sit on the bottom edge with sky above; tall ones follow the player.
  const camY = worldH <= h ? worldH - h : Math.max(0, Math.min(worldH - h, p.y * scale - h * 0.55));
  ctx.save();
  ctx.fillStyle = th.sky;
  ctx.fillRect(0, 0, w, h);
  // Parallax hills.
  ctx.fillStyle = shade(th.sky, -0.12);
  for (let i = -1; i < w / 240 + 2; i++) {
    const x = i * 240 - ((camX * 0.3) % 240);
    ctx.beginPath(); ctx.ellipse(x + 120, h, 160, h * 0.35, 0, Math.PI, 0); ctx.fill();
  }
  ctx.translate(-Math.round(camX), -Math.round(camY));
  const x0 = Math.max(0, Math.floor(camX / T)), x1 = Math.min(sim.W - 1, Math.ceil((camX + w) / T));
  for (let y = 0; y < sim.H; y++) {
    for (let x = x0; x <= x1; x++) {
      const ch = sim.rows[y][x];
      const px = x * T, py = y * T;
      if (ch === '#' || ch === '=') {
        const base = ch === '#' ? th.ground : th.block;
        ctx.fillStyle = base; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = shade(base, -0.18); ctx.fillRect(px, py + T - Math.max(1, T * 0.12), T, Math.max(1, T * 0.12));
        if (ch === '#' && sim.rows[y - 1]?.[x] !== '#' && sim.rows[y - 1]?.[x] !== '=') { ctx.fillStyle = shade(base, 0.25); ctx.fillRect(px, py, T, Math.max(2, T * 0.16)); }
        if (ch === '=') { ctx.strokeStyle = shade(base, -0.3); ctx.lineWidth = Math.max(1, scale * 0.25); ctx.strokeRect(px + 0.5, py + 0.5, T - 1, T - 1); }
      } else if (ch === '^') {
        ctx.fillStyle = th.hazard;
        ctx.beginPath();
        for (let k = 0; k < 3; k++) { ctx.moveTo(px + (k * T) / 3, py + T); ctx.lineTo(px + ((k + 0.5) * T) / 3, py + T * 0.25); ctx.lineTo(px + ((k + 1) * T) / 3, py + T); }
        ctx.fill();
      } else if (ch === 'o' && !sim.taken.has(`${x},${y}`)) {
        const bob = Math.sin(sim.time * 4 + x) * scale * 0.4;
        ctx.fillStyle = th.coin; ctx.beginPath(); ctx.ellipse(px + T / 2, py + T / 2 + bob, T * 0.3 * Math.abs(Math.cos(sim.time * 3 + x)) + T * 0.06, T * 0.3, 0, 0, Math.PI * 2); ctx.fill();
      } else if (ch === 'C') {
        const on = sim.reached.has(`${x},${y}`);
        ctx.fillStyle = shade(th.accent, -0.3); ctx.fillRect(px + T * 0.15, py - T * 0.6, Math.max(2, T * 0.08), T * 1.6);
        ctx.fillStyle = on ? th.accent : shade(th.accent, 0.5); ctx.beginPath(); ctx.moveTo(px + T * 0.23, py - T * 0.6); ctx.lineTo(px + T * 0.8, py - T * 0.35); ctx.lineTo(px + T * 0.23, py - T * 0.1); ctx.fill();
      } else if (ch === 'G') {
        ctx.fillStyle = shade(th.accent, -0.35); ctx.fillRect(px + T * 0.45, py - T * 1.2, Math.max(2, T * 0.1), T * 2.2);
        ctx.fillStyle = th.accent; ctx.fillRect(px + T * 0.55, py - T * 1.2, T * 0.8, T * 0.55);
      } else if (ch === 'J') {
        ctx.fillStyle = th.accent; ctx.fillRect(px + T * 0.1, py + T * 0.75, T * 0.8, T * 0.25);
        ctx.fillStyle = shade(th.accent, 0.4); ctx.fillRect(px + T * 0.25, py + T * 0.6, T * 0.5, T * 0.15);
      }
    }
  }
  for (const e of sim.enemies) {
    ctx.fillStyle = th.enemy; ctx.beginPath(); ctx.roundRect(e.x * scale, e.y * scale, e.w * scale, e.h * scale, scale); ctx.fill();
    ctx.fillStyle = '#fff'; const ex = e.x * scale + (e.dir > 0 ? e.w * scale * 0.55 : e.w * scale * 0.15);
    ctx.fillRect(ex, e.y * scale + e.h * scale * 0.25, e.w * scale * 0.3, e.h * scale * 0.25);
  }
  if (sim.state !== 'dead' || Math.floor(sim.stateTime * 10) % 2) {
    const px = p.x * scale, py = p.y * scale, pw = PW * scale, ph = PH * scale;
    ctx.fillStyle = '#1f6feb'; ctx.fillRect(px, py + ph * 0.42, pw, ph * 0.33);
    ctx.fillStyle = '#2d333b'; ctx.fillRect(px, py + ph * 0.75, pw, ph * 0.25);
    ctx.fillStyle = '#f2c94c'; ctx.fillRect(px + pw * 0.1, py, pw * 0.8, ph * 0.4);
    ctx.fillStyle = '#111'; ctx.fillRect(px + (p.facing > 0 ? pw * 0.55 : pw * 0.2), py + ph * 0.12, pw * 0.15, ph * 0.08);
  }
  ctx.restore();
  if (hud) {
    ctx.save();
    ctx.font = '600 15px system-ui, sans-serif';
    const parts = [`${sim.level.name}`, `Coins ${sim.coins}`];
    if (sim.lives !== Infinity) parts.push(`Lives ${sim.lives}`);
    if (sim.game.web.showTimer || sim.mode === 'roblox') parts.push(`${sim.time.toFixed(1)}s`);
    const text = parts.join('   ·   ');
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.roundRect(10, 10, tw + 24, 30, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(text, 22, 25);
    const banner = { complete: 'Level complete!', won: 'You win!', over: 'Game over' }[sim.state];
    if (banner) {
      ctx.font = '800 40px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, h / 2 - 50, w, 100);
      ctx.fillStyle = '#fff'; ctx.fillText(banner, w / 2, h / 2 - 8);
      ctx.font = '500 16px system-ui, sans-serif';
      ctx.fillText(sim.state === 'complete' ? 'Next level…' : `Coins ${sim.coins} · ${sim.time.toFixed(1)}s · press R to play again`, w / 2, h / 2 + 26);
    }
    ctx.restore();
  }
}

/**
 * Runs the game on a canvas with keyboard input (arrows/WASD, Space, R to restart).
 * Returns { input, stop(), restart(levelIndex), sim() }; set input.left/right/jump for touch buttons.
 */
export function runGame(canvas, game, { startLevel = 0, mode = game.target, onEvent } = {}) {
  const ctx = canvas.getContext('2d');
  const input = { left: false, right: false, jump: false };
  let sim = createSim(game, startLevel, { mode });
  let raf = 0, last = 0, running = true;
  const keys = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'jump', w: 'jump', W: 'jump', ' ': 'jump' };
  const target = canvas.ownerDocument.defaultView;
  const down = (e) => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (keys[e.key]) { input[keys[e.key]] = true; e.preventDefault(); }
    if (e.key === 'r' || e.key === 'R') restart(sim.state === 'won' || sim.state === 'over' ? startLevel : sim.levelIndex);
  };
  const up = (e) => { if (keys[e.key]) input[keys[e.key]] = false; };
  target.addEventListener('keydown', down);
  target.addEventListener('keyup', up);
  function restart(i = startLevel) { sim = createSim(game, i, { mode }); }
  function frame(t) {
    if (!running) return;
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    stepSim(sim, dt, input);
    for (const e of sim.events.splice(0)) onEvent?.(e, sim);
    if (sim.state === 'complete' && sim.stateTime > 1.2) sim = nextSim(sim);
    const dpr = target.devicePixelRatio || 1;
    const w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSim(ctx, sim, w, h);
    raf = target.requestAnimationFrame(frame);
  }
  raf = target.requestAnimationFrame(frame);
  return {
    input,
    restart,
    sim: () => sim,
    stop() { running = false; target.cancelAnimationFrame(raf); target.removeEventListener('keydown', down); target.removeEventListener('keyup', up); },
  };
}

// ---------- automatic play-through ----------

const BOT_ACTIONS = [{ right: true }, { right: true, jump: true }, { left: true }, { left: true, jump: true }, {}, { jump: true }];
function cloneSim(s) {
  const game = s.game;
  s.game = null;
  const c = structuredClone(s);
  s.game = game;
  c.game = game;
  return c;
}

/**
 * Searches for a way through a level with the real simulation (a beam search over move/jump
 * inputs in 0.125 s steps, 15 physics ticks each, so a replay at 120 ticks per second is exact). A found route proves the level can be finished; not finding one within
 * the budget is a strong hint, not a proof, that it cannot. Returns { solved, actions, seconds,
 * furthestCol, step } where actions index BOT_ACTIONS.
 */
export function solveLevel(game, levelIndex, { beam = 1500, maxSteps = 500, dt = 0.125 } = {}) {
  const level = game.levels[levelIndex];
  let goal = null;
  level.rows.forEach((r, y) => { const x = r.indexOf('G'); if (x >= 0 && !goal) goal = { x, y }; });
  if (!goal || !level.rows.some((r) => r.includes('S'))) return { solved: false, actions: [], seconds: 0, furthestCol: 0, step: dt };
  const dist = (s) => Math.abs(s.player.x / TILE - goal.x) + Math.abs(s.player.y / TILE - goal.y);
  let front = [{ sim: createSim(game, levelIndex, { mode: 'roblox' }), path: [] }];
  const seen = new Set();
  let furthest = 0;
  for (let step = 0; step < maxSteps && front.length; step++) {
    const next = [];
    for (const b of front) {
      for (let a = 0; a < BOT_ACTIONS.length; a++) {
        const s = cloneSim(b.sim);
        stepSim(s, dt, BOT_ACTIONS[a]);
        s.events.length = 0;
        if (s.state === 'dead' || s.state === 'over') continue;
        if (s.state === 'complete' || s.state === 'won') return { solved: true, actions: [...b.path, a], seconds: (b.path.length + 1) * dt, furthestCol: goal.x, step: dt };
        const k = `${Math.round(s.player.x * 2)},${Math.round(s.player.y * 2)},${Math.round(s.player.vy / 5)}`;
        if (seen.has(k)) continue;
        seen.add(k);
        furthest = Math.max(furthest, s.player.x / TILE);
        next.push({ sim: s, path: [...b.path, a], d: dist(s) });
      }
    }
    next.sort((p, q) => p.d - q.d);
    front = next.slice(0, beam);
  }
  return { solved: false, actions: [], seconds: 0, furthestCol: Math.floor(furthest), step: dt };
}
export const BOT_INPUTS = BOT_ACTIONS;
