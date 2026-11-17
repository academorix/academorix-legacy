# @academorix/venue

Venue in 3D (ADR 0058). A venue's shape, drawn once to scale, shown as a flat **Plan** and a generated **3D**
scene from one set of data. Nobody models by hand; people are never drawn.

| Export | What | Loads |
| --- | --- | --- |
| `@academorix/venue` | `VenueModel` (schema 1) and `venueModelSchema` / `parseVenueModel`; the kinds catalogue with the named rule sets (`KINDS`, `specOf`); markings per kind (`markingsOf`); the checks (`checkVenue`: sizes, overlaps, bounds, links, unplaced schedule spaces); the plan drawing (`planDrawing`); the sun by place and date (`sunPosition`); the sample venues (`SAMPLE_VENUES`); the live state types and `liveLabel` (`VenueLive`, `VenueLiveSpace`, `liveLabel`: chip words as keys for the console's catalogue, counts only, no person) | everywhere: services validate with it, the console draws the Plan from it. No three.js, no React |
| `@academorix/venue/scene` | `buildVenueScene` (the builders: site, buildings and levels, football and futsal, padel, tennis, basketball, pool hall, mat hall, reception, changing rooms, studio, gallery, fitness, pickup; every kind of the catalogue: volleyball, handball, gymnastics hall, multi-use hall, athletics track, car park, stand, shade canopy and store as well; a slab for any other kind), `sceneCounts`, `createVenueView` (mount, pick, hover, select with a flight that leaves the space filling about 60% of the view, levels, time, quality steps with ambient occlusion and bloom, the academy's `brand`, `setLive`, `setWall`, click test, frame rate) | only from code reached through `lazy()` when 3D is opened. three.js 0.170.0 |

## Rules

- **Same model, same scene.** Builders read only the model and the painter: no `Math.random`, no clock.
  Planting uses the seed stored in the model.
- **Places only.** The model has no field for a person, a booking or a count; live state (`VenueLive`) is passed to the view with `setLive` and holds status, programme colour, the name of what is on and counts, never a person.
- **Layouts are pure.** Where things stand inside a kind (`src/layouts.ts`) is plain numbers read by both the markings and the builders, so a line and its post cannot disagree.
- **Textures are painted in code** by an injected painter (a canvas in the browser, none in Node), so the number
  tests run without a browser and nothing is fetched.
- Units are metres; plan frame x right, y down; `plot.bearingDeg` is where north is.

## Tests

- `pnpm --filter @academorix/venue test`: T1 and T2. Every sample parses and passes its own checks, builds twice to
  the same scene, sizes per kind (padel 20 x 10 m, tennis lines 23.77 x 10.97 m, basketball 28 x 15 m, the pool
  25 m), levels, every space found by a ray from above, object counts per sample (snapshot), the campus under a
  second.
- `pnpm --filter @academorix/venue pictures`: T3, the picture test. Six fixed views of each sample (plus "inside the pool" for the two with a pool) in Chromium
  (software WebGL), compared with `picture/approved/*.webp`; a side-by-side report in `picture/out/report.html`.
  Reporting mode by default; `--blocking` once the pictures are stable; `pictures:approve` after a person looked.
