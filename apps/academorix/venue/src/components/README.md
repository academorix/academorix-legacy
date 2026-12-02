# Venue's views (ADR 0058, ADR 0079)

The venue to scale, as a flat **Plan** and a generated **3D** scene from one shape model (`@academorix/venue`). Places and
counts only: a person is never drawn or named. Screens read through the API hooks (`useVenues`, `useVenueModel`,
`useVenueLive`, `useSaveVenueDraft`, `usePublishVenue`, …); tenant and scope come from the session. These views lived in the
console until ACA-2653 R3; the console now holds none of them (its guards: `apps/academorix/console/src/build/product-guards.ts`).

## Pages (routes in `src/app/router.tsx`, basename `/venue`)

| Route | Screen | View | What it is |
| --- | --- | --- | --- |
| `/venue` | `screens/live.tsx` | `live/venue-live-view.tsx` | the live page: Plan or 3D, the hour slider and Live, the floor rail, the list of spaces, the aside (Now · Details). `facilities.view` |
| `/venue/wall` | `screens/wall.tsx` | `wall/venue-wall-view.tsx` | the reception screen: no shell (`handle.bare`), no idle lock, 3D in wall mode (slow orbit), large labels with counts, a stale stamp, Plan when 3D is not possible. `facilities.view` |
| `/venue/:venueId/edit` | `screens/editor.tsx` | `editor/venue-editor-view.tsx` | the editor: pick and place, snapping, levels, tracing over a picture, describe it, undo, autosave, publish. `facilities.manage`. The console's old `/academy/facilities/venues/:venueId/edit` leads here |
| `/venue/bench` | `screens/bench.tsx` | `bench/venue-bench-view.tsx` | the Venue bench: any venue or a sample, Plan and 3D side by side with the venue's checks, click test and frame rate. `facilities.manage`. The console's old `/academy/facilities/venue-bench` leads here |

The venue's cameras (ACA-2832) are Vision's, not Venue's (aca-2653-shared-parts.md section 6): they stay in the console at
`/vision/cameras`.

All four follow the work-surface layout (`UI-STANDARD-NOTICE.md` W1 to W12): the rail folds, no page header, one 48 px toolbar,
docked panels that push the surface, details in the aside, controls at the bottom end corner. Whether a person may open a page
is the server's answer (`useCan`, `shell/venue-access.tsx`); the API refuses on its own too.

## Folders

- `live/` — `live-state.ts` (the server's answer into what the engine takes, the fixed words `Hired`/`Held`/`Session`,
  `placeAt` for the sun), `chip-layout.ts` (which label shows, by priority, no overlap), `store.ts` and `use-stored.ts`
  (the person's last view, venue and quality, keyed by academy and person), `live-3d-pane.tsx` (mounts the engine).
- `editor/` — `use-venue-editor.ts` (draft, autosave, undo, conflict, local mirror), `editor-plan.tsx` (the plan surface),
  `docked-panel.tsx`, `use-panels.ts`, `panel-width.ts` (resizable panels), `surface-controls.tsx`, `shape-card.tsx`,
  `phone-sheet.tsx`, `level-view.ts` (levels per building), `underlay-*.ts(x)` (the tracing picture, kept in this browser's
  IndexedDB only, never uploaded), `describe-*` (the Assistant's draft: keeps schedule links, asks before replacing).
- `wall/` — the wall page and its pure helpers (`wall-state.ts`: stale stamp, label size; `bench-place.ts`: the sun for a
  venue with no academy zone).
- `bench/` — the developer bench. `plan/` — `venue-plan.tsx` (the Plan, SVG from the model) and the bench's lazy 3D pane.
- `shell/`, `session/`, `tenancy/`, `security/`, `config/`, `i18n/` — the app shell (R2).

## Rules for this folder

- three.js arrives only through `lazy()` (`live-3d.tsx`, `venue-3d.tsx`, `wall-3d.tsx`). Never import `@academorix/venue/scene`
  or `three` as a value anywhere else: `src/__tests__/lazy-three.test.ts` fails, and so does Venue's own bundle budget.
- Going to an address goes through `useOpenPath` (`hooks/use-open-path.ts`): Venue's own addresses navigate inside the app,
  every other one (the console's) is a full-document load. A screen never calls `navigate` with a console path.
- The views never read the shell's chrome (no `useShellChrome`): every screen is a canvas in Venue's shell, which sets its
  own layout (plan row 20).
- A line on a space is a team name or a fixed word from the server; never show or build a session title or a person.
- Every pressable is a HeroUI component with an accessible name; no clickable div. Panels mirror in Arabic, the plan and the
  3D never do. Latin digits.
- New text goes through the `venue` catalogue part (`packages/figentra/i18n/assets/lang/<lang>/venue.json`).

## Tests

Pure helpers have `node:test` files in `__tests__/` beside them; `pnpm --filter @academorix/venue-app test` runs them. The
engine's own tests are in `packages/venue/venue`.

## Test ids the specs and the bench use

`venue-live`, `venue-wall`, `venue-bench`, `venue-editor`, `venue-picker`, `venue-quality`, `venue-no-access`, `live-toggle`,
`levels`, `space-details`, `stale-banner`, `updated-at`, `no-3d`, `click-test`, `click-result`, `fps-now`, `scene-numbers`,
`check-tally`, `editor-plan`, `editor-toolbar`, `editor-more`, `surface-controls`, `shape-card`, `draft-conflict`,
`underlay-panel`, `underlay-kept`.
