# 0058 — Venue shape model and the 3D engine (three.js, loaded on demand)

- Status: Proposed (16 Nov 2026). Step 1 of "Venue in 3D" is built on branch `feat/venue-3d-2026-11-16`; the
  owner decides whether three.js joins the product when he has tried the Venue bench.
- Date: 2026-11-16
- Deciders: the owner (direction: "realistic 3d experience not just something weak", "the system will generate it
  and we need to test and see the results"); Claude (design)
- Number given by the build lane (session "academorix-legacy-8c") on 2026-11-16
- Related: ADR 0048 (logic in packages), `apps/academorix/docs/src/internal/standards/ui.md` section 5f and the work-surface layout rule
  (W1 to W12), the requirements `VENUE-3D-REQUIREMENTS.md` (design lane, 16 Nov 2026), the working lab
  `labs/venue-3d/` in the design repo

## Context

The owner wants every academy's venue shown live as a flat **Plan** and as a realistic **3D** scene that the
system generates from the venue's shape data. Nobody models by hand, no academy uploads a 3D file, and people
are never drawn (counts only).

What the product had on 16 Nov 2026:

- Scheduling stores places as `resources` rows: kind `venue | hall | court | pitch | pool | lane | coach`, a
  `parent_id`, a capacity and a `location` json (latitude, longitude). No shape, no size, no level.
- Facilities owns what sits on top of a resource: opening hours, prices, public-booking rules, blocks and
  bookings, all keyed on the resource id.
- The console renders a flat map with `maplibre-gl`. There is no 3D library anywhere in the product.
- The design lane built a working lab in three.js r160 (two venues, one with three levels, time of day, roofs
  that open, a plan fallback) from plain plan data: proof that the scene can be generated, not modelled.

## Decision

### 1. The shape model is one JSON document per venue, owned by facilities

- A venue's shape is a **venue model** (`@academorix/venue`, `VenueModel`, schema 1): the plot (outline in
  metres, the pin, the bearing of the plan's up from true north, the boundary wall), buildings (an outline,
  levels each with a height, a roof type, openings, stairs and lift cores), spaces (kind, rectangle in metres,
  rotation, building and level, a parent for a part such as a half pitch, a kind-specific spec), paths, gates
  and fixtures (floodlight masts, first-aid points).
- A space shape **names the scheduling resource it draws** (`resourceId`) or none yet. The same resource id is
  used by the schedule, bookings and the plan; removing a shape never removes the resource (D2). An academy
  that existed before sees its resources listed as "not placed yet" (D8).
- Facilities stores it (the service already keyed on venue resources): `venue_models` holds the **draft** of
  each venue (one row per venue resource, an optimistic `version`), `venue_versions` holds every **published**
  version (append-only). The live page reads the latest published version only; editing changes the draft
  (D5). Restoring a version publishes it again as a new version, so history is never rewritten.
- One read returns the whole model (`GET /facilities/venues/:venueId/model`). Writes take an idempotency key,
  check `facilities.manage` on the server at the venue's scope, are audited (`venue.draft_saved`,
  `venue.published`, `venue.restored`) and both tables are tenant-isolated with RLS ENABLE + FORCE (D6).
- **No personal data** (D7): the model holds places, sizes and names of places. The schema has no field for a
  person; live state (sessions, counts) is never stored in it.
- The model is validated by one zod schema in the package (limits on counts, sizes and text lengths) on both
  sides; a space inside a building may not be rotated in schema 1.

Why one JSON document and not a table per object: a venue is 10 to 300 small objects that are always read,
drafted, published and restored together; a version is a snapshot; the engine reads the whole thing. A table per
object would add joins and a versioning scheme for no query we need. The plan, the 3D scene, the Planner's fit
checks and a phone all read the same document.

### 2. The engine is a package with no React: `@academorix/venue`

- `@academorix/venue` (root export): the model, its schema, the kinds catalogue with the sizes of the named rule
  sets (padel 20 x 10 m International Padel Federation; basketball 28 x 15 m plus 2 m clear, FIBA; tennis
  23.77 x 10.97 m with club run-off 34.75 x 17.07 m, ITF; futsal 40 x 20 m, FIFA; a 25 m short-course pool and
  2.5 m competition lanes, World Aquatics), markings of each kind as drawing operations, the plan drawing, the
  checks (sizes, overlaps, links, levels) and the six sample venues. Pure TypeScript, no three.js: services
  import it for validation.
- `@academorix/venue/scene`: the 3D builders (one per kind, the lab's builders moved in and typed), the
  materials and lighting, and a view (`createVenueView`) that mounts on a host element. It imports three.js.
  A thin React wrapper in the console mounts it.
- **The same model always builds the same scene.** Builders read only the model and their options: no
  `Math.random`, no clock. Planting uses a seeded generator stored in the model. Textures are painted in code
  by an injected painter (a canvas in the browser, none in tests), so the number tests run in Node.

### 3. The 3D library is three.js, loaded only when 3D is opened

- **three.js** (MIT, the lab's library, the most used WebGL library, maintained monthly, WebGL 2 everywhere and
  a WebGPU renderer when we want it later, tree-shakeable modules, no runtime dependencies).
- Alternatives looked at: **Babylon.js** (larger runtime, an engine with its own scene editor and physics we do
  not need), **react-three-fiber** (puts React inside the scene; the engine must stay React-free so the mobile
  app and the wall can reuse it), **deck.gl / MapLibre 3D extrusions** (good for buildings on a map, not for a
  pitch with goals, a pool with water and levels that lift apart), **writing our own WebGL** (months, for what
  three.js already does).
- **Loading:** the console never imports `@academorix/venue/scene` statically. The 3D view is a `lazy()`
  chunk; three.js arrives with that chunk only. The first load of the console does not grow (G12); the
  bundle-size budget check stays the gate. The Plan view does not need three.js at all.
- No model files, no images fetched: every surface is made by code (G1). Nothing is sent anywhere.

## Consequences

- One more dependency to keep current (three.js ships monthly; we pin an exact version and move it on purpose).
- A new skill for the team: scene code. It lives in one package with tests per kind (dimensions and markings),
  per sample venue (object counts, determinism, every space clickable) and pictures compared in CI (reporting
  first, blocking once stable).
- The Venue bench (console, developer tools) opens any venue of the academy or a pasted sample and shows Plan and
  3D side by side with its checks. Every later step shows up there the day it lands.
- Weak devices: three quality steps chosen by the device, a step down when the frame rate stays under 30, and the
  Plan with the same content when there is no WebGL or the person asks for reduced motion (G10, G11).
- Phones reuse the engine only after the frame-rate test passes on a mid-range phone (step 8).

## As built (17 Nov 2026, lane venue-build; not yet checked by the check lane)

- The model, engine, bench, editor, live page, Assistant draft and wall (`/venue/wall`) are in the tree; the facilities
  service holds drafts and versions with the draft version in the UPDATE (two saves on one version cannot both win),
  coalesced autosave audit, and a restore that keeps unpublished work.
- **Privacy rule added by building it (L2):** the live wire carries a team's name or a fixed word ("Session", "Held",
  "Hired"), never a session's or a hold's free-text title. Names in the model are refused when they hold an email or a
  phone number (D7).
- The 3D library is still loaded only when 3D opens; the bundle budget now fails when the first-load files contain
  three.js and carries a separate limit for the 3D chunks (a placeholder, to be tightened after the first build).
- Not built yet: satellite and tracing on a provider's picture (the map decision stands: our own tiles for the map, Esri
  World Imagery to look at, tracing on the academy's own picture first), drawing from a picture (the AI service takes
  no image yet), the phone app, Oversight and Planner surfaces, issues on the plan and the Building layer.
