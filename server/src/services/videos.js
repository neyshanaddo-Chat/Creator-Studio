import { badRequest, notFound, now } from '../lib/util.js';
import { detectFileType } from '../lib/filetypes.js';
import { createZip } from '../lib/zip.js';
import {
  sanitizeVideo, sanitizeClip, sanitizeAudio, sanitizeScene, videoDuration, timeline, toSrt, storyboardPrompt, parseGeneratedStoryboard,
  scenePrompt, sceneStart, ASPECTS, SHOTS, CAMERAS, uid,
} from '../../../shared/video.js';

const safeName = (s) => String(s).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'video';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const RENDER_MIME = { mp4: 'video/mp4', webm: 'video/webm', gif: 'image/gif' };

/**
 * Video Studio projects. A video is an asset of type "video-project" whose versions hold the
 * storyboard, timeline clips, text overlays and audio. Frames are rendered and encoded in the
 * browser; renders are uploaded back, stored as versions of a linked "video" asset and recorded
 * in export history. Storyboards come from the text provider, scene frames from image providers,
 * clips from video providers and voiceovers from voice providers.
 */
export function videoService(db, { assets, generations, identities }) {
  const require = (ownerId, id) => {
    const a = assets.get(ownerId, id);
    if (a.type !== 'video-project') throw notFound('Video');
    return a;
  };
  const mimeOf = (ownerId, assetId) => assets.get(ownerId, assetId).current?.file?.mime ?? '';
  const checkRefs = (ownerId, v) => {
    for (const s of v.scenes) {
      if (s.assetId && !/^(image|video)\//.test(mimeOf(ownerId, s.assetId))) throw badRequest(`Scene "${s.title}" needs an image for its frame.`);
      if (s.videoAssetId && !mimeOf(ownerId, s.videoAssetId).startsWith('video/')) throw badRequest(`Scene "${s.title}" clip must be a video file.`);
    }
    for (const c of v.clips) {
      if (c.kind !== 'media') continue;
      if (!c.assetId) throw badRequest(`Clip "${c.name}" has no media.`);
      const m = mimeOf(ownerId, c.assetId);
      if (!/^(image|video)\//.test(m)) throw badRequest(`"${c.name}" is not an image or video file.`);
      c.mediaType = m.startsWith('video/') ? 'video' : 'image';
    }
    for (const x of v.audio) {
      if (!x.assetId) throw badRequest(`Audio "${x.name}" has no file.`);
      const m = mimeOf(ownerId, x.assetId);
      if (!(m.startsWith('audio/') && m !== 'audio/midi') && !m.startsWith('video/')) throw badRequest(`"${x.name}" is not an audio file.`);
    }
    if (v.brandId) identities.brands.get(ownerId, v.brandId);
  };
  const meta = (v, prev = {}) => ({ ...prev, aspect: v.aspect, fps: v.fps, seconds: Math.round(videoDuration(v) * 10) / 10, scenes: v.scenes.length, clips: v.clips.length, texts: v.texts.length, audio: v.audio.length });
  const docOf = (a) => sanitizeVideo(a.current?.source);
  const sceneOf = (v, sceneId) => { const s = v.scenes.find((x) => x.id === sceneId); if (!s) throw notFound('Scene'); return s; };

  const svc = {
    list(ownerId, { projectId } = {}) { return assets.list(ownerId, { projectId, type: 'video-project', limit: 200 }).items; },
    get: require,

    async create(ownerId, { projectId, name, video }) {
      const clean = sanitizeVideo(video);
      checkRefs(ownerId, clean);
      const { asset } = await assets.create(ownerId, { projectId, type: 'video-project', name, workspace: 'video', source: clean, metadata: meta(clean), tags: ['video', clean.aspect], changes: 'Created video' });
      return asset;
    },

    async save(ownerId, id, { video, changes }) {
      const a = require(ownerId, id);
      const clean = sanitizeVideo(video);
      checkRefs(ownerId, clean);
      await assets.addVersion(ownerId, id, { source: clean, changes: changes || 'Edited video' });
      return assets.update(ownerId, id, { metadata: meta(clean, a.metadata) });
    },

    /**
     * Queues a generation for this video:
     *   storyboard  scenes drafted from the brief (text provider)
     *   frame       a still for one scene (image provider)
     *   clip        a video clip for one scene, from its frame when it has one (video provider)
     *   voice       a voiceover from a scene's narration or a script (voice provider)
     * Results are attached to the video as a new version.
     */
    generate(ownerId, id, { kind, sceneId, brief = '', sceneCount = 5, seconds = 30, durationSec, voiceId, providerId, modelId }) {
      const a = require(ownerId, id);
      const v = docOf(a);
      const base = { projectId: a.projectId, workspace: 'video', providerId, modelId, subjectType: 'video-project', subjectId: a.id };
      const input = { purpose: 'video-attach', videoId: a.id, kind, sceneId: sceneId ?? null };
      if (kind === 'storyboard') {
        const brand = v.brandId ? identities.brands.get(ownerId, v.brandId) : null;
        const text = (brief || v.brief).trim();
        if (text.length < 5) throw badRequest('Describe the video in the brief first.');
        return generations.create(ownerId, { ...base, task: 'text', compiledPrompt: storyboardPrompt({ brief: text, name: a.name, aspect: v.aspect, seconds: Math.min(600, Math.max(5, +seconds || 30)), sceneCount: Math.min(20, Math.max(1, +sceneCount || 5)), brand, existing: v.scenes }),
          input: { ...input, maxTokens: 4000, system: 'You are a film director and storyboard artist. You return only valid JSON that follows the given schema exactly.' } });
      }
      if (kind === 'frame' || kind === 'clip') {
        const s = sceneOf(v, sceneId);
        const fromFrame = kind === 'clip' && s.assetId && mimeOf(ownerId, s.assetId).startsWith('image/');
        return generations.create(ownerId, { ...base, task: kind === 'frame' ? 'text-to-image' : 'video',
          compiledPrompt: [scenePrompt(s, { brief: v.brief, aspect: v.aspect, motion: kind === 'clip' }), brief.trim()].filter(Boolean).join(' '),
          input: { ...input, aspect: kind === 'frame' ? ASPECTS[v.aspect].image : ASPECTS[v.aspect].video, count: 1, outputType: kind === 'frame' ? 'image' : 'video', tags: ['video', kind],
            outputName: `${a.name} · ${s.title}${kind === 'frame' ? ' frame' : ' clip'}`, referenceAssetIds: fromFrame ? [s.assetId] : [],
            options: kind === 'clip' ? { durationSec: Math.round(durationSec ?? s.duration) } : undefined, timeoutMs: kind === 'clip' ? 900000 : undefined } });
      }
      if (kind === 'voice') {
        const s = sceneId ? sceneOf(v, sceneId) : null;
        const script = (brief || s?.voiceover || '').trim();
        if (script.length < 3) throw badRequest(s ? 'Write the scene\'s voiceover first.' : 'Write the script to read.');
        return generations.create(ownerId, { ...base, task: 'voice', compiledPrompt: script,
          input: { ...input, outputType: 'audio', tags: ['video', 'voiceover'], outputName: `${a.name} · Voiceover${s ? `: ${s.title}` : ''}`, options: { voiceId }, script, timeoutMs: 120000 } });
      }
      throw badRequest('Generate a storyboard, frame, clip or voice.');
    },

    /** Generation handler: applies a storyboard, or attaches a generated frame, clip or voiceover. */
    async attachGenerated(ownerId, g, result, outputIds) {
      const a = require(ownerId, g.input.videoId);
      const v = docOf(a);
      let changes;
      if (g.input.kind === 'storyboard') {
        let scenes;
        try { scenes = parseGeneratedStoryboard(result.text); } catch (e) {
          throw Object.assign(new Error(`${e.message} Nothing was changed. Try again or simplify the brief.`), { code: 'invalid_output', retryable: true });
        }
        // Keep frames of scenes with the same title, so a redraft does not lose generated art.
        const prev = new Map(v.scenes.map((s) => [s.title.toLowerCase(), s]));
        v.scenes = scenes.map((s) => ({ ...s, assetId: prev.get(s.title.toLowerCase())?.assetId ?? null }));
        changes = `Generated storyboard, ${scenes.length} scenes`;
      } else {
        const aid = outputIds?.[0];
        if (!aid) return [];
        const s = g.input.sceneId ? v.scenes.find((x) => x.id === g.input.sceneId) : null;
        if (g.input.kind === 'frame' || g.input.kind === 'clip') {
          if (!s) throw Object.assign(new Error('The scene was deleted while generating. The result is in the asset library.'), { code: 'invalid_input' });
          if (g.input.kind === 'frame') s.assetId = aid; else s.videoAssetId = aid;
          const c = v.clips.find((x) => x.sceneId === s.id);
          const seconds = g.input.kind === 'clip' ? Number(result.usage?.seconds) || s.duration : null;
          // The scene's timeline clip shows the new clip, or the new frame unless a clip is already there.
          if (c && (g.input.kind === 'clip' || !s.videoAssetId)) Object.assign(c, sanitizeClip({ ...c, kind: 'media', assetId: aid, mediaType: g.input.kind === 'clip' ? 'video' : 'image', in: 0, srcDuration: seconds, duration: seconds ? Math.min(c.duration, seconds) : c.duration }));
          changes = `Generated ${g.input.kind} for "${s.title}"`;
        } else {
          const start = s ? (sceneStart(v, s.id) ?? 0) : 0;
          v.audio.push(sanitizeAudio({ id: uid('aud'), kind: 'voice', name: s ? `Voiceover: ${s.title}` : 'Voiceover', assetId: aid, start: start + (s ? 0.2 : 0), sceneId: s?.id ?? null }));
          for (const x of v.audio) if (x.kind === 'music') x.duck = true;
          changes = `Generated voiceover${s ? ` for "${s.title}"` : ''}`;
        }
      }
      const clean = sanitizeVideo(v);
      await assets.addVersion(ownerId, a.id, { source: clean, changes: `${changes} (${g.provider} ${g.model})`, generationId: g.id });
      assets.update(ownerId, a.id, { metadata: meta(clean, a.metadata) });
      return [a.id];
    },

    /**
     * Server-side exports:
     *   json        the editable video document
     *   srt         captions from the text overlays
     *   storyboard  ZIP with a printable storyboard.html, the scene frames, scenes.csv and captions
     */
    async exportFiles(ownerId, id, { format = 'json' } = {}) {
      const a = require(ownerId, id);
      const v = docOf(a);
      const base = safeName(a.name);
      if (format === 'json') return { name: `${base}-video.json`, buffer: Buffer.from(JSON.stringify({ format: 'creative-studio.video', schemaVersion: 1, exportedAt: now(), name: a.name, version: a.currentVersion, video: v }, null, 2)) };
      if (format === 'srt') {
        if (!v.texts.length) throw badRequest('Add text overlays to export captions.');
        return { name: `${base}.srt`, buffer: Buffer.from(toSrt(v)) };
      }
      if (format === 'storyboard') {
        if (!v.scenes.length) throw badRequest('Add scenes to the storyboard first.');
        const files = [];
        const starts = new Map(timeline(v).filter((x) => x.clip.sceneId).map((x) => [x.clip.sceneId, x.start]));
        const cards = [];
        for (const [i, s] of v.scenes.entries()) {
          let img = '';
          if (s.assetId) {
            try {
              const { buffer, mime } = await assets.readCurrentBuffer(ownerId, s.assetId);
              if (mime.startsWith('image/')) { const n = `frames/${String(i + 1).padStart(2, '0')}.${mime.split('/')[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg')}`; files.push({ name: n, data: buffer }); img = `<img src="${n}" alt="${esc(s.title)}">`; }
              else img = '<div class="ph">Video clip</div>';
            } catch { img = '<div class="ph">Missing frame</div>'; }
          } else img = '<div class="ph">No frame yet</div>';
          cards.push(`<article><div class="frame">${img}</div><h2>${i + 1}. ${esc(s.title)}</h2><p class="meta">${esc(SHOTS[s.shot])} · ${esc(CAMERAS[s.camera])} · ${s.duration}s${starts.has(s.id) ? ` · at ${fmt(starts.get(s.id))}` : ''}</p><p>${esc(s.description)}</p>${s.voiceover ? `<p class="vo">VO: “${esc(s.voiceover)}”</p>` : ''}${s.notes ? `<p class="notes">${esc(s.notes)}</p>` : ''}</article>`);
        }
        const ratio = ASPECTS[v.aspect];
        const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(a.name)} storyboard</title><style>
body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#111;background:#fff}h1{margin:0 0 4px}.sub{color:#555;margin:0 0 20px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:18px}article{break-inside:avoid;border:1px solid #ddd;border-radius:8px;padding:10px}
.frame{aspect-ratio:${ratio.w}/${ratio.h};background:#eee;border-radius:4px;overflow:hidden;display:flex;align-items:center;justify-content:center}.frame img{width:100%;height:100%;object-fit:cover}
.ph{color:#888}h2{font-size:15px;margin:8px 0 2px}.meta{color:#666;font-size:12px;margin:0 0 6px}.vo{font-style:italic}.notes{color:#555;font-size:12px}
@media print{body{margin:10mm}main{grid-template-columns:repeat(3,1fr)}}</style></head><body><h1>${esc(a.name)}</h1>
<p class="sub">${esc(ratio.label)} · ${v.scenes.length} scenes · ${fmt(v.scenes.reduce((n, s) => n + s.duration, 0))}${v.brief ? ` · ${esc(v.brief)}` : ''}</p><main>${cards.join('')}</main></body></html>`;
        const csv = ['#,title,shot,camera,seconds,description,voiceover', ...v.scenes.map((s, i) => [i + 1, s.title, SHOTS[s.shot], CAMERAS[s.camera], s.duration, s.description, s.voiceover].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','))].join('\n');
        files.unshift({ name: 'storyboard.html', data: Buffer.from(html) }, { name: 'scenes.csv', data: Buffer.from(csv) });
        if (v.texts.length) files.push({ name: `${base}.srt`, data: Buffer.from(toSrt(v)) });
        return { name: `${base}-storyboard.zip`, buffer: createZip(files.map((f) => ({ name: `${base}-storyboard/${f.name}`, data: f.data }))) };
      }
      throw badRequest('Server video exports: json, srt or storyboard. MP4, WebM and GIF are rendered in the browser.');
    },

    /**
     * Stores a browser render (MP4, WebM or GIF). MP4 and WebM renders also become a new version
     * of the video's linked "video" asset, so other workspaces can use the finished film.
     */
    async recordRender(ownerId, id, { format, buffer }) {
      const a = require(ownerId, id);
      const type = detectFileType(buffer);
      if (!RENDER_MIME[format]) throw badRequest('Rendered videos are mp4, webm or gif.');
      if (type.mime !== RENDER_MIME[format]) throw badRequest(`A ${format.toUpperCase()} file was expected.`);
      let renderAssetId = null;
      if (format !== 'gif') {
        const existing = a.metadata?.renderAssetId;
        let r = null;
        try { r = existing ? assets.get(ownerId, existing) : null; } catch { r = null; }
        const note = `Render of video version ${a.currentVersion} (${format.toUpperCase()})`;
        if (r) await assets.addVersion(ownerId, r.id, { buffer, originalName: `render.${format}`, changes: note });
        else r = (await assets.create(ownerId, { projectId: a.projectId, type: 'video', name: `${a.name} (render)`, workspace: 'video', tags: ['video', 'render'], metadata: { videoId: a.id }, buffer, originalName: `render.${format}`, changes: note })).asset;
        renderAssetId = r.id;
        if (existing !== r.id) assets.update(ownerId, a.id, { metadata: { ...a.metadata, renderAssetId: r.id } });
      }
      return { name: `${safeName(a.name)}-v${a.currentVersion}.${format}`, renderAssetId };
    },
  };
  return svc;
}
