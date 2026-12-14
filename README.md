# Creator Studio

One creative production environment for characters, brands, websites, apps, music, video,
images and marketing. Eight specialist workspaces share one project system, asset library,
set of creative identities, style library and AI provider layer.

## Status

Phase 1 (shared foundation) and Phase 2 are complete and tested. **Character Design**
**Graphic Design** (layered canvas with brand identities and PNG, JPEG, WebP, PDF, SVG exports)
and **Website Design** (component-based pages, responsive preview, AI page generation, static HTML
and React source export) work end to end. In Phase 3, **App Design**, **Music Studio**, **Video
Studio** and **Image Studio** (non-destructive layers, masks, blend modes, crop and straighten,
colour grading, AI layers and AI edits, PNG/JPEG/WebP export) and **Marketing Studio** (campaign
briefs, coordinated deliverables built from brand layouts, reusable templates, a content
calendar and campaign bundles) are complete. **Game Studio** (Phase 4) adds a level editor, a
browser play test with a "prove it's beatable" bot, and a Roblox build: Luau game systems, a Rojo
project and a ready-to-open `.rbxlx` place file, plus a standalone web game export.
See [docs/DEVLOG.md](docs/DEVLOG.md).

## Run it

Requires Node.js 22.13 or newer (uses the built-in `node:sqlite`).

```bash
npm install
cp .env.example .env        # add provider keys here (optional)
npm run build               # builds the client into client/dist
npm start                   # API + built client on http://localhost:4000
```

For development with hot reload: `npm run dev` (API on :4000, client on :5173 with a proxy).

## Activating AI generation

Nothing is simulated. Without keys, generation requests are recorded and fail with a message
that names the missing setting. Add any of these to `.env` and restart:

| Setting | Provider | Enables |
|---|---|---|
| `OPENAI_API_KEY` | OpenAI Images (`gpt-image-2.5-sunburst`, `gpt-image-2.6-sunburst`) | Text-to-image and reference-image editing (used for character consistency) |
| `STABILITY_API_KEY` | Stability AI (Stable Image Core / Ultra) | Text-to-image |
| `ANTHROPIC_API_KEY` | Anthropic Claude | Drafting character personality and history; generating website pages and app screens |
| `ELEVENLABS_API_KEY` (+ `ELEVENLABS_VOICE_ID` for voiceovers) | ElevenLabs | Complete music tracks, sound effects and voiceovers in Music Studio and Video Studio |
| `RUNWAY_API_KEY` | Runway (Gen-4.5, Veo 3.1) | Video clips from text or from a storyboard frame in Video Studio |

Keys stay on the server and are never sent to the browser.

## Tests

```bash
npm test                    # 34 server integration tests (auth, ownership, projects, assets,
                            # versions, identities, styles, generations, exports, persistence)
npm run e2e:servers &       # then, in another shell:
npm run e2e                 # browser workflow checks with Playwright
```

## Layout

```
server/   Express API, SQLite schema, services, provider adapters, tests
client/   React + Vite app (dashboard, workspaces, libraries, settings)
shared/   Code used by both server and client (design and website models and renderers)
e2e/      Browser workflow scripts and their test server
docs/     Assessment, architecture and development log
```
