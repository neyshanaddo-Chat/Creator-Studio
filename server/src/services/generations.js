import { newId, now, parseJson, notFound, AppError, badRequest } from '../lib/util.js';
import { WORKSPACE_IDS } from '../catalog/workspaces.js';
import { ASSET_TYPES } from '../lib/filetypes.js';

const genOut = (r) => r && ({
  id: r.id, projectId: r.project_id, workspace: r.workspace, task: r.task, provider: r.provider, model: r.model,
  input: parseJson(r.input, {}), compiledPrompt: r.compiled_prompt, subjectType: r.subject_type, subjectId: r.subject_id,
  status: r.status, outputAssetIds: parseJson(r.output_asset_ids, []), outputText: r.output_text,
  cost: parseJson(r.cost, null), error: parseJson(r.error, null),
  createdAt: r.created_at, startedAt: r.started_at, completedAt: r.completed_at,
});

/**
 * Generation orchestration. A request is recorded as pending, then runs in a background
 * queue so the API returns immediately. Clients poll GET /api/generations/:id.
 */
export function generationService(db, { registry, assets, projects, identities, env, log = () => {} }) {
  const concurrency = Math.max(1, Number(env.GENERATION_CONCURRENCY) || 2);
  const timeoutMs = Math.max(5000, Number(env.GENERATION_TIMEOUT_MS) || 180000);
  const queue = [];
  const waiters = new Map();
  const controllers = new Map();
  let running = 0;
  let stopped = false;
  /** Post-processors for structured text results, keyed by input.purpose (e.g. website pages). */
  const handlers = {};

  const row = (ownerId, id) => {
    const r = db.prepare('SELECT * FROM generations WHERE id = ? AND owner_id = ?').get(id, ownerId);
    if (!r) throw notFound('Generation');
    return r;
  };
  const setStatus = (id, fields) => {
    const cols = Object.keys(fields);
    db.prepare(`UPDATE generations SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => fields[c]), id);
  };
  const settle = (id) => {
    for (const fn of waiters.get(id) ?? []) fn();
    waiters.delete(id);
  };

  async function execute(job) {
    const { id, ownerId } = job;
    const g = genOut(db.prepare('SELECT * FROM generations WHERE id = ?').get(id));
    if (!g || g.status !== 'pending') return settle(id);
    setStatus(id, { status: 'processing', started_at: now() });
    const provider = registry.get(g.provider);
    const controller = new AbortController();
    controllers.set(id, controller);
    const stillProcessing = () => !stopped && db.prepare('SELECT status FROM generations WHERE id = ?').get(id)?.status === 'processing';
    try {
      const referenceImages = [];
      for (const assetId of g.input.referenceAssetIds ?? []) {
        const { buffer, mime } = await assets.readCurrentBuffer(ownerId, assetId);
        if (mime.startsWith('image/') && mime !== 'image/svg+xml') referenceImages.push({ buffer, mime, name: `${assetId}.${mime.split('/')[1]}` });
      }
      const result = await provider.run({
        task: g.task, model: g.model, prompt: g.compiledPrompt, negativePrompt: g.input.negativePrompt,
        aspect: g.input.aspect, count: g.input.count, referenceImages, system: g.input.system, maxTokens: g.input.maxTokens, options: g.input.options ?? {},
      }, { env, signal: AbortSignal.any([AbortSignal.timeout(Math.min(900000, Math.max(timeoutMs, Number(g.input.timeoutMs) || 0))), controller.signal]) });
      // The job may have been cancelled, recovered or shut down while the provider was working.
      if (!stillProcessing()) return;

      const outputIds = [];
      const outputs = [...(result.images ?? []), ...(result.audio ?? []), ...(result.video ?? [])];
      for (const [i, img] of outputs.entries()) {
        const meta = { generationId: id, provider: g.provider, model: g.model, prompt: g.compiledPrompt, styleName: g.input.styleName ?? null };
        if (g.input.targetAssetId) {
          const a = await assets.addVersion(ownerId, g.input.targetAssetId, { buffer: img.buffer, changes: g.input.changeNote ?? `Generated variation (${g.input.styleName ?? g.model})`, isVariation: true, generationId: id });
          if (!outputIds.includes(a.id)) outputIds.push(a.id);
        } else {
          const { asset } = await assets.create(ownerId, {
            projectId: g.projectId, type: g.input.outputType ?? 'image', workspace: g.workspace,
            name: `${g.input.outputName ?? 'Generated image'}${(outputs.length > 1) ? ` ${i + 1}` : ''}`,
            tags: g.input.tags ?? [], metadata: meta, buffer: img.buffer, originalName: `generated.${{ 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'video/mp4': 'mp4', 'video/webm': 'webm' }[img.mime] ?? 'png'}`, changes: 'Generated', generationId: id,
          });
          outputIds.push(asset.id);
        }
      }
      if (g.input.purpose && handlers[g.input.purpose]) {
        const ids = await handlers[g.input.purpose](ownerId, g, result, [...outputIds]);
        if (!stillProcessing()) return;
        for (const aid of ids ?? []) if (!outputIds.includes(aid)) outputIds.push(aid);
      }
      if (g.subjectType === 'character' && g.subjectId) {
        for (const aid of outputIds) {
          try { identities.characters.linkAsset(ownerId, g.subjectId, aid, 'artwork'); } catch (err) { log('warn', 'link failed', err.message); }
        }
      }
      setStatus(id, {
        status: 'completed', completed_at: now(), output_asset_ids: JSON.stringify(outputIds), output_text: result.text ?? null,
        cost: JSON.stringify(result.cost ?? (result.usage ? { amount: null, currency: null, basis: 'usage only', usage: result.usage } : null)),
        model: result.model ?? g.model,
      });
    } catch (err) {
      if (!stillProcessing()) return;
      const error = {
        code: err.code ?? 'internal_error',
        message: err.code ? err.message : 'The generation failed because of an unexpected server error.',
        retryable: !!err.retryable,
      };
      if (!err.code) log('error', 'generation crashed', err);
      setStatus(id, { status: 'failed', completed_at: now(), error: JSON.stringify(error) });
    } finally {
      controllers.delete(id);
      settle(id);
    }
  }

  function pump() {
    while (!stopped && running < concurrency && queue.length) {
      const job = queue.shift();
      running++;
      execute(job).finally(() => { running--; pump(); });
    }
  }

  const svc = {
    registerHandler(purpose, fn) { handlers[purpose] = fn; },
    /**
     * Records a generation request and queues it. If no provider can serve it, the request is
     * still recorded (as failed) so the history shows what was attempted and why it did not run.
     */
    create(ownerId, req) {
      const { projectId = null, workspace, task, providerId, modelId, compiledPrompt, input = {}, subjectType = null, subjectId = null } = req;
      if (!WORKSPACE_IDS.includes(workspace)) throw badRequest('Unknown workspace.');
      if (projectId) projects.require(ownerId, projectId);
      if (!compiledPrompt?.trim()) throw badRequest('A prompt is required.');
      if (compiledPrompt.length > 30000) throw badRequest('The prompt is too long.');
      if (input.outputType && !ASSET_TYPES.includes(input.outputType)) throw badRequest('Unknown output asset type.');
      for (const aid of input.referenceAssetIds ?? []) assets.get(ownerId, aid);
      if (input.targetAssetId) assets.get(ownerId, input.targetAssetId);
      const id = newId('gen');
      let selection = null;
      let error = null;
      try { selection = registry.select(task, { providerId, modelId }); } catch (err) {
        if (!(err instanceof AppError)) throw err;
        if (err.status === 400) throw err;
        error = { code: err.code, message: err.message, action: err.extra?.action ?? null, retryable: false };
      }
      db.prepare(`INSERT INTO generations (id, owner_id, project_id, workspace, task, provider, model, input, compiled_prompt, subject_type, subject_id, status, error, created_at, completed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, ownerId, projectId, workspace, task, selection?.provider.id ?? providerId ?? null, selection?.model.id ?? modelId ?? null,
        JSON.stringify(input), compiledPrompt, subjectType, subjectId, selection ? 'pending' : 'failed', error ? JSON.stringify(error) : null, now(), selection ? null : now());
      if (selection) { queue.push({ id, ownerId }); setImmediate(pump); }
      return svc.get(ownerId, id);
    },
    get(ownerId, id) { return genOut(row(ownerId, id)); },
    list(ownerId, { projectId, workspace, status, subjectId, limit = 30, offset = 0 } = {}) {
      let sql = 'FROM generations WHERE owner_id = ?';
      const p = [ownerId];
      if (projectId) { sql += ' AND project_id = ?'; p.push(projectId); }
      if (workspace) { sql += ' AND workspace = ?'; p.push(workspace); }
      if (status) { sql += ' AND status = ?'; p.push(status); }
      if (subjectId) { sql += ' AND subject_id = ?'; p.push(subjectId); }
      const total = db.prepare('SELECT COUNT(*) AS n ' + sql).get(...p).n;
      return { items: db.prepare('SELECT * ' + sql + ' ORDER BY created_at DESC LIMIT ? OFFSET ?').all(...p, Math.min(limit, 100), offset).map(genOut), total };
    },
    retry(ownerId, id) {
      const g = svc.get(ownerId, id);
      if (!['failed', 'cancelled'].includes(g.status)) throw badRequest('Only failed or cancelled generations can be retried.');
      return svc.create(ownerId, { projectId: g.projectId, workspace: g.workspace, task: g.task, compiledPrompt: g.compiledPrompt, input: g.input, subjectType: g.subjectType, subjectId: g.subjectId });
    },
    cancel(ownerId, id) {
      const g = svc.get(ownerId, id);
      if (g.status !== 'pending') throw badRequest('Only pending generations can be cancelled.');
      setStatus(id, { status: 'cancelled', completed_at: now() });
      const i = queue.findIndex((j) => j.id === id);
      if (i >= 0) queue.splice(i, 1);
      settle(id);
      return svc.get(ownerId, id);
    },
    /** Jobs do not survive a restart; mark them failed so nothing looks stuck. */
    recoverInterrupted() {
      db.prepare(`UPDATE generations SET status = 'failed', completed_at = ?, error = ? WHERE status IN ('pending', 'processing')`)
        .run(now(), JSON.stringify({ code: 'interrupted', message: 'The server restarted before this generation finished. Retry it.', retryable: true }));
    },
    /** Stops the queue and aborts running provider calls (graceful shutdown). */
    shutdown() {
      stopped = true;
      queue.length = 0;
      for (const c of controllers.values()) c.abort();
    },
    /** Resolves when the generation leaves the queue (used by tests). */
    waitFor(id) {
      const r = db.prepare('SELECT status FROM generations WHERE id = ?').get(id);
      if (!r || !['pending', 'processing'].includes(r.status)) return Promise.resolve();
      return new Promise((resolve) => waiters.set(id, [...(waiters.get(id) ?? []), resolve]));
    },
    usageSummary(ownerId) {
      const rows = db.prepare(`SELECT provider, status, COUNT(*) AS n, cost FROM generations WHERE owner_id = ? GROUP BY provider, status`).all(ownerId);
      const spend = db.prepare(`SELECT SUM(json_extract(cost, '$.amount')) AS total FROM generations WHERE owner_id = ? AND status = 'completed'`).get(ownerId);
      return { byProvider: rows.map((r) => ({ provider: r.provider, status: r.status, count: r.n })), estimatedSpendUsd: spend?.total ?? 0 };
    },
  };
  return svc;
}
