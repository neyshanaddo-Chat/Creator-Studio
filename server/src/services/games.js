import { readFileSync } from 'node:fs';
import { badRequest, notFound, now } from '../lib/util.js';
import { createZip } from '../lib/zip.js';
import {
  sanitizeGame, gameChecks, designPrompt, levelPrompt, scriptPrompt, iconPrompt, parseDesign, parseLevelOutput, parseScript,
  designDoc, GENRES, LIMITS, countTiles,
} from '../../../shared/game.js';
import { rojoFiles, placeXml, allScripts, buildParts } from '../../../shared/roblox.js';

const safeName = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'game';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** The browser runtime, inlined into web exports so the exported game plays exactly like the play test. */
const RUNTIME_SOURCE = readFileSync(new URL('../../../shared/gameRuntime.js', import.meta.url), 'utf8').replace(/^export /gm, '');

/**
 * Game Studio. A game is an asset of type "game-project" whose versions hold the design, theme,
 * physics, tile levels and (for Roblox) the game systems and custom Luau scripts. The browser
 * play test runs the shared runtime; exports are a Rojo project, an .rbxlx place file, a
 * standalone web game and the editable JSON.
 */
export function gameService(db, { assets, generations }) {
  const require = (ownerId, id) => {
    const a = assets.get(ownerId, id);
    if (a.type !== 'game-project') throw notFound('Game');
    return a;
  };
  const docOf = (a) => sanitizeGame(a.current?.source);
  const checkRefs = (ownerId, g) => {
    if (g.roblox.iconAssetId && !(assets.get(ownerId, g.roblox.iconAssetId).current?.file?.mime ?? '').startsWith('image/')) throw badRequest('The game icon must be an image.');
  };
  const meta = (g, prev = {}) => {
    const tiles = g.levels.reduce((acc, l) => { const c = countTiles(l.rows); for (const k of 'oEC') acc[k] += c[k] ?? 0; return acc; }, { o: 0, E: 0, C: 0 });
    return { ...prev, target: g.target, genre: g.genre, title: g.title, levels: g.levels.length, coins: tiles.o, enemies: tiles.E, checkpoints: tiles.C, scripts: g.roblox.scripts.length };
  };
  const addVersion = async (ownerId, a, g, changes, generationId) => {
    const clean = sanitizeGame(g);
    checkRefs(ownerId, clean);
    await assets.addVersion(ownerId, a.id, { source: clean, changes, generationId });
    return assets.update(ownerId, a.id, { metadata: meta(clean, assets.get(ownerId, a.id).metadata) });
  };

  const svc = {
    list(ownerId, { projectId } = {}) { return assets.list(ownerId, { projectId, type: 'game-project', limit: 200 }).items; },
    get: require,

    async create(ownerId, { projectId, name, game }) {
      const clean = sanitizeGame(game);
      checkRefs(ownerId, clean);
      const { asset } = await assets.create(ownerId, { projectId, type: 'game-project', name, workspace: 'game', source: clean, metadata: meta(clean), tags: ['game', clean.target, clean.genre], changes: 'Created game' });
      return asset;
    },

    async save(ownerId, id, { game, changes }) {
      const a = require(ownerId, id);
      return addVersion(ownerId, a, game, changes || 'Edited game');
    },

    /** Checks, the Roblox part count and the generated scripts (for the editor's Roblox view). */
    build(ownerId, id) {
      const g = docOf(require(ownerId, id));
      return { checks: gameChecks(g), parts: buildParts(g).length, scripts: allScripts(g).map((s) => ({ name: s.name, kind: s.kind, custom: !!s.custom, lines: s.source.split('\n').length })) };
    },

    /**
     * Queues an AI step:
     *   design  title, pitch, design and new levels from a brief (text provider); levels are added
     *   level   one new level from a description (text provider)
     *   script  a custom Luau script from a description (text provider), checked before it is added
     *   icon    a square game icon (image provider)
     */
    generate(ownerId, id, { kind, brief = '', levels = 2, scriptKind = 'server', providerId, modelId }) {
      const a = require(ownerId, id);
      const g = docOf(a);
      const base = { projectId: a.projectId, workspace: 'game', providerId, modelId, subjectType: 'game-project', subjectId: a.id };
      const input = { purpose: 'game-attach', gameId: a.id, kind };
      const need = (what) => { if (brief.trim().length < 8) throw badRequest(`Describe the ${what} in a sentence or two.`); };
      if (kind === 'design') {
        need('game');
        if (g.levels.length >= LIMITS.levels) throw badRequest(`A game can have up to ${LIMITS.levels} levels.`);
        return generations.create(ownerId, { ...base, task: 'text', compiledPrompt: designPrompt(g, { brief, levels: Math.max(1, Math.min(4, +levels || 2)) }), input: { ...input, maxTokens: 8000, system: 'You are a senior game designer and level designer. You return only valid JSON that follows the given schema exactly.' } });
      }
      if (kind === 'level') {
        need('level');
        if (g.levels.length >= LIMITS.levels) throw badRequest(`A game can have up to ${LIMITS.levels} levels.`);
        return generations.create(ownerId, { ...base, task: 'text', compiledPrompt: levelPrompt(g, { brief }), input: { ...input, maxTokens: 4000, system: 'You are a senior level designer. You return only valid JSON that follows the given schema exactly.' } });
      }
      if (kind === 'script') {
        need('script');
        if (g.roblox.scripts.length >= LIMITS.scripts) throw badRequest(`A game can have up to ${LIMITS.scripts} custom scripts.`);
        const sk = ['server', 'client', 'module'].includes(scriptKind) ? scriptKind : 'server';
        return generations.create(ownerId, { ...base, task: 'text', compiledPrompt: scriptPrompt(g, { brief, kind: sk }), input: { ...input, scriptKind: sk, brief: brief.trim().slice(0, 500), maxTokens: 8000, system: 'You are an expert Roblox engineer who writes clean, secure, modern Luau. You return only valid JSON that follows the given schema exactly.' } });
      }
      if (kind === 'icon') {
        if (!g.title && !g.pitch && brief.trim().length < 3) throw badRequest('Give the game a title or pitch, or describe the icon.');
        return generations.create(ownerId, { ...base, task: 'text-to-image', compiledPrompt: iconPrompt(g, { extra: brief.trim() }),
          input: { ...input, aspect: 'square', count: 1, outputType: 'icon', outputName: `${a.name} · Game icon`, tags: ['game', 'icon'] } });
      }
      throw badRequest('Generate a design, a level, a script or an icon.');
    },

    /** Generation handler: applies validated output as a new version. Malformed output changes nothing. */
    async attachGenerated(ownerId, g, result, outputIds) {
      const a = require(ownerId, g.input.gameId);
      const game = docOf(a);
      const invalid = (e) => Object.assign(new Error(`${e.message} Nothing was changed. Try again or simplify the description.`), { code: 'invalid_output', retryable: true });
      let changes;
      if (g.input.kind === 'design') {
        let d;
        try { d = parseDesign(result.text); } catch (e) { throw invalid(e); }
        if (!game.title) game.title = d.title;
        if (!game.pitch) game.pitch = d.pitch;
        for (const [k, v] of Object.entries(d.design)) if (v && !game.design[k]) game.design[k] = v;
        const room = LIMITS.levels - game.levels.length;
        game.levels.push(...d.levels.slice(0, room));
        changes = `Designed ${Math.min(room, d.levels.length)} level${d.levels.length === 1 ? '' : 's'} from a brief`;
      } else if (g.input.kind === 'level') {
        let l;
        try { l = parseLevelOutput(result.text); } catch (e) { throw invalid(e); }
        game.levels.push(l);
        changes = `Added level "${l.name}"`;
      } else if (g.input.kind === 'script') {
        let s;
        try { s = parseScript(result.text, g.input.scriptKind); } catch (e) { throw invalid(e); }
        if (!s.description) s.description = g.input.brief;
        game.roblox.scripts.push(s);
        changes = `Added script ${s.name}`;
      } else {
        const aid = outputIds?.[0];
        if (!aid) return [];
        game.roblox.iconAssetId = aid;
        changes = 'Generated game icon';
      }
      await addVersion(ownerId, a, game, `${changes} (${g.provider} ${g.model})`, g.id);
      return [a.id];
    },

    /** Server exports: rojo (ZIP project with a ready-built place file), rbxlx, web (playable HTML ZIP) and json. */
    async exportFiles(ownerId, id, { format = 'rojo' } = {}) {
      const a = require(ownerId, id);
      const g = docOf(a);
      const base = safeName(g.title || a.name);
      const errors = gameChecks(g).filter((c) => c.severity === 'error');
      if (format !== 'json' && errors.length) throw badRequest(`Fix these first: ${errors.map((e) => e.message).join(' ')}`);
      if (format === 'json') return { name: `${base}-game.json`, buffer: Buffer.from(JSON.stringify({ format: 'creative-studio.game', schemaVersion: 1, exportedAt: now(), name: a.name, version: a.currentVersion, game: g }, null, 2)) };
      if (format === 'rbxlx') return { name: `${base}.rbxlx`, buffer: Buffer.from(placeXml(g, { name: a.name })) };
      if (format === 'rojo') {
        const entries = rojoFiles(g, { name: a.name, readme: robloxReadme(g, a.name, base) }).map((f) => ({ name: `${base}/${f.name}`, data: f.data }));
        entries.push({ name: `${base}/${base}.rbxlx`, data: placeXml(g, { name: a.name }) });
        entries.push({ name: `${base}/GAME_DESIGN.md`, data: designDoc(g, a.name) });
        await addIcon(ownerId, g, entries, `${base}/icon`);
        return { name: `${base}-roblox.zip`, buffer: createZip(entries) };
      }
      if (format === 'web') {
        const entries = [
          { name: `${base}/index.html`, data: webPage(g, a.name) },
          { name: `${base}/game.json`, data: JSON.stringify(g, null, 2) },
          { name: `${base}/GAME_DESIGN.md`, data: designDoc(g, a.name) },
        ];
        await addIcon(ownerId, g, entries, `${base}/icon`);
        return { name: `${base}-web.zip`, buffer: createZip(entries) };
      }
      throw badRequest('Game exports: rojo, rbxlx, web or json.');
    },
  };

  const addIcon = async (ownerId, g, entries, path) => {
    if (!g.roblox.iconAssetId) return;
    try {
      const { buffer, mime } = await assets.readCurrentBuffer(ownerId, g.roblox.iconAssetId);
      entries.push({ name: `${path}.${{ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[mime] ?? 'png'}`, data: buffer });
    } catch { /* icon deleted; the export goes ahead without it */ }
  };
  return svc;
}

function robloxReadme(g, name, base) {
  const scripts = allScripts(g);
  return `# ${g.title || name}

${g.pitch}

Made in Creative Studio (${GENRES[g.genre].name}, ${g.levels.length} level${g.levels.length === 1 ? '' : 's'}).

## Open it in Roblox Studio

**Quickest:** open \`${base}.rbxlx\` in Roblox Studio (File > Open from File), then press Play.

**With Rojo (for editing scripts in your own editor):**

1. Install Rojo 7 (https://rojo.space) and its Roblox Studio plugin.
2. In this folder run \`rojo serve\`, then connect from the Rojo plugin in Studio. Or build a place file with \`rojo build -o ${base}.rbxlx\`.

## Publish

1. In Studio: File > Publish to Roblox, and set the name, description and genre.
2. Upload \`icon.png\` (if included) as the experience icon on the Creator Dashboard.
${g.roblox.systems.saveData ? '3. Saving uses DataStores. To test saving in Studio, turn on Game Settings > Security > Enable Studio Access to API Services (the place must be published first).\n' : ''}
## What is in the place

- \`Workspace.Map\`: ${g.levels.length} level folder(s) of anchored parts. Parts are tagged with CollectionService tags (Coin, KillPart, Checkpoint, Goal, Enemy, JumpPad, Spawn) and carry attributes the scripts read (Stage, Level, MinX/MaxX, Power).
- \`ReplicatedStorage.Shared\`: \`Config\` (game settings) and the \`GameMessage\` RemoteEvent.
- Scripts:
${scripts.map((s) => `  - ${s.name} (${s.kind}${s.custom ? ', custom' : ''})`).join('\n')}

Physics: gravity ${g.physics.gravity}, walk speed ${g.physics.walkSpeed}, jump power ${g.physics.jumpPower} (set on Workspace and StarterPlayer). 1 tile in the editor = 4 studs.
`;
}

function webPage(g, name) {
  const title = esc(g.title || name);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<title>${title}</title>
<style>
  html, body { margin: 0; height: 100%; background: ${g.theme.sky}; font-family: system-ui, sans-serif; overflow: hidden; touch-action: none; }
  canvas { display: block; width: 100vw; height: 100vh; }
  .pad { position: fixed; bottom: 18px; display: flex; gap: 12px; }
  .pad.left { left: 18px; } .pad.right { right: 18px; }
  .pad button { width: 72px; height: 72px; border-radius: 50%; border: 0; background: rgba(0,0,0,.35); color: #fff; font-size: 28px; user-select: none; -webkit-user-select: none; }
  @media (hover: hover) and (pointer: fine) { .pad { display: none; } }
</style>
</head>
<body>
<canvas id="game" aria-label="${title}"></canvas>
<div class="pad left"><button data-k="left" aria-label="Left">◀</button><button data-k="right" aria-label="Right">▶</button></div>
<div class="pad right"><button data-k="jump" aria-label="Jump">▲</button></div>
<script>
${RUNTIME_SOURCE}
const GAME = ${JSON.stringify(g).replace(/</g, '\\u003c')};
const canvas = document.getElementById('game');
const run = runGame(canvas, GAME, { mode: 'web' });
canvas.addEventListener('pointerdown', () => { const s = run.sim(); if (s.state === 'won' || s.state === 'over') run.restart(0); });
for (const b of document.querySelectorAll('[data-k]')) {
  const k = b.dataset.k;
  const on = (e) => { e.preventDefault(); run.input[k] = true; };
  const off = (e) => { e.preventDefault(); run.input[k] = false; };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
}
</script>
</body>
</html>
`;
}

