# Architecture

## Overview

```
Browser (React)  ──HTTPS, session cookie──▶  Express API (/api)  ──▶  Services  ──▶  SQLite (metadata)
                                                     │                    │
                                                     │                    ├──▶  Storage driver (files on disk)
                                                     │                    └──▶  Generation queue ──▶ Provider adapters ──▶ OpenAI / Stability / Anthropic
```

Every module has one job, and workspaces never talk to providers or storage directly.

| Module | File | Responsibility |
|---|---|---|
| Database | `server/src/db/` | Schema, migrations-on-start, nested transactions (savepoints) |
| Authentication | `services/auth.js` | scrypt password hashing, hashed session tokens, profile and preferences |
| Projects | `services/projects.js` | Ownership checks, brief, workspaces, snapshots, duplicate |
| Assets and files | `services/assets.js`, `lib/filetypes.js`, `lib/storage.js` | Content-type detection, size limits, de-duplication by SHA-256, immutable versions |
| Version control | `services/versions.js` | Snapshots for projects, characters and brands; field-level diff; restore as a new version |
| Creative identities | `services/identities.js` | Characters and brands, linked assets by role (reference, artwork, approved, logo, element) |
| Art direction library | `services/library.js`, `catalog/styles.js` | 20 structured styles with substyles, influence blending, custom styles, palettes, templates |
| Prompt compilation | `services/promptCompiler.js` | Turns identity + style + palette into a provider prompt with fixed identity anchors |
| AI providers | `providers/` | Capability profiles, capability-based selection, normalised errors |
| Generation orchestration | `services/generations.js` | Background queue, status tracking, timeouts, retries, cost recording, recovery after restart |
| Exports | `services/exports.js`, `lib/zip.js`, `services/characterSheet.js` | Originals, JSON, SVG dossiers, ZIP bundles, export history |
| Graphic design | `shared/design.js`, `services/designs.js`, `lib/pdf.js` | Layered design documents stored as versioned assets, one renderer for editor and export, PDF wrapping |
| Website design | `shared/website.js`, `services/websites.js` | Component library, site documents as versioned assets, page generation, HTML and React source export |
| App design | `shared/appdesign.js`, `services/appDesigns.js` | Component library with constraints, screens and reusable components as versioned assets, prototype links, flow graph, accessibility audit, screen generation, HTML/React/tokens export |
| Music | `shared/music.js`, `services/music.js`, `client/src/lib/musicEngine.js`, `providers/elevenlabs.js` | Songs as versioned assets (tracks, patterns, sections, mix), music-theory pattern generator, MIDI export, Web Audio playback and offline rendering (WAV, stems), ElevenLabs music, sound effects and voice |
| Video | `shared/video.js`, `services/videos.js`, `client/src/lib/videoEngine.js`, `client/src/lib/media/`, `providers/runway.js` | Storyboards, timeline clips, text overlays and audio as versioned assets; storyboard, frame, clip and voiceover generation; one canvas renderer for preview and export; MP4, WebM and GIF encoding in the browser; storyboard ZIP and SRT |
| Image | `shared/photo.js`, `services/photos.js`, `lib/imagesize.js`, `client/src/lib/photoEngine.js` | Non-destructive photo edits as versioned assets: layers, masks, blend modes, crop, colour; AI layers and AI edits; one canvas renderer for preview and PNG/JPEG/WebP export |
| Game | `shared/game.js`, `shared/gameRuntime.js`, `shared/roblox.js`, `services/games.js` | Games as versioned assets: design, theme, physics, tile levels, Roblox systems and custom Luau scripts; shared play-test runtime and solver; Roblox parts, Luau, Rojo project and `.rbxlx` writer; web, Roblox and JSON exports |
| Marketing | `shared/marketing.js`, `shared/brand.js`, `services/campaigns.js` | Campaigns as versioned assets: brief, deliverables, schedule; plan, copy and key visual generation; campaign layouts built as Graphic Design documents; linked work in other workspaces; calendar, bundle, ICS and CSV exports |
| HTTP | `routes/index.js`, `lib/http.js` | Validation, rate limits, CSRF header, security headers, error mapping |

## Key decisions and trade-offs

**SQLite via `node:sqlite`.** No native build step and real foreign keys. Fine for a single
server; PostgreSQL is the upgrade path. All SQL is inside services, so the change is contained.

**Files outside the database.** Binary files live behind a storage driver (`put/get/stream`);
the database keeps metadata and references. An S3 or R2 driver needs only those methods.

**Versions are append-only.** Editing, generating a variation or restoring always adds a
version. Originals are never overwritten. Duplicating an asset shares the stored file.

**Background jobs in process.** Requests return `202` with a pending generation; clients poll
`GET /api/generations/:id`. Statuses: pending, processing, completed, failed, cancelled. On
restart, unfinished jobs are marked failed with a "retry" message. A separate worker process
is the next step when volume grows.

**Character consistency.** The identity (appearance, each garment, equipment, colours and
locked anchors) is compiled in a fixed order into every prompt; only style and framing change.
Approved and reference images are sent as image inputs when the provider supports editing
(OpenAI GPT-Image-2.5 / 2.6 Sunburst), which switches the task to `image-edit` automatically.

**No fabricated output.** If no provider supports a task or none is configured, the request
is stored as failed with `provider_not_configured` and the setting needed to activate it.

**Music is rendered in the browser.** Songs are structured documents (tracks of note patterns,
sections that choose a pattern and a level per track, a master bus). The same engine plays them
in real time and renders them offline with Web Audio, so the WAV mixdown and stems match what
was heard. The server validates and stores renders, and keeps the mixdown as a version of a
linked `music` asset so other workspaces can use it. MIDI is written on the server from the
same document. Pattern generation is deterministic music theory (scales, progressions, genre
rhythms), not AI. Complete tracks, sound effects and voiceovers come from audio providers and are
added as audio tracks; they are finished recordings, not editable parts.

**Video is rendered in the browser too.** A video is a document of clips, overlays and sounds;
one canvas renderer draws any moment of it for the preview and for export, and the same audio
scheduler feeds the live AudioContext and the offline mixdown. Export encodes frame by frame with
WebCodecs and muxes with small MP4, WebM and GIF writers in `client/src/lib/media/`, so there is
no server-side ffmpeg dependency and no third-party media library. The server validates renders by
content and keeps MP4 and WebM renders as versions of a linked `video` asset. A server render
worker is the upgrade path for very long or high-resolution films.

**One level, three builds.** Game levels are text rows of tiles in Roblox units (1 tile = 4
studs). The same rows drive the browser play test (`shared/gameRuntime.js`, which has no imports so
the web export can inline it), the solver that proves a level can be finished, and the Roblox build
(`shared/roblox.js`): parts with CollectionService tags and attributes, generated Luau systems that
act on those tags, a Rojo project and an `.rbxlx` written to match what Rojo builds.

**A campaign is a hub, not a copy.** Marketing Studio does not have its own canvas. Visual
deliverables are built as ordinary Graphic Design documents with brand roles, and landing pages,
videos, songs and photo edits are ordinary assets of those workspaces, so each is edited with
the full editor for its medium and appears in the shared library. The campaign stores links,
copy and schedule; rebuilding a design adds a version, and restoring a campaign never deletes
work it created. PNG renders record the design version they came from so a bundle never ships a
stale image.

**Photo edits never touch the photo.** An edit stores references to library images plus layer
transforms, masks (strokes, shapes and a fade, in each layer's own coordinates), crop and colour
settings. The browser composites it with canvas filters and blend modes and applies the global
colour pipeline (shared with the server tests in `shared/photo.js`). AI edits return a whole new
image as a layer above the original instead of relying on provider mask inpainting, so the
editor's own masks decide where the change applies and it can be removed at any time.

## Security

- Sessions: random 256-bit tokens, stored hashed, `HttpOnly`, `SameSite=Lax`, `Secure` in production.
- CSRF: mutating requests must send `X-CS-Client: 1`; no CORS is enabled.
- Every query is scoped by `owner_id`; cross-user access returns 404.
- Uploads: type detected from content, per-type size limits, SVGs with scripts rejected,
  files served with `nosniff` and a sandboxing CSP.
- Rate limits on sign-in, generation and upload.
- Provider keys are read from the server environment only. A test asserts they never appear
  in API responses or the client bundle.

## API for the future Creative Assistant

The assistant will use the same REST endpoints the UI uses. The main ones:

| Area | Endpoints |
|---|---|
| Projects | `GET/POST /api/projects`, `GET/PATCH/DELETE /api/projects/:id`, `POST /:id/duplicate`, `GET /:id/versions`, `GET /:id/versions/compare?a&b`, `POST /:id/versions/:n/restore`, `POST /:id/export` |
| Assets | `GET /api/assets?projectId&type&workspace&tag&favorite&approved&q`, `POST /api/assets/upload`, `POST /api/assets` (structured source), `PATCH /:id`, `POST /:id/versions`, `POST /:id/versions/:n/restore`, `GET /:id/compare`, `POST /:id/duplicate`, `GET /:id/file`, `POST /:id/export` |
| Characters | `GET/POST /api/characters`, `GET/PATCH /:id` (`saveVersion: true` snapshots), `POST /:id/generate`, `POST /:id/prompt`, `POST /:id/write`, `POST /:id/assets`, `POST /:id/duplicate`, versions, `GET /:id/sheet.svg`, `POST /:id/export` |
| Brands | Same shape as characters (without generate) |
| Designs | `GET/POST /api/designs`, `GET/PUT /:id`, `GET /:id/render.svg`, `POST /:id/export` (svg, json), `POST /:id/export-upload?format=png|jpeg|webp|pdf` |
| Websites | `GET/POST /api/websites`, `GET/PUT /:id`, `GET /:id/pages/:path` (sandboxed preview), `POST /:id/generate` (brief, pageId), `POST /:id/export` (zip, react, json) |
| App designs | `GET/POST /api/app-designs`, `GET/PUT /:id`, `GET /:id/audit`, `GET /:id/screens/:screenId` (sandboxed preview), `POST /:id/generate` (brief, screenId), `POST /:id/export` (zip, react, tokens, json) |
| Music | `GET/POST /api/music`, `GET/PUT /:id`, `POST /:id/generate` (kind music, sfx or voice; brief, durationSec, instrumental, voiceId), `POST /:id/export` (mid with optional trackId, json), `POST /:id/render-upload?format=wav|stems` |
| Videos | `GET/POST /api/videos`, `GET/PUT /:id`, `POST /:id/generate` (kind storyboard, frame, clip or voice; sceneId, brief, sceneCount, seconds, durationSec, voiceId), `POST /:id/export` (json, srt, storyboard), `POST /:id/render-upload?format=mp4|webm|gif` |
| Photo edits | `GET/POST /api/photos` (photo or fromAssetId), `GET /api/photos/image-size/:assetId`, `GET/PUT /:id`, `POST /:id/generate` (kind layer or edit; layerId, prompt, brandId), `POST /:id/export` (json), `POST /:id/render-upload?format=png|jpeg|webp` |
| Campaigns | `GET/POST /api/campaigns`, `GET/PUT /:id`, `GET /:id/linked`, `POST /:id/generate` (kind plan, copy or visual; deliverableIds, count, guidance), `POST /:id/build` (deliverableIds, rebuild), `POST /:id/export` (bundle, json, ics, csv), `POST /:id/render-upload?format=png|jpeg|webp|pdf&deliverableId=` |
| Libraries | `/api/styles` (+ `/resolve`), `/api/palettes`, `/api/templates`, `/api/catalog` |
| Generation | `POST /api/generations`, `GET /api/generations`, `GET /:id`, `POST /:id/retry`, `POST /:id/cancel`, `GET /api/providers` |

## Adding a provider

Create `server/src/providers/<name>.js` exporting `{ id, name, docs, envKeys, models, isConfigured, run }`
(see `providers/base.js`), check the provider's documentation for each capability you declare,
and add it to the list in `providers/registry.js`. Workspaces pick it up automatically by task.
