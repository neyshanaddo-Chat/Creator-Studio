# Development log

## Milestone 9: Game Studio with a Roblox build (2026-12-14)

**Current milestone:** Game Studio added at Neyshan's request (not one of the original eight
workspaces), with a specific Roblox build inside it. Built on its own branch, `claude/game-studio`.

### Completed features

- Games are assets of type `game-project` (workspace `game`): platform (Roblox or web), genre
  (obby, platformer, coin collector), a design document (pitch, core loop, controls, win and lose
  conditions, audience, progression, notes), a theme, physics and tile levels, as versioned source.
- Level editor: 10 tiles (ground, block, hazard, coin, spawn, checkpoint, goal, patrolling enemy,
  jump pad, eraser), click and drag painting with one undo step per stroke, resize, zoom, reorder,
  duplicate. Four templates: Roblox obby (two stages), Roblox coin run, web platformer, blank.
- Physics are in Roblox units (1 tile = 4 studs, gravity 196.2, walk speed 16, jump power 50 by
  default), so jump reach is shown in tiles and the play test matches the Roblox build.
- Level checks: missing spawn or goal, blocked spawn, and an estimated reach map ("show where
  players can stand"). "Prove it's beatable" runs a search with the real simulation; a found
  route is drawn on the level and can be replayed exactly in the play test ("Watch the bot").
- Play test in the browser (keyboard and touch), with coins, hazards, enemies, checkpoints, jump
  pads, lives in web mode and level-to-level progression.
- **Roblox build:** levels become anchored parts (cells merged into rectangles, levels side by
  side along X) tagged for CollectionService, with attributes the scripts read. Ten switchable
  game systems generate Luau scripts: leaderstats and DataStore saving, checkpoints and stage
  respawn, coins, kill parts, patrolling enemies (TweenService), jump pads (client-side, since
  players own their character physics), goals and wins, an on-screen HUD with a RemoteEvent for
  messages, a side-scrolling camera and invisible side walls. A Config module carries the
  settings. Custom Luau scripts can be written by hand or by AI; every script gets a basic syntax
  check (blocks, strings, brackets), and AI scripts that fail it are rejected.
- Roblox map preview (3/4 view of every part), material choice, coin value and respawn, track
  depth, respawn time, and a 512×512 game icon (generated or from the library).
- AI (text provider): design a game from a brief (fills empty design fields, adds levels), draw a
  level from a description, write a Luau script that knows the place's tags, stats and settings.
  Levels must use known tiles with one spawn and a goal; bad output fails with `invalid_output`
  and changes nothing.
- Exports: Roblox project ZIP (Rojo 7 `default.project.json`, `.luau` scripts, the map as a
  `.model.json`, a ready-built `.rbxlx`, README with Studio and publishing steps, the design
  document and the icon), the `.rbxlx` place file alone, a playable web game (one `index.html`
  running the same runtime as the play test, with touch buttons) and editable JSON. Games are in
  project bundles. Exports are refused while the checks show errors.

### How it was verified

- Rojo 7.7.1 and the Luau compiler were downloaded into the development container. Every template
  builds with `rojo build`, every generated script compiles with `luau-compile`, and the `.rbxlx`
  writer's output matched Rojo's own build of the same project instance for instance and property
  for property. `server/test/game.test.js` repeats the Rojo build when `ROJO_BIN` is set.
- Every template level is finished by the bot in tests; a walled-off level is not.
- `e2e/game.mjs` covers templates, painting, undo, the bot proof and replay, keyboard play, AI
  design/level/script, systems toggling scripts, syntax errors blocking export, all exports, the
  exported web game running on its own, version restore and the phone layout.

### Not yet verified

- The place has not been opened in Roblox Studio itself (no Studio in the container); the format
  is checked against Rojo instead. DataStore saving needs a published place to test.
- AI design, level and script generation have only run against the test double.

## Milestone 8: Marketing Studio (2026-11-30)

**Current milestone:** Phase 3 is complete. All eight workspaces have working editors.

### Completed features

- Campaigns are assets of type `campaign` (workspace `marketing`) holding a brief (objective, key
  message, audience, offer, call to action, link, tone, dates), a brand, a key visual, deliverables
  and milestones as versioned source.
- 21 deliverable formats across Instagram, Facebook, LinkedIn, X, Pinterest, YouTube, email,
  display ads (300×250, 728×90, 160×600), print (A4 poster, A5 flyer), web, video, audio,
  photography and PR. Each deliverable has copy (headline, text, call to action, post text,
  hashtags), a status (idea to published), a date and time, a layout and notes. X posts are
  checked against 280 characters.
- Reusable templates: five built in (product launch, seasonal sale, event, brand awareness, app
  launch) with deliverables spaced from the start date, plus "Save as reusable template", which
  stores formats and day offsets in the shared template library.
- AI: plan deliverables with copy and dates from the brief and brand (text provider), write or
  rewrite copy for chosen deliverables, and generate a key visual (image provider). Model output
  is validated; bad output fails with `invalid_output` and changes nothing.
- Coordinated production: "Build" turns visual deliverables into Graphic Design documents from
  five campaign layouts (photo above text, bold type, photo beside text, text over photo, plus
  strip and tower layouts for banners) with the brand's colours, fonts and logo, the key visual
  and the copy. They stay editable in Graphic Design, and rebuilding adds a version instead of
  replacing them. Landing pages, videos, songs and photo edits are started in their own
  workspaces from the brief and copy, or existing assets are linked.
- Content calendar: month view with campaign range, milestones, channel colours and status,
  drag to reschedule or unschedule, and a list of unscheduled work.
- Readiness checks: missing copy, missing assets, unscheduled work, dates outside the campaign,
  over-long posts.
- Exports: PNG renders of each design (saved as library images tied to the design version they
  came from), PDF for print formats, and a ZIP bundle with a printable brief, current PNGs,
  SVGs, the copy deck, the calendar and linked media (photo, video and music renders, landing
  page source). Also iCalendar (.ics), CSV copy deck and JSON. Campaigns are in project bundles.
- Fix found on the way: video and photo prompts printed the brand's visual style as
  "[object Object]"; all workspaces now use one `brandBrief` helper.

### Files changed

New: `shared/marketing.js`, `shared/brand.js`, `server/src/services/campaigns.js`,
`server/test/marketing.test.js`, `client/src/pages/MarketingStudio.jsx`, `e2e/marketing.mjs`.
Changed: app wiring and the `campaign-attach` handler, routes (`/api/campaigns`), exports, file
types (CSV and iCalendar), workspace catalog, video and photo prompts, App routes, workspace
placeholder page, styles, e2e server (plan and copy answers), `npm run e2e`.

### Tests performed

- `npm test`: 41 server tests pass (3 new: the campaign model with sanitising, templates and
  template round trip, calendar grid, checks, plan and copy parsing, every layout for every
  visual format staying on its canvas, iCalendar folding and CSV; the workflow with plan, copy
  for one deliverable, key visual, building designs, a landing page, a video and a song, rebuild
  as a new design version, a refused wrong-kind link, PNG and PDF renders, readiness, ICS, CSV,
  bundle contents, restore and ownership; no provider and invalid model output).
- `e2e/marketing.mjs` in Chromium: create from the product launch template with the brand,
  brief and key visual, AI plan, copy for the Instagram filter only, build all (designs, landing
  page, video), design previews, rebuild after a copy change (design version 2 with brand
  colours), render 9 PNGs into the library, calendar drag to reschedule and to unschedule, a
  milestone, bundle ZIP and ICS contents, save as template and reuse it, open a built design in
  Graphic Design, restore version 1, phone layout, no console errors.

### Outstanding issues

- Copy and plans have only run against the test double; they need a live check with
  `ANTHROPIC_API_KEY`.
- Publishing to social networks is not connected: "Published" is a status the team sets.
- Bundles embed the key visual in every SVG, so they can be large when it is a big photo.

### Next actions

1. Phase 4: advanced capabilities, starting with live provider checks once keys are supplied.


## Milestone 7: Image Studio editing (2026-11-30)

### Completed features

- Photo edits are assets of type `photo-edit` (workspace `image`) holding a canvas, a layer stack,
  global colour, a look and a crop as versioned source. The photos they use are never changed;
  saving, AI steps and restoring each add a version.
- Start from any library image (its real pixel size, read from the file header, sets the canvas)
  or a blank canvas preset (social post 4:5, square, story 9:16, wide 16:9, A4 print).
- Layers: photos from the library, text (font, weight, size, alignment, colour, shadow, wrapping),
  colour fills and linear gradients. Each has position, size, rotation, flips, opacity, 16 blend
  modes, visibility, lock and its own colour (brightness, contrast, saturation, hue, blur,
  greyscale, sepia, invert). Move, resize (keeps the photo ratio; Shift frees it) and rotate on
  the canvas; reorder, duplicate, fit or fill the canvas, arrow-key nudge.
- Masks per layer: a soft or hard brush that erases or reveals, rectangle and ellipse shapes, a
  linear fade, a start state (all shown or all hidden), invert and feather. Masks scale with
  their layer.
- Colour: 15 global adjustments (exposure, contrast, highlights, shadows, whites, blacks,
  temperature, tint, vibrance, saturation, hue, fade, vignette, grain, sharpen) and 11 looks
  with live thumbnails of the current edit.
- Crop: free or fixed ratios (original, 1:1, 4:5, 3:2, 16:9, 9:16, 2:3), drag to draw or move,
  quarter turns, straighten up to 45° (zooms just enough to leave no empty corners) and flips.
  "Show result" previews the finished image.
- AI: generate a new image layer (text-to-image at the output's aspect, optional brand style), or
  edit the selected photo (image-edit with that photo as the reference). The edited photo comes
  back as a new layer above the original at the same place, so a mask can keep the change to one
  area. OpenAI's mask inpainting rules could not be verified in its current documentation, so the
  provider's own mask parameter is not used. The existing prompt-based generator is kept as the
  Generate tab.
- Export rendered in the browser with the same code as the preview: PNG, JPEG (flattened on
  white) or WebP at full size or a chosen long edge. Exports become versions of one linked
  "Name (edited)" image in the asset library; editable JSON from the server; edits are included
  in project bundles.
- Undo and redo, keyboard shortcuts (V, B, M, G, C tools; X swaps erase and reveal; [ and ]
  brush size; Delete; Ctrl+S), version history with restore, and a phone layout.

### Files changed

New: `shared/photo.js`, `server/src/services/photos.js`, `server/src/lib/imagesize.js`,
`server/test/photo.test.js`, `client/src/lib/photoEngine.js`, `client/src/pages/PhotoEditor.jsx`,
`e2e/photo.mjs`.
Changed: app wiring and the `photo-attach` generation handler, routes (`/api/photos`), exports,
file types, workspace catalog (Image Studio is now available), Image Studio page, App routes,
icons, styles, `npm run e2e`.

### Tests performed

- `npm test`: 38 server tests pass (3 new: the photo model with sanitising, crop ratios, output
  size and the colour pipeline, and image size detection; the workflow with an edit from a library
  photo, a refused non-image layer, an AI layer fitted into the canvas, an AI edit sent with the
  photo as reference and placed above it, typed render uploads into one linked image, JSON export,
  restore, a blank canvas and ownership; AI without a provider fails clearly and changes nothing).
- `e2e/photo.mjs` in Chromium: open a library photo, looks change the pixels (black and white,
  original, golden hour), add and edit text, erase a band with the mask brush and check the
  pixels turn transparent, undo and redo it, a gradient mask fade, blend mode and opacity, drag the
  text layer, save and check the stored document and the untouched original, square crop with a
  quarter turn, AI edit as a new layer, export PNG (600×600 checked from the file), JPEG and JSON,
  the "(edited)" image in the library, restore version 1, a blank story canvas, the Generate tab,
  phone layout with no sideways scroll, no console errors.

### Outstanding issues

- The AI edit depends on the provider returning the same framing. Results are placed in the
  original's box; if a provider changes the aspect slightly, the edit is stretched to fit.
- No selection tools that find edges (subject or sky selection); masks are painted or drawn.
- The canvas preview is capped at 1400 px on the long edge; very large photos are edited at that
  preview size and exported at full size (up to 8192 px).

### Next actions

1. Marketing Studio (done in Milestone 8).


## Milestone 6: Video Studio (2026-11-30)

### Completed features

- Videos are assets of type `video-project` (workspace `video`) holding format (16:9, 9:16, 1:1,
  4:5), frame rate, brief, brand, storyboard, picture clips, text overlays, audio and a master
  bus as versioned source. Saving, generating and restoring each add a version.
- Storyboards: scenes with title, description, shot type (8), camera move (9), length, a still
  frame, an optional video clip, voiceover text and notes. Draft or redraft the whole storyboard
  from the brief with the text provider (the brand's style and guidelines go into the prompt;
  frames are kept for scenes with the same title). Per scene: generate a frame (image provider),
  a clip (video provider, from the frame when there is one) or a voiceover (voice provider), or
  pick any image or video from the library. Build the timeline from the storyboard; camera moves
  map to motion, and optional scene titles become lower thirds.
- Timeline editor: picture track of media (image or video), title cards and colour clips; text
  and audio tracks; drag to move and resize, playhead and ruler, zoom and fit, split at the
  playhead, reorder, undo and redo, keyboard play, save and delete.
- Clips: length, trim, speed, clip sound, fill or fit, Ken Burns motion (7), brightness, contrast
  and saturation, and 9 transitions (cut, dissolve, fade through black, slide left or up, wipe
  left or down, zoom, circle reveal) that overlap the previous clip.
- Text animation: 5 presets (title, subtitle, lower third, caption, kinetic), position, size, font,
  weight, alignment, colour, background box, 7 in animations (fade, slide up, slide in, pop,
  typewriter, focus) and 4 out animations.
- Audio: music, voiceover and sound clips from the library (Music Studio mixdowns included) or
  generated voiceovers, with start, trim, length, volume, fades and automatic ducking under
  voiceover; video clips' own sound is mixed in and follows their transitions.
- Preview: a canvas renderer shared with export, with Web Audio as the clock and video elements
  kept in sync.
- Exports rendered in the browser with WebCodecs and muxers written for this project (no
  third-party code): MP4 (H.264, AAC where the browser has an AAC encoder, otherwise Opus), WebM
  (VP9 and Opus) and animated GIF (median-cut palette, dithering), at 1080p, 720p or 480p. MP4
  and WebM renders become versions of a linked "Video (render)" asset. Server exports: a
  storyboard ZIP (printable HTML with frames, scenes.csv, captions), SRT captions from the text
  overlays and editable JSON. Videos are included in project bundles.
- Video provider: Runway (`RUNWAY_API_KEY`), checked against the API reference on 2026-11-30:
  Gen-4.5 and Veo 3.1 / Veo 3.1 Fast through `/v1/text_to_video` and `/v1/image_to_video`,
  polling `/v1/tasks/{id}` and storing the MP4 (Runway's links expire). OpenAI's Sora API was shut
  down on 2026-09-24 and the Gemini API Veo 3.1 previews on 2026-10-22, so neither is used.
- Shared fixes found on the way: asset files now support byte ranges (seeking in audio and video),
  the unversioned file URL is no longer cached as immutable (it showed stale files after a new
  version), and SRT is an accepted file type.

### Files changed

New: `shared/video.js`, `server/src/services/videos.js`, `server/src/providers/runway.js`,
`server/test/video.test.js`, `client/src/lib/videoEngine.js`, `client/src/lib/media/mp4.js`,
`client/src/lib/media/webm.js`, `client/src/lib/media/gif.js`, `client/src/pages/VideoStudio.jsx`,
`e2e/video.mjs`, `e2e/fixtures/clip.mp4` (2-second test clip).
Changed: app wiring and generation handler, provider registry, routes (`/api/videos`, ranges and
caching on asset files), exports, file types, storage driver, workspace catalog, test helpers,
e2e server, icons, App routes, workspace placeholder page, styles, `.env.example`, `npm run e2e`.

### Tests performed

- `npm test`: 34 server tests pass (3 new: the video model with timeline, transitions, text
  animation, ducking, captions, storyboard parsing and templates; the workflow with storyboard,
  frame, clip from frame and voiceover generation, music, exports, typed render uploads, the linked
  render asset, byte ranges, project bundle and restore; invalid model output, no-provider
  handling, the Runway request shape with mocked network, and ownership).
- Encoders checked on their own: Chromium-encoded MP4, WebM and GIF files play and seek in the
  browser and decode without errors in ffmpeg; frames match the source.
- `e2e/video.mjs` in Chromium: draft a storyboard, generate a frame and a clip (test double
  returning a real MP4), pick a library frame, build the timeline, preview renders, animated
  title, circle transition and saturation, a library video clip, music with fades, timeline drag
  with undo, playback, save a version, render MP4 (720p, plays, correct length, frames decode),
  WebM (480p) and GIF (frame count checked), storyboard ZIP and SRT, render in the library,
  restore, phone layout, no console errors. The rendered MP4 has H.264 video and Opus audio at a
  normal level (ffprobe).
- All earlier browser checks still pass.

### Outstanding issues

- Runway has only run against mocks and the test double; it needs a live check with `RUNWAY_API_KEY`.
- Chromium builds without an AAC encoder write Opus audio in MP4, which QuickTime does not play;
  Chrome, Edge and Safari have AAC. WebM is offered as well.
- Export renders frame by frame in the tab, so long 1080p videos take a while; there is no
  server-side render yet.
- Text uses system and web-safe fonts in the renderer; brand Google fonts are not loaded into the
  canvas yet. There are no keyframed animations beyond the presets.

### Next actions

1. Image Studio, then Marketing Studio.
2. Live-test all providers once keys are supplied.


## Milestone 5: Music Studio (2026-11-30)

**Current milestone:** Phase 3. App Design and Music Studio are complete.

### Completed features

- Songs are assets of type `music-project` (workspace `music`) holding genre, mood, tempo, key,
  scale, time signature (4/4, 3/4, 6/8), energy, swing, brief, tracks, sections and a master bus
  as versioned source. Saving, generating and restoring each add a version.
- Editable components, distinct from complete tracks: drum tracks (8 lanes, 4 kits), instrument
  tracks (13 synthesised instruments: bass, sub, 808, reese, piano, electric piano, organ, pad,
  strings, brass, pluck, lead, bell) and audio tracks (any WAV, MP3, FLAC or OGG from the library).
- Compose: 20 genres with tempo ranges, scales, drum styles, bass styles, chord voicings, lead
  sounds and swing. A music-theory generator (not AI) writes drums, bass, chords and melody and an
  Intro, Verse, Chorus, Bridge, Chorus, Outro structure. "New pattern" adds another pattern for
  one part and keeps the old one.
- Editor: arrangement grid (choose the pattern each track plays in each section), add, duplicate,
  reorder and resize sections, step sequencer and piano roll (scale-only rows, note length,
  accents), pattern copy and length, undo and redo, playback of the song or one section with a
  playhead and loop, edits heard while playing.
- Mixing and mastering: per track volume, pan, filter cutoff, reverb and delay sends, mute and
  solo; per-section volume automation; master volume, bus compressor and limiter.
- Generation (ElevenLabs, verified against the API reference on 2026-11-30): complete tracks from
  the song's settings and brief (`/v1/music`, 3 to 600 seconds, instrumental option), sound effects
  (`/v1/sound-generation`, 0.5 to 30 seconds) and voiceovers (`/v1/text-to-speech`). Results are
  MP3 files saved to the library and added to the song as audio tracks in a new version. Without
  `ELEVENLABS_API_KEY` the request is stored as failed with `provider_not_configured`.
- Exports: WAV mixdown (44.1 kHz stereo, rendered in the browser with the same engine; also saved
  as a version of a linked "Song (mix)" music asset), stems (ZIP with one WAV per unmuted track),
  MIDI of all pattern tracks or one track (format 1, tempo, time signature, drums on channel 10)
  and editable JSON. Songs are included in project bundles as MIDI.

### Files changed

New: `shared/music.js`, `server/src/services/music.js`, `server/src/providers/elevenlabs.js`,
`server/test/music.test.js`, `client/src/lib/musicEngine.js`, `client/src/pages/MusicStudio.jsx`,
`e2e/music.mjs`.
Changed: app wiring and generation handler, provider registry and base, generations (provider
options, longer timeouts for music, audio outputs), routes (`/api/music`), exports, asset types,
workspace catalog, test helpers (audio from the test double), App routes, workspace placeholder
page, styles, `.env.example`, `npm run e2e`.

### Tests performed

- `npm test`: 31 server tests pass (3 new: song model, composition in every genre, MIDI bytes and
  the prompt; the workflow with create, save, three generation kinds, exports, WAV and stems
  uploads with type checks, the linked mix asset and restore; no-provider handling and ownership).
- `e2e/music.mjs` in Chromium: compose a house song, play and stop, add a note in the piano roll and
  undo, generate a new melody pattern, section automation, add a real WAV from the library, save
  a version, generate a complete track with the test double, render and inspect the WAV mixdown
  (non-silent), stems ZIP and MIDI, mixdown appears in the library, restore version 1, phone
  layout without sideways scroll, no console errors.
- All earlier browser checks still pass.

### Outstanding issues

- ElevenLabs has only run against the test double; it needs a live check with `ELEVENLABS_API_KEY`.
- MP3 and FLAC export of your own mix need an encoder that is not built in; WAV is offered, and
  generated tracks arrive as MP3.
- Instruments are synthesised, not sampled, so they sound like a sketchpad rather than a finished
  production. Automation is per section, not a drawn curve. Audio clips cannot be trimmed yet.
- Generated tracks cannot be split into stems; ElevenLabs returns one mixed file.

### Next actions

1. Video Studio, then Image and Marketing studios.
2. Live-test all providers once keys are supplied.


## Milestone 4: App Design (2026-11-30)

**Current milestone:** Phase 3. App Design is complete.

### Completed features

- App designs are assets of type `app-design` (workspace `app`) holding platform, design tokens,
  screens, reusable components, journeys and notes as versioned source. Saving, generating and
  restoring each add a version.
- Platforms: mobile, tablet, desktop and web, each with three device sizes. Screens are designed
  at the base size; every element has resizing constraints (pin left or right, stretch, centre,
  scale; pin top or bottom; stay in place when scrolling), so prototypes and exported code adapt
  to the other sizes.
- Component library of 22 types: heading, text, button, text field, dropdown, checkbox, switch,
  chip, image, avatar, icon, box, card, divider, top bar, tab bar, sidebar, list, stat, chart,
  table, progress, plus reusable component instances. One spec drives the editor forms, server
  validation and the AI prompt.
- Editor: canvas with click selection, shift-click multi-select, drag with snapping guides,
  eight resize handles, arrow-key nudging, layers (hide, lock, reorder), duplicate, delete,
  undo and redo, zoom, images from the asset library, a design-system panel (10 colour roles,
  fonts, radius, spacing grid, brand identity, wireframe or high fidelity).
- Reusable components: make a component from one or several elements; instances render the
  shared definition, so editing the component updates every instance.
- Interactions: on tap go to a screen (push, fade, modal or no transition), go back, or open a
  web address; tab bar, sidebar and list rows link to screens too. Prototype view plays the
  flow in a device frame at any of the platform's sizes.
- User flows: a flow diagram built from the interactions, highlighting unreachable screens;
  named journeys whose every step is checked against the interactions.
- Accessibility checks per screen: text contrast against what is underneath (WCAG AA), touch or
  pointer target size, icon-only controls and fields without labels, images without alt text,
  tiny text, broken links, elements outside the frame, missing heading. Issues select the
  element; counts are stored with each save and shown in the list.
- Generate a screen from a brief with the text provider (Anthropic). The model answers in the
  component library's JSON; it is validated, links resolve by screen name, asset references are
  dropped, and the result is saved as a new version. Malformed output fails with `invalid_output`.
- Exports: clickable HTML/CSS prototype ZIP (one file per screen with working links and
  transitions, tokens.css, flow.svg, app.json, tokens.json, SPEC.md with the accessibility
  report), React project ZIP (one component per screen with navigation), W3C design tokens JSON
  and editable JSON. App designs are included in project bundles.

### Files changed

New: `shared/appdesign.js`, `server/src/services/appDesigns.js`, `server/test/appdesign.test.js`,
`client/src/pages/AppStudio.jsx`, `e2e/appdesign.mjs`.
Changed: app wiring and generation handler, routes (`/api/app-designs`), exports (app exports,
project bundles), asset types, workspace catalog, e2e server (screen answers from the test
double), App routes, workspace placeholder page, styles, `npm run e2e`.

### Tests performed

- `npm test`: 28 server tests pass (4 new: model sanitising, constraints to CSS and geometry,
  HTML and JSX rendering, flows, journeys, the accessibility audit and all templates; the full
  workflow with brand, image, component, two generations, audit, preview, four exports, project
  bundle and restore; invalid model output and no-provider handling; ownership checks).
- `e2e/appdesign.mjs` in Chromium: create from the mobile template with a brand, select on the
  canvas, drag with snapping and undo, live prop edits, accessibility issues found and fixed,
  make a reusable component, save a version, prototype through sign in, home, detail and back,
  tab bar stretches on a larger phone, flow diagram and journey check, generate a screen,
  download and inspect three exports, restore, list thumbnail, phone layout, no console errors.
- All earlier browser checks still pass.

### Outstanding issues

- Screen generation has only run against the test double; it needs a live check with `ANTHROPIC_API_KEY`.
- Layout is absolute with constraints rather than auto layout (flex stacks); exported code is a
  faithful starting point, not production layout.
- Component instances cannot override text per instance yet.

### Next actions

1. Music Studio, then Video, Image and Marketing studios.
2. Live-test all providers once keys are supplied.


## Milestone 3: Website Design (2026-11-30)

**Current milestone:** Phase 2 complete (Character Design, Graphic Design, Website Design). Phase 3 is next.

### Completed features

- Websites are assets of type `website` (workspace `website`) holding the whole site as versioned
  source: theme, pages and sections. Saving, generating and restoring each add a version.
- Component library of 13 section types (navigation, hero, features, stats, gallery, text,
  testimonials, pricing, FAQ, call to action, contact, custom HTML, footer) with layout variants,
  background and spacing options and anchors for in-page links. One spec drives the editor forms,
  server validation and the AI prompt.
- Editor: live preview in a sandboxed frame; click a section in the preview to edit it; add,
  duplicate, reorder, hide and delete sections; edit fields including lists and images from the
  asset library; multiple pages with names, file names, titles and descriptions; desktop, tablet
  and mobile preview widths; code view with the generated HTML and CSS plus editable custom CSS;
  theme (brand, light or dark, four colours, two fonts, radius, content width); undo and redo.
- Generate a page from a brief through the text provider (Anthropic). The model must answer in
  the component library's JSON; the result is validated, unknown or raw-HTML sections are dropped,
  and it is saved as a new version. Malformed output fails with `invalid_output` and changes nothing.
  Without a key the request is recorded as failed and names `ANTHROPIC_API_KEY`.
- Exports: static site ZIP (one HTML file per page, styles.css, images, site.json, DESIGN.md),
  React project ZIP (Vite, one component per page with the same markup and CSS), and JSON.
  Websites are also included in project bundles.
- Generation results can now be post-processed by purpose (`registerHandler`), which future
  workspaces can reuse for structured text output.

### Files changed

New: `shared/website.js`, `server/src/services/websites.js`, `server/test/website.test.js`,
`client/src/pages/WebsiteStudio.jsx`, `client/src/lib/useHistory.js`, `e2e/website.mjs`.
Changed: generations (result handlers), exports (website exports, project bundles), routes
(`/api/websites`), asset types, workspace catalog, e2e server (page answers from the test double),
styles, App routes.

### Tests performed

- `npm test`: 24 server tests pass (4 new: model sanitising, unsafe links and HTML escaping, HTML
  and JSX rendering and all templates; the full workflow with edits, two generations, preview,
  three exports and restore; invalid model output and no-provider handling; ownership checks).
- `e2e/website.mjs` in Chromium: create from a template with brand, select by clicking the preview,
  live edits, place an image, add, reorder and hide sections, three device widths with no overflow
  at 375px, dark mode and custom CSS, save a version, generate a page, download and inspect both
  source exports, restore, list thumbnail, phone layout, no console errors.
- All earlier checks still pass (`npm run e2e` runs four browser scripts).

### Outstanding issues

- Page generation has only been exercised with the test double; it needs a live check with
  `ANTHROPIC_API_KEY`.
- The contact form posts by email (`mailto:`) so exports work without a server; connect a form
  backend for production use.
- No drag-and-drop reordering yet (buttons only), and no per-section custom CSS classes.

### Next actions

1. Phase 3: App Design, then Music, Video, Image and Marketing studios on the shared infrastructure.
2. Live-test all three providers once keys are supplied.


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
