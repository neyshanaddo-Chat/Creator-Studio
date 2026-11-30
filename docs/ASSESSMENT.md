# Creative Studio: initial assessment and roadmap

Date: 2026-11-30

## 1. Existing architecture

No existing Creative Studio codebase was found. The owner's GitHub account holds
unrelated apps (cards, clock, rostering, project manager and similar) and the linked
computer had no project folder attached. This is therefore a new codebase. Nothing
was rebuilt or replaced.

## 2. Reusable functionality

Nothing from an existing app. To keep the dependency footprint small, the build
reuses what the runtime already provides:

| Need | Choice | Why |
|---|---|---|
| Database | SQLite through Node's built-in `node:sqlite` | No native build step, single file, real SQL with foreign keys. The data layer sits behind services, so PostgreSQL can replace it later. |
| Password hashing | Node `crypto.scrypt` | Built in and memory-hard. |
| HTTP | Express 5 | Small, well-known, easy to extend. |
| Frontend | React 18 + Vite + React Router | Fast build, component model suits the workspace editors. |
| Styling | Hand-written CSS with design tokens | No UI kit lock-in. The tokens double as the in-app design system. |
| File storage | Local disk driver behind a storage interface | Swappable for S3/R2 by adding one driver. |
| Image conversion for exports | Browser canvas | Avoids a native image library on the server. |

## 3. Missing functionality (built in this phase)

Everything in Phase 1: layout and navigation, dashboard, authentication, projects,
the universal asset library with file versions, character and brand identities,
the art style, palette, typography and material libraries, version control for
assets and identities, file storage with validation and de-duplication, the
provider-agnostic AI layer with background jobs, generation history and exports.
Phase 2 starts with the Character Design workspace.

## 4. Technical limitations and trade-offs

- **SQLite** is right for one server and early growth. Multi-instance hosting
  needs PostgreSQL. All SQL lives in `server/src/services`, so the swap is contained.
- **Background jobs** run in an in-process queue with status stored in the
  database. Jobs interrupted by a restart are marked failed, never silently lost.
  A separate worker (for example a Redis-backed queue) is the next step for scale.
- **Local disk storage** must be on a backed-up volume in production.
- **No AI keys are connected yet.** Real adapters exist for OpenAI Images, Stability
  AI and Anthropic (text). Without keys, generation fails with a clear message that
  names the missing setting. No fake results are produced.
- **Server-side thumbnails** are not generated yet. The browser creates previews
  for uploads; generated images use the original with lazy loading.

## 5. Implementation sequence

1. Phase 1: shared foundation (this milestone).
2. Phase 2: Character Design (started in this milestone), then Graphic Design
   canvas, then Website builder.
3. Phase 3: App Design, Music, Video, Image, Marketing studios on the same services.
4. Phase 4: advanced editing, more providers, animation, transformation pipelines.

The future Creative Assistant will use the same REST services the UI uses
(`/api/projects`, `/api/assets`, `/api/characters`, `/api/generations` and so on),
documented in `docs/ARCHITECTURE.md`.
