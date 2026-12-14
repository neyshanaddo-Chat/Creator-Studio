/**
 * Game Studio document, shared by the server (validation, exports) and the browser (editor, play
 * test). A game is a design (pitch, core loop, controls, rules), a theme, physics and a list of
 * tile levels. The same levels drive the browser play test, the standalone web build and the
 * Roblox build (see roblox.js), so physics are in Roblox units: 1 tile = 4 studs, gravity in
 * studs/s², walk speed in studs/s and jump power as the take-off speed in studs/s.
 */

export const STUDS_PER_TILE = 4;
/** A character is about 2 studs wide and 5 studs tall, like a Roblox R15 avatar. */
export const PLAYER = { w: 2, h: 5 };
export const ROBLOX_DEFAULTS = { gravity: 196.2, walkSpeed: 16, jumpPower: 50 };

/** Tile characters. Level rows are strings of these, top row first. */
export const TILES = {
  '.': { id: 'empty', name: 'Empty', solid: false },
  '#': { id: 'ground', name: 'Ground', solid: true },
  '=': { id: 'block', name: 'Block', solid: true },
  '^': { id: 'hazard', name: 'Hazard (kills)', solid: false },
  o: { id: 'coin', name: 'Coin', solid: false },
  S: { id: 'spawn', name: 'Spawn', solid: false },
  C: { id: 'checkpoint', name: 'Checkpoint', solid: false },
  G: { id: 'goal', name: 'Goal', solid: false },
  E: { id: 'enemy', name: 'Enemy (patrols)', solid: false },
  J: { id: 'jumppad', name: 'Jump pad', solid: false },
};
export const TILE_CHARS = Object.keys(TILES);
export const isSolid = (ch) => ch === '#' || ch === '=';

export const GENRES = {
  obby: { name: 'Obby (obstacle course)', description: 'Stages of jumps and hazards with checkpoints. A finished course counts as a win.' },
  platformer: { name: 'Platformer', description: 'Run, jump and collect across levels; reach the goal of each level.' },
  collector: { name: 'Coin collector', description: 'Gather coins while avoiding enemies; coins are the score.' },
};
export const TARGETS = { roblox: 'Roblox experience', web: 'Web game (HTML)' };

/** Roblox part materials offered in the editor (Enum.Material item names). */
export const MATERIALS = ['Plastic', 'SmoothPlastic', 'Grass', 'Brick', 'Concrete', 'Wood', 'WoodPlanks', 'Slate', 'Sand', 'Ice', 'Metal', 'DiamondPlate', 'Cobblestone', 'Marble', 'Granite', 'Pebble', 'Neon', 'Glass'];

export const THEMES = {
  meadow: { label: 'Meadow', sky: '#9fd6ff', ground: '#4e9a3a', block: '#b07a4a', hazard: '#ff3b30', coin: '#ffcc00', accent: '#34c759', enemy: '#7d2ae8', groundMaterial: 'Grass', blockMaterial: 'WoodPlanks' },
  lava: { label: 'Lava castle', sky: '#2b1d2f', ground: '#5c5c66', block: '#8a6d5a', hazard: '#ff5a1f', coin: '#ffd60a', accent: '#64d2ff', enemy: '#ff2d55', groundMaterial: 'Slate', blockMaterial: 'Brick' },
  ice: { label: 'Ice cave', sky: '#d6f0ff', ground: '#8fb8d8', block: '#e6f4ff', hazard: '#0a84ff', coin: '#ffb300', accent: '#5e5ce6', enemy: '#1c1c1e', groundMaterial: 'Ice', blockMaterial: 'Glass' },
  neon: { label: 'Neon city', sky: '#0b0b1a', ground: '#2a2a40', block: '#3a3a5c', hazard: '#ff2d95', coin: '#00f0ff', accent: '#a6ff00', enemy: '#ff9500', groundMaterial: 'Metal', blockMaterial: 'DiamondPlate' },
};

export const SYSTEMS = {
  checkpoints: { label: 'Checkpoints and stages', description: 'Touching a checkpoint saves the stage; players respawn there.' },
  coins: { label: 'Coins', description: 'Coins add to the Coins stat and come back after a while.' },
  hazards: { label: 'Kill parts', description: 'Hazard tiles and a kill floor under the map reset the player.' },
  enemies: { label: 'Patrolling enemies', description: 'Enemies move back and forth over their floor and reset players they touch.' },
  jumpPads: { label: 'Jump pads', description: 'Launch players upwards.' },
  goal: { label: 'Goal and wins', description: 'The goal sends players to the next level; the last goal adds a win.' },
  saveData: { label: 'Save progress (DataStore)', description: 'Coins, wins and stage are saved between sessions. Needs a published place, or Studio API access, to work.' },
  hud: { label: 'On-screen HUD', description: 'Shows coins and stage, and announces wins.' },
  sideCamera: { label: 'Side-scrolling camera', description: 'Locks the camera to the side so the game plays like the 2D play test.' },
  sideWalls: { label: 'Invisible side walls', description: 'Keep players on the track from front to back.' },
};

export const SCRIPT_KINDS = { server: 'Server script', client: 'Client script', module: 'Module script' };

const str = (v, max = 200, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const num = (v, min, max, d) => (Number.isFinite(+v) && v !== '' && v !== null ? Math.min(max, Math.max(min, +v)) : d);
const pick = (v, obj, d) => (Object.hasOwn(obj, v) ? v : d);
const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
let counter = 0;
export const uid = (p = 'lvl') => `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const id = (v, p) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : uid(p));

export const LIMITS = { minW: 8, maxW: 240, minH: 6, maxH: 48, levels: 20, scripts: 40, scriptBytes: 60000 };

/** Rows made rectangular, unknown characters cleared, at most one spawn. */
export function sanitizeRows(rows, { width, height } = {}) {
  let list = (Array.isArray(rows) ? rows : []).map((r) => (typeof r === 'string' ? r : ''));
  const h = Math.round(num(height ?? list.length, LIMITS.minH, LIMITS.maxH, 12));
  const w = Math.round(num(width ?? Math.max(0, ...list.map((r) => r.length)), LIMITS.minW, LIMITS.maxW, 40));
  list = list.slice(0, h);
  while (list.length < h) list.unshift('');
  let spawn = false;
  return list.map((r) => {
    let out = '';
    for (let x = 0; x < w; x++) {
      let ch = r[x] ?? '.';
      if (!Object.hasOwn(TILES, ch)) ch = '.';
      if (ch === 'S') { if (spawn) ch = '.'; spawn = true; }
      out += ch;
    }
    return out;
  });
}

export function sanitizeLevel(l = {}, i = 0) {
  const rows = sanitizeRows(l.rows, { width: l.width, height: l.height });
  return { id: id(l.id, 'lvl'), name: str(l.name, 80) || `Level ${i + 1}`, rows };
}

export function sanitizeScript(s = {}) {
  const name = str(s.name, 60).replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '') || 'CustomScript';
  return { id: id(s.id, 'scr'), name, kind: pick(s.kind, SCRIPT_KINDS, 'server'), description: str(s.description, 500), source: str(s.source, LIMITS.scriptBytes), enabled: s.enabled !== false };
}

export function sanitizeGame(g = {}) {
  g = g && typeof g === 'object' ? g : {};
  const theme = THEMES[g.theme?.preset] ? g.theme.preset : 'meadow';
  const t0 = THEMES[theme];
  const th = g.theme ?? {};
  const d = g.design ?? {};
  const p = g.physics ?? {};
  const r = g.roblox ?? {};
  const sys = r.systems ?? {};
  const w = g.web ?? {};
  const levels = (Array.isArray(g.levels) ? g.levels : []).slice(0, LIMITS.levels).map(sanitizeLevel);
  const seen = new Set();
  for (const l of levels) { while (seen.has(l.id)) l.id = uid('lvl'); seen.add(l.id); }
  const scripts = (Array.isArray(r.scripts) ? r.scripts : []).slice(0, LIMITS.scripts).map(sanitizeScript);
  const names = new Set();
  for (const s of scripts) { let n = s.name, k = 2; while (names.has(n.toLowerCase()) || GENERATED_SCRIPT_NAMES.includes(n)) n = `${s.name}${k++}`; s.name = n; names.add(n.toLowerCase()); }
  return {
    schemaVersion: 1,
    target: pick(g.target, TARGETS, 'roblox'),
    genre: pick(g.genre, GENRES, 'obby'),
    title: str(g.title, 80),
    pitch: str(g.pitch, 600),
    design: {
      coreLoop: str(d.coreLoop, 1000), controls: str(d.controls, 600), winCondition: str(d.winCondition, 400), loseCondition: str(d.loseCondition, 400),
      audience: str(d.audience, 300), progression: str(d.progression, 1000), notes: str(d.notes, 4000),
    },
    theme: {
      preset: theme,
      sky: hex(th.sky, t0.sky), ground: hex(th.ground, t0.ground), block: hex(th.block, t0.block), hazard: hex(th.hazard, t0.hazard),
      coin: hex(th.coin, t0.coin), accent: hex(th.accent, t0.accent), enemy: hex(th.enemy, t0.enemy),
      groundMaterial: MATERIALS.includes(th.groundMaterial) ? th.groundMaterial : t0.groundMaterial,
      blockMaterial: MATERIALS.includes(th.blockMaterial) ? th.blockMaterial : t0.blockMaterial,
    },
    physics: {
      gravity: num(p.gravity, 20, 600, ROBLOX_DEFAULTS.gravity),
      walkSpeed: num(p.walkSpeed, 4, 100, ROBLOX_DEFAULTS.walkSpeed),
      jumpPower: num(p.jumpPower, 10, 200, ROBLOX_DEFAULTS.jumpPower),
      jumpPadPower: num(p.jumpPadPower, 20, 300, 90),
      enemySpeed: num(p.enemySpeed, 1, 60, 8),
    },
    levels,
    roblox: {
      systems: Object.fromEntries(Object.keys(SYSTEMS).map((k) => [k, sys[k] === undefined ? k !== 'saveData' : !!sys[k]])),
      depth: Math.round(num(r.depth, 4, 64, 12)),
      coinValue: Math.round(num(r.coinValue, 1, 1000, 1)),
      coinRespawn: Math.round(num(r.coinRespawn, 0, 600, 20)),
      respawnTime: num(r.respawnTime, 0, 30, 2),
      iconAssetId: typeof r.iconAssetId === 'string' && /^[\w-]{1,60}$/.test(r.iconAssetId) ? r.iconAssetId : null,
      scripts,
    },
    web: { lives: Math.round(num(w.lives, 0, 99, 3)), showTimer: w.showTimer !== false },
  };
}

/** Names the Roblox build gives its own scripts; custom scripts may not reuse them. */
export const GENERATED_SCRIPT_NAMES = ['Config', 'PlayerData', 'Checkpoints', 'Coins', 'Hazards', 'Enemies', 'JumpPads', 'Goal', 'Hud', 'SideCamera', 'GameMessage'];

// ---------- level helpers ----------

export function blankRows(width = 40, height = 12) {
  const rows = [];
  for (let y = 0; y < height; y++) rows.push(y >= height - 2 ? '#'.repeat(width) : '.'.repeat(width));
  rows[height - 3] = `.S${'.'.repeat(width - 4)}G.`;
  return rows;
}
export const tileAt = (rows, x, y) => (y < 0 || y >= rows.length || x < 0 || x >= rows[0].length ? (y >= rows.length ? '.' : '#') : rows[y][x]);
export function setTile(rows, x, y, ch) {
  if (y < 0 || y >= rows.length || x < 0 || x >= rows[0].length) return rows;
  const out = rows.slice();
  if (ch === 'S') for (let yy = 0; yy < out.length; yy++) if (out[yy].includes('S')) out[yy] = out[yy].replaceAll('S', '.');
  out[y] = out[y].slice(0, x) + ch + out[y].slice(x + 1);
  return out;
}
export function resizeRows(rows, width, height) {
  const w = Math.round(num(width, LIMITS.minW, LIMITS.maxW, rows[0]?.length ?? 40));
  const h = Math.round(num(height, LIMITS.minH, LIMITS.maxH, rows.length));
  let out = rows.map((r) => (r.length >= w ? r.slice(0, w) : r + '.'.repeat(w - r.length)));
  if (h > out.length) out = [...Array.from({ length: h - out.length }, () => '.'.repeat(w)), ...out];
  else out = out.slice(out.length - h);
  return out;
}
export function findTiles(rows, ch) {
  const out = [];
  rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) if (r[x] === ch) out.push({ x, y }); });
  return out;
}
/** The floor an enemy patrols: the run of standable cells either side of it, up to 8 tiles each way. */
export function enemyRange(rows, x, y) {
  const ok = (xx) => xx >= 0 && xx < rows[0].length && !isSolid(tileAt(rows, xx, y)) && tileAt(rows, xx, y) !== '^' && isSolid(tileAt(rows, xx, y + 1));
  let a = x, b = x;
  while (a > x - 8 && ok(a - 1)) a--;
  while (b < x + 8 && ok(b + 1)) b++;
  return { from: a, to: b };
}
export function countTiles(rows) {
  const c = {};
  for (const r of rows) for (const ch of r) c[ch] = (c[ch] ?? 0) + 1;
  return c;
}

/** Jump reach in tiles from the physics: height of a normal jump and a jump-pad launch, and the horizontal gap a running jump clears. */
export function jumpReach(physics) {
  const { gravity, walkSpeed, jumpPower, jumpPadPower } = physics;
  const height = (jumpPower * jumpPower) / (2 * gravity);
  const padHeight = (jumpPadPower * jumpPadPower) / (2 * gravity);
  const air = (2 * jumpPower) / gravity;
  const dist = walkSpeed * air + PLAYER.w;
  // `gap`: empty tiles a running jump clears between two ledges at the same height.
  return { heightStuds: height, padHeightStuds: padHeight, distStuds: dist, up: Math.floor(height / STUDS_PER_TILE), padUp: Math.floor(padHeight / STUDS_PER_TILE), gap: Math.floor(dist / STUDS_PER_TILE) };
}

/** Cells a character can stand in: two empty (non-solid) cells above solid ground or a jump pad's floor. */
function standable(rows, x, y) {
  const free = (yy) => !isSolid(tileAt(rows, x, yy)) && tileAt(rows, x, yy) !== '^';
  return free(y) && free(y - 1) && isSolid(tileAt(rows, x, y + 1));
}

/**
 * Estimated reachability: a search over standing spots using the jump reach from the physics.
 * It ignores ceilings in the arc and enemies, so it is a guide, not a proof; the play test is
 * the real check.
 */
export function reachable(rows, physics) {
  const H = rows.length, W = rows[0]?.length ?? 0;
  const { up, padUp, gap } = jumpReach(physics);
  const across = gap + 1;
  const s = findTiles(rows, 'S')[0];
  const seen = new Set();
  if (!s) return { seen, start: null };
  // Settle the spawn onto the floor below it.
  let sy = s.y;
  while (sy < H - 1 && !isSolid(tileAt(rows, s.x, sy + 1))) sy++;
  const q = [[s.x, sy]];
  seen.add(`${s.x},${sy}`);
  while (q.length) {
    const [x, y] = q.shift();
    const onPad = tileAt(rows, x, y) === 'J';
    const rise = onPad ? Math.max(up, padUp) : up;
    for (let dx = -across - 6; dx <= across + 6; dx++) {
      const nx = x + dx;
      if (nx < 0 || nx >= W) continue;
      for (let ny = Math.max(1, y - rise); ny < H - 1; ny++) {
        const drop = ny - y;
        const maxDx = drop <= 0 ? across : across + Math.ceil(drop / 2);
        if (Math.abs(dx) > maxDx) continue;
        if (Math.abs(dx) <= 1 && drop > 0) { /* walking off a ledge */ }
        if (!standable(rows, nx, ny)) continue;
        const k = `${nx},${ny}`;
        if (seen.has(k)) continue;
        seen.add(k);
        q.push([nx, ny]);
      }
    }
  }
  return { seen, start: { x: s.x, y: sy } };
}

/** Problems and warnings for one level. */
export function levelChecks(level, physics) {
  const rows = level.rows;
  const out = [];
  const c = countTiles(rows);
  if (!c.S) out.push({ level: level.id, severity: 'error', message: `${level.name}: there is no spawn.` });
  if (!c.G) out.push({ level: level.id, severity: 'error', message: `${level.name}: there is no goal.` });
  if (c.S) {
    const { seen } = reachable(rows, physics);
    const near = (t) => {
      // A pickup counts as reachable when a standing spot is within jump height below it or beside it.
      const { up } = jumpReach(physics);
      for (const k of seen) { const [x, y] = k.split(',').map(Number); if (Math.abs(x - t.x) <= 1 && t.y <= y && y - t.y <= Math.max(1, up + 1)) return true; }
      return false;
    };
    const goals = findTiles(rows, 'G');
    if (goals.length && !goals.some(near)) out.push({ level: level.id, severity: 'warning', message: `${level.name}: the goal looks out of reach with the current jump height. Play test it.` });
    const coins = findTiles(rows, 'o');
    const lost = coins.filter((t) => !near(t)).length;
    if (lost) out.push({ level: level.id, severity: 'warning', message: `${level.name}: ${lost} coin${lost === 1 ? '' : 's'} may be out of reach.` });
    const sp = findTiles(rows, 'S')[0];
    if (sp && rows[sp.y - 1] && isSolid(tileAt(rows, sp.x, sp.y - 1))) out.push({ level: level.id, severity: 'error', message: `${level.name}: the spawn is blocked from above (players are 5 studs tall).` });
  }
  return out;
}

export function gameChecks(game) {
  const out = [];
  if (!game.levels.length) out.push({ severity: 'error', message: 'Add a level.' });
  for (const l of game.levels) out.push(...levelChecks(l, game.physics));
  if (game.target === 'roblox') {
    for (const s of game.roblox.scripts) {
      if (!s.enabled) continue;
      const r = luauCheck(s.source);
      if (!r.ok) out.push({ severity: 'error', message: `Script ${s.name}: ${r.errors[0]}` });
    }
    if (game.roblox.systems.saveData) out.push({ severity: 'info', message: 'Saving uses DataStores: publish the place and turn on "Enable Studio Access to API Services" to test it in Studio.' });
  }
  return out;
}

// ---------- Luau basic syntax check ----------

const KW_BLOCK = new Set(['function', 'if', 'do', 'repeat']);
/**
 * A basic structural check for Luau source: strings, comments, brackets and block keywords
 * (function/if/for/while/do … end, repeat … until) must balance. It catches the common breakages
 * (truncated output, a missing end) but is not a full parser: Roblox Studio is the final check.
 */
export function luauCheck(src) {
  const s = String(src ?? '');
  const errors = [];
  const stack = [];
  const brackets = [];
  let line = 1;
  let i = 0;
  let pendingLoop = 0; // for/while headers waiting for their `do`
  let ifExpr = 0; // Luau if-expressions (`local x = if a then b else c`) have no `end`
  const longBracket = (at) => { const m = /^\[(=*)\[/.exec(s.slice(at, at + 64)); return m ? m[1].length : -1; };
  const skipLong = (at, level) => {
    const close = `]${'='.repeat(level)}]`;
    const end = s.indexOf(close, at);
    if (end < 0) return -1;
    for (let k = at; k < end; k++) if (s[k] === '\n') line++;
    return end + close.length;
  };
  while (i < s.length && errors.length < 5) {
    const ch = s[i];
    if (ch === '\n') { line++; i++; continue; }
    if (ch === '-' && s[i + 1] === '-') {
      const lvl = longBracket(i + 2);
      if (lvl >= 0) { const j = skipLong(i + 4 + lvl, lvl); if (j < 0) { errors.push(`Unfinished long comment from line ${line}.`); break; } i = j; continue; }
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const start = line;
      i++;
      while (i < s.length && s[i] !== ch) {
        if (s[i] === '\\') i++;
        else if (s[i] === '\n') { if (ch !== '`') break; line++; }
        i++;
      }
      if (s[i] !== ch) { errors.push(`Unfinished string on line ${start}.`); break; }
      i++;
      continue;
    }
    if (ch === '[') {
      const lvl = longBracket(i);
      if (lvl >= 0) { const j = skipLong(i + 2 + lvl, lvl); if (j < 0) { errors.push(`Unfinished long string from line ${line}.`); break; } i = j; continue; }
    }
    if ('([{'.includes(ch)) { brackets.push({ ch, line }); i++; continue; }
    if (')]}'.includes(ch)) {
      const want = { ')': '(', ']': '[', '}': '{' }[ch];
      const top = brackets.pop();
      if (!top || top.ch !== want) errors.push(`Unexpected "${ch}" on line ${line}.`);
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /\w/.test(s[j])) j++;
      const word = s.slice(i, j);
      const prev = s[i - 1];
      i = j;
      if (prev === '.' || prev === ':') continue; // field or method name, e.g. obj.end
      if (word === 'for' || word === 'while') { pendingLoop++; continue; }
      if (word === 'do') { if (pendingLoop) { pendingLoop--; stack.push({ word: 'loop', line }); } else stack.push({ word: 'do', line }); continue; }
      if (word === 'if') {
        const before = s.slice(Math.max(0, i - 2 - 40), i - 2).replace(/--[^\n]*$/, '');
        if (/(?:[=(,{[+\-*/%^<>~]|\.\.|\b(?:return|and|or|not|in|then|else))\s*$/.test(before) && !/\b(?:then|else)\s*$/.test(before)) { ifExpr++; continue; }
        if (/\belse\s*$/.test(before) && ifExpr) { continue; }
      }
      if (KW_BLOCK.has(word)) { stack.push({ word, line }); continue; }
      if (word === 'else' && ifExpr && stack[stack.length - 1]?.word !== 'if') { ifExpr--; continue; }
      if (word === 'else' && ifExpr && stack[stack.length - 1]?.word === 'if') {
        // An else belongs to the nearest unfinished construct; prefer the if-expression when one is open on this line.
        const lineStart = s.lastIndexOf('\n', i - 5) + 1;
        if (/\bif\b[^\n]*\bthen\b/.test(s.slice(lineStart, i)) && /[=(,{]\s*if\b|\breturn\s+if\b/.test(s.slice(lineStart, i))) { ifExpr--; continue; }
      }
      if (word === 'elseif' && ifExpr && stack[stack.length - 1]?.word !== 'if') continue;
      if (word === 'elseif' || word === 'else') { if (stack[stack.length - 1]?.word !== 'if') errors.push(`"${word}" without "if" on line ${line}.`); continue; }
      if (word === 'end') {
        const top = stack.pop();
        if (!top || top.word === 'repeat') errors.push(`Unexpected "end" on line ${line}.`);
        continue;
      }
      if (word === 'until') { const top = stack.pop(); if (!top || top.word !== 'repeat') errors.push(`"until" without "repeat" on line ${line}.`); continue; }
      continue;
    }
    i++;
  }
  if (!errors.length) {
    if (brackets.length) errors.push(`"${brackets[brackets.length - 1].ch}" opened on line ${brackets[brackets.length - 1].line} is never closed.`);
    if (stack.length) { const t = stack[stack.length - 1]; errors.push(`"${t.word === 'loop' ? 'for/while' : t.word}" on line ${t.line} has no matching ${t.word === 'repeat' ? '"until"' : '"end"'}.`); }
    if (pendingLoop) errors.push('A "for" or "while" loop is missing its "do".');
  }
  return { ok: !errors.length, errors };
}

// ---------- templates ----------

const OBBY_1 = [
  '............................................................',
  '............................................................',
  '............................................................',
  '............................................................',
  '.................o.o........................................',
  '...............======.......................................',
  '........................o................................G..',
  '.......................===..===...........o.......o..==.####',
  '..........o.......................................==....####',
  '..S..........J.....................C......E.....=.......####',
  '######..######^^^^^^^^^^^^^^^^^^^##############^^^^^^^^^####',
  '######^^####################################################',
];
const OBBY_2 = [
  '........................................................',
  '........................................................',
  '........................................................',
  '.....................................o..................',
  '....................................o.o.................',
  '..................................======................',
  '..........................................==...o........',
  '.....................o........................==.....G..',
  '............o...==..==............................######',
  '..S.........==..........==....C.J.................######',
  '######..==..................#####.................######',
  '######^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
];
const PLATFORM_1 = [
  '................................................................',
  '................................................................',
  '................................................................',
  '................................................................',
  '.......................................o.o.oE...................',
  '......................................=======...................',
  '..............o...........................................o.....',
  '.............o=....o..........................==.............G..',
  '.......oo....==...........o................................#####',
  '..S.........===....E......==.....C..J............=...E...==#####',
  '#######..###############^^##^^##################################',
  '#######^^#######################################################',
];
const COLLECT_1 = [
  '........................................................',
  '........................................................',
  '........................................................',
  '........................................................',
  '..........................................o.o.o.........',
  '..........................................======........',
  '...............................oo.......................',
  '................o.o.....oooo..====......................',
  '..........oooo..........====............................',
  '..S..oooo.====...E...==.............E...J...E....ooo.G..',
  '########################################################',
  '########################################################',
];

export const TEMPLATES = {
  'roblox-obby': {
    label: 'Roblox obby', target: 'roblox', genre: 'obby', theme: 'lava', description: 'Two-stage obstacle course with checkpoints, kill bricks, a jump pad and a win counter.',
    title: 'Lava Leap Obby', pitch: 'Leap across a crumbling lava castle. Every checkpoint saves your stage; reach the last flag to add a win.',
    design: { coreLoop: 'Jump between platforms, avoid lava and enemies, touch checkpoints to save progress, reach the goal to win.', controls: 'Move with WASD or the thumbstick, jump with Space or the jump button.', winCondition: 'Touch the final goal.', loseCondition: 'Touching lava or an enemy sends you back to your last checkpoint.', audience: 'Ages 9+, short sessions', progression: 'Stages get harder; wins are kept on the leaderboard.' },
    levels: [['Stage 1: Castle gate', OBBY_1], ['Stage 2: Lava moat', OBBY_2]],
  },
  'roblox-coins': {
    label: 'Roblox coin run', target: 'roblox', genre: 'collector', theme: 'meadow', description: 'Collect coins across a meadow while dodging enemies; coins are saved between sessions.',
    title: 'Coin Meadow', pitch: 'Grab every coin in the meadow before the beetles get you. Coins are saved, so come back for more.',
    design: { coreLoop: 'Run and jump to grab coins, dodge patrolling enemies, coins respawn so you can keep collecting.', controls: 'WASD or the thumbstick, Space to jump.', winCondition: 'Reach the flag; collect as many coins as you can on the way.', loseCondition: 'Enemies send you back to the start of the level.', audience: 'All ages', progression: 'Coins are saved between visits.' },
    levels: [['Meadow', COLLECT_1]], saveData: true,
  },
  'web-platformer': {
    label: 'Web platformer', target: 'web', genre: 'platformer', theme: 'meadow', description: 'A browser platformer with lives, coins and patrolling enemies, exported as a playable HTML page.',
    title: 'Hilltop Dash', pitch: 'A quick platformer across sunny hills: collect coins, dodge critters and make it to the flag.',
    design: { coreLoop: 'Run, jump and collect coins on the way to the goal.', controls: 'Arrow keys or WASD to move, Space or Up to jump. On a phone, use the on-screen buttons.', winCondition: 'Reach the goal of every level.', loseCondition: 'Lose all lives.', audience: 'All ages', progression: 'One level per biome.' },
    levels: [['Hilltop', PLATFORM_1]],
  },
  blank: { label: 'Blank game', target: 'roblox', genre: 'obby', theme: 'meadow', description: 'One empty level with a spawn and a goal.', title: '', pitch: '', design: {}, levels: [['Level 1', blankRows(40, 12)]] },
};

export function newGame(templateId = 'roblox-obby', { title } = {}) {
  const t = TEMPLATES[templateId] ?? TEMPLATES.blank;
  return sanitizeGame({
    target: t.target, genre: t.genre, title: title ?? t.title, pitch: t.pitch, design: t.design, theme: { preset: t.theme },
    levels: t.levels.map(([name, rows]) => ({ name, rows })),
    roblox: { systems: t.saveData ? { saveData: true } : {} },
  });
}

// ---------- AI prompts and parsing ----------

const TILE_LEGEND = Object.entries(TILES).map(([ch, t]) => `"${ch}" ${t.name}`).join(', ');

function physicsNote(game) {
  const r = jumpReach(game.physics);
  return `Physics: 1 tile = 4 studs. The player is 2 studs wide and 5 studs tall, so it needs 2 empty tiles of headroom. A normal jump rises ${r.up} tile(s) and clears gaps of up to ${r.gap} tile(s); a jump pad launches ${r.padUp} tiles high.`;
}

export function designPrompt(game, { brief, levels = 2 }) {
  return [
    `Design a ${TARGETS[game.target]} in the "${GENRES[game.genre].name}" genre from this brief:`,
    brief.trim(),
    '',
    'Return JSON only, with this shape:',
    '{"title": string, "pitch": string (2 sentences), "design": {"coreLoop": string, "controls": string, "winCondition": string, "loseCondition": string, "audience": string, "progression": string},',
    ` "levels": [{"name": string, "rows": [string, ...]}]}  // exactly ${levels} level(s)`,
    '',
    'Each level is a side view drawn as text rows, top row first, all rows the same length (40 to 80 columns, 10 to 14 rows).',
    `Tiles: ${TILE_LEGEND}.`,
    'Rules: exactly one "S" and at least one "G" per level; the bottom two rows are mostly ground with gaps or hazards; every platform, coin and the goal must be reachable.',
    physicsNote(game),
  ].join('\n');
}

export function levelPrompt(game, { brief }) {
  return [
    `Draw one new level for the ${TARGETS[game.target]} "${game.title || 'Untitled'}" (${GENRES[game.genre].name}).`,
    game.pitch ? `Game pitch: ${game.pitch}` : '',
    `Level idea: ${brief.trim()}`,
    '',
    'Return JSON only: {"name": string, "rows": [string, ...]}',
    'The level is a side view drawn as text rows, top row first, all rows the same length (40 to 80 columns, 10 to 14 rows).',
    `Tiles: ${TILE_LEGEND}. Exactly one "S" and at least one "G".`,
    physicsNote(game),
  ].filter((x) => x !== '').join('\n');
}

export function scriptPrompt(game, { brief, kind }) {
  return [
    `Write a Roblox ${SCRIPT_KINDS[kind] ?? 'Server script'} in Luau for the experience "${game.title || 'Untitled'}".`,
    `What it should do: ${brief.trim()}`,
    '',
    'The place is built by Creative Studio. What already exists:',
    '- ReplicatedStorage.Shared.Config (ModuleScript) returns a table with WalkSpeed, JumpPower, Gravity, CoinValue, CoinRespawn, RespawnTime, JumpPadPower, EnemySpeed and LevelCount.',
    '- ReplicatedStorage.Shared.GameMessage is a RemoteEvent; the server fires it with a string to show a message on the HUD.',
    '- Each player has leaderstats IntValues "Coins", "Stage" and "Wins".',
    '- Map parts in Workspace.Map carry CollectionService tags: "Coin", "KillPart", "Checkpoint" (attribute Stage), "Goal" (attribute Level), "Enemy", "JumpPad" (attribute Power), and "Spawn".',
    '',
    'Use only real Roblox engine APIs (game:GetService, CollectionService, Players, TweenService, RunService and so on). Server code must not trust the client. Do not use deprecated wait(); use task.wait.',
    'Return JSON only: {"name": string (PascalCase, letters only), "description": string (one sentence), "source": string (the full Luau source)}',
  ].join('\n');
}

export function iconPrompt(game, { extra = '' } = {}) {
  return [
    `Square game icon for the game "${game.title || 'Untitled'}". ${game.pitch}`,
    `Genre: ${GENRES[game.genre].name}. Colours: ${game.theme.accent}, ${game.theme.ground}, ${game.theme.hazard} on ${game.theme.sky}.`,
    'Bold, readable at small sizes, one clear focal character or object, bright saturated colours, no text, no logos, no borders.',
    extra,
  ].filter(Boolean).join(' ');
}

function parseJson(text, what) {
  const s = String(text ?? '').replace(/```(?:json)?/g, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error(`The model did not return valid ${what} JSON.`);
  try { return JSON.parse(s.slice(a, b + 1)); } catch { throw new Error(`The model did not return valid ${what} JSON.`); }
}

/** A level from model output, or an error that says what is wrong. Characters outside the legend are rejected, not guessed. */
export function parseLevel(l) {
  if (!l || !Array.isArray(l.rows) || l.rows.length < LIMITS.minH) throw new Error('A level has too few rows.');
  if (l.rows.length > LIMITS.maxH) throw new Error('A level has too many rows.');
  if (!l.rows.every((r) => typeof r === 'string')) throw new Error('Level rows must be text.');
  const w = Math.max(...l.rows.map((r) => r.length));
  if (w < LIMITS.minW || w > LIMITS.maxW) throw new Error('A level is too narrow or too wide.');
  const bad = [...new Set(l.rows.join('').split('').filter((ch) => !Object.hasOwn(TILES, ch)))];
  if (bad.length) throw new Error(`A level uses unknown tiles: ${bad.slice(0, 5).join(' ')}.`);
  const c = countTiles(l.rows);
  if (c.S !== 1) throw new Error('A level must have exactly one spawn.');
  if (!c.G) throw new Error('A level has no goal.');
  return sanitizeLevel({ name: str(l.name, 80), rows: l.rows.map((r) => r.padEnd(w, '.')) });
}

export function parseDesign(text) {
  const j = parseJson(text, 'game design');
  const levels = (Array.isArray(j.levels) ? j.levels : []).slice(0, 10).map(parseLevel);
  if (!levels.length) throw new Error('The model returned no levels.');
  const d = j.design ?? {};
  return { title: str(j.title, 80), pitch: str(j.pitch, 600), design: Object.fromEntries(['coreLoop', 'controls', 'winCondition', 'loseCondition', 'audience', 'progression'].map((k) => [k, str(d[k], 1000)])), levels };
}

export function parseLevelOutput(text) { return parseLevel(parseJson(text, 'level')); }

export function parseScript(text, kind) {
  const j = parseJson(text, 'script');
  const source = str(j.source, LIMITS.scriptBytes);
  if (source.trim().length < 10) throw new Error('The model returned an empty script.');
  const r = luauCheck(source);
  if (!r.ok) throw new Error(`The script failed the syntax check: ${r.errors[0]}`);
  return sanitizeScript({ name: j.name, description: j.description, source, kind });
}

/** Markdown game design document. */
export function designDoc(game, name) {
  const d = game.design;
  const sec = (h, v) => (v ? `## ${h}\n\n${v}\n` : '');
  const r = jumpReach(game.physics);
  return [
    `# ${game.title || name}\n`,
    game.pitch ? `${game.pitch}\n` : '',
    `- Platform: ${TARGETS[game.target]}\n- Genre: ${GENRES[game.genre].name}\n- Levels: ${game.levels.length}\n`,
    sec('Core loop', d.coreLoop), sec('Controls', d.controls), sec('Win condition', d.winCondition), sec('Lose condition', d.loseCondition),
    sec('Audience', d.audience), sec('Progression', d.progression), sec('Notes', d.notes),
    `## Physics\n\nGravity ${game.physics.gravity} studs/s², walk speed ${game.physics.walkSpeed} studs/s, jump power ${game.physics.jumpPower} (about ${r.heightStuds.toFixed(1)} studs high, ${r.distStuds.toFixed(1)} studs across). Jump pads launch at ${game.physics.jumpPadPower} studs/s.\n`,
    '## Levels\n',
    ...game.levels.map((l, i) => `### ${i + 1}. ${l.name}\n\n${l.rows[0].length}×${l.rows.length} tiles\n\n\`\`\`\n${l.rows.join('\n')}\n\`\`\`\n`),
    `Legend: ${TILE_LEGEND}\n`,
  ].join('\n');
}
