# Development log

## Milestone 2: Graphic Design canvas (2026-11-30)

**Current milestone:** Phase 2, second workspace complete. Website Design is next.

### Completed features

- Designs are assets of type `design` (originating workspace `graphic`). Each save adds a version
  holding the layered document plus a JPEG preview for grids, so designs appear in the asset
  library, project bundles, duplication and version history like everything else.
- Editor: text, rectangles, ellipses, lines and images; drag to move with snapping to the canvas
  and other layers (guides shown); eight resize handles (Shift keeps proportions); rotation,
  opacity, corner radius, borders; typography (font, size, weight, line height, letter spacing,
  alignment, italic, uppercase); image fit and masks (rounded, circle); layer list with hide,
  lock, rename and reorder; align to canvas; duplicate and delete; undo and redo; keyboard
  shortcuts; zoom and fit; unsaved-changes guard.
- Brand application: colours can be linked to a brand role and fonts to the brand heading or
  body font. Choosing a brand recolours and re-fonts every linked layer. Brand logo insert.
- Eight canvas presets plus custom sizes; three starting layouts that adopt the brand.
- Exports: PNG, JPEG, WebP and PDF rendered at full size in the browser with fonts and images
  embedded; standalone SVG and editable JSON from the server. All recorded in export history.
- One renderer (`shared/design.js`) is used by the editor and the server, so exports match the
  canvas. The editor measures text with real fonts and stores the wrapped lines with each save.

### Files changed

New: `shared/design.js`, `server/src/services/designs.js`, `server/src/lib/pdf.js`,
`server/test/design.test.js`, `client/src/pages/DesignEditor.jsx`, `client/src/lib/designRaster.js`,
`e2e/design.mjs`, `e2e/fixture.png`. Changed: exports service (design exports, designs in project
bundles), routes (`/api/designs`), asset types, workspace catalog, CSP (`connect-src` allows Google
Fonts so exports can embed fonts), Graphic Design page (Designs and Brand identities tabs), styles.

### Tests performed

- `npm test`: 20 server tests pass (3 new: document sanitising and brand roles; the full design
  workflow with versions, restore, SVG, JSON, PNG and PDF exports and project bundle; ownership,
  cross-user image placement and non-image placement are rejected).
- `e2e/design.mjs` in Chromium: create from layout with brand, edit text, drag with undo and redo,
  align, reorder, brand swatch, upload and mask an image, save a version, download PNG, PDF and SVG
  and check their bytes, restore version 1, preview in the list and asset library, phone width
  without overflow, no console errors. Existing workflow and no-provider checks still pass.

### Outstanding issues

- Single selection only; no multi-select or grouping yet.
- Effects (shadows, blur, gradients) and free-form vector paths are not implemented yet.
- PDF export is a full-resolution raster page, not vector.
- Exports need network access to Google Fonts to embed fonts; offline they fall back to system fonts.

### Next actions

1. Website Design: generate a page, edit components, responsive preview, export source.
2. Multi-select, groups and effects in the design editor.


## Milestone 1: shared foundation and Character Design (2026-11-30)

**Current milestone:** Phase 1 complete; Phase 2 started with Character Design.

### Completed features

Phase 1, shared foundation:

- Application layout, sidebar navigation for all 8 workspaces plus Projects, Asset Library,
  Style Library and Settings; current-project switcher; responsive down to phone width.
- Dashboard: recent projects, recently edited assets, create project, workspace tiles,
  saved templates, favourite assets, recent exports, generation history, provider warning.
- Authentication: register, sign in, sign out, change password, preferences (theme, simple or
  advanced mode). First account becomes admin.
- Projects: create, edit, brief, category, workspaces, archive, soft delete, duplicate (with
  characters, brands and assets), version history, compare, restore, ZIP export.
- Universal asset library: upload with content validation and limits, de-duplication,
  17 asset types, tags, favourites, approval, search and filters with pagination,
  version history, compare, restore, duplicate, cross-workspace reuse, structured-source assets.
- Creative identities: characters and brands with versioned snapshots and linked assets.
- Style library: 20 structured art styles (12 fields each) with substyles, influence blending,
  custom styles; 12 preset palettes plus custom palettes with roles, HEX, saturation,
  brightness, contrast and finish; typography library; materials.
- File storage behind a driver interface.
- AI provider layer: capability profiles, capability-based selection, manual model choice,
  adapters for OpenAI Images, Stability AI and Anthropic, normalised errors.
- Generation orchestration: background queue, statuses, timeouts, retries, cost and usage
  recording, restart recovery, graceful shutdown.
- Exports: original files, browser conversion to PNG, JPEG and WebP, JSON records, character
  JSON, SVG dossier sheets, character packs and project bundles as ZIP; export history.

Phase 2, Character Design (first complete workflow):

- Create from blank or template (Street runner, Cyber ronin, Ember knight); 11 character types.
- Appearance (10 attributes plus markings and cybernetics), individual garments per slot with
  material and colour, equipment with attachments, presentation, pose, expression, camera.
- Art style, substyle, influences and colour scheme per character.
- Consistency anchors; approved and reference images sent to providers that accept images.
- Generate artwork, style transformation as a variation of existing artwork, approve.
- Save identity versions, compare, restore, duplicate identity, save as template.
- Draft personality and history with a text provider.
- Live dossier sheet (works without AI) and exports.

Also: Graphic Design brand identity editor (colours, typography, visual style, guidelines,
logo and elements, versions); Image Studio generation with style, palette, brand and references;
honest workspace pages for Website, App, Music, Video and Marketing that already store files.

### Files changed

All new: `server/` (app, schema, services, providers, routes, tests), `client/` (pages,
components, styles), `e2e/`, `docs/`.

### Tests performed

- `npm test`: 17 server integration tests, all passing. They cover auth and sessions, CSRF,
  cross-user isolation, project persistence and versions, upload validation, de-duplication,
  preserved originals, asset versions and restore, cross-workspace reuse, brand persistence,
  style and palette libraries, restart persistence, foreign keys, generation without
  providers (no fake output), the full character workflow through a test-only provider double,
  provider failure and retry, timeouts, restart recovery, credential secrecy, input validation.
- `e2e/workflow.mjs` in Chromium: register, create project, create character from template,
  edit and save version, generate, approve, export character pack, open every navigation item,
  style library, asset detail, mobile layout with no horizontal overflow, no console errors.
- `e2e/no-provider.mjs`: with no keys, the UI explains which key to add and no asset is created.

### Outstanding issues

- No real provider has been called yet because no API keys are configured. Adapters follow
  the providers' documented request shapes but need a live check once keys are added.
- Server-side thumbnails are not generated; image grids load originals lazily.
- Background jobs run in the API process; move to a worker queue before heavy use.
- SQLite suits one server; switch to PostgreSQL for multi-instance hosting.
- No deployment target chosen yet.
- PDF export is not implemented yet (needed for brand guidelines and print).

### Next actions

1. Live-test the OpenAI, Stability and Anthropic adapters once keys are supplied.
2. Graphic Design canvas: layers, text, shapes, image placement, masks, alignment, apply brand, export.
3. Website Design: generate a page, edit components, responsive preview, code editing, source export.
4. Server thumbnails and a worker process for generation.
