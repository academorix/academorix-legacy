# Venue in the console (ADR 0058)

The venue to scale, as a flat **Plan** and a generated **3D** scene from one shape model (`@academorix/venue`). Places and
counts only: a person is never drawn or named. Screens read through the API hooks (`useVenues`, `useVenueModel`,
`useVenueLive`, `useSaveVenueDraft`, `usePublishVenue`, …); tenant and scope come from the session.

## Pages (routes in `src/app/router.tsx`)

| Route | View | What it is |
| --- | --- | --- |
| `/venue` | `live/venue-live-view.tsx` | the live page: Plan or 3D, the hour slider and Live, the floor rail, the list of spaces, the aside (Now · Details) |
| `/venue/wall` | `wall/venue-wall-view.tsx` | the reception screen: no shell, 3D in wall mode (slow orbit), large labels with counts, a stale stamp, Plan when 3D is not possible |
| `/academy/facilities/venues/:venueId/edit` | `editor/venue-editor-view.tsx` | the editor: pick and place, snapping, levels, tracing over a picture, describe it, undo, autosave, publish |
| `/venue/cameras` | `cameras/venue-cameras-view.tsx` | the venue's cameras (ACA-2832, board VenueCameras): state icon + word, the session recorded now or next, the recorder, the last recording; "Pair a recorder" (`cameras/pair-recorder.tsx`, board VenueCameraAdd) for owners and admins. Behind `venue.cameras.available` + `venue.cameras`; the live page's Cameras button shows only while they are on |
| `/academy/facilities/venue-bench` | `venue-bench-view.tsx` | the Venue bench: any venue or a sample, Plan and 3D side by side with the venue's checks, click test and frame rate |

All four follow the work-surface layout (`UI-STANDARD-NOTICE.md` W1 to W12): the rail folds, no page header, one 48 px toolbar,
docked panels that push the surface, details in the aside, controls at the bottom end corner.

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
- `venue-3d.tsx`, `venue-3d-pane.tsx` — the bench's lazy 3D pane; `venue-plan.tsx` — the Plan (SVG from the model).

## Rules for this folder

- three.js arrives only through `lazy()` (`live-3d.tsx`, `venue-3d.tsx`, `wall-3d.tsx`). Never import `@academorix/venue/scene`
  statically: the bundle budget fails the build if the first load contains it.
- A line on a space is a team name or a fixed word from the server; never show or build a session title or a person.
- Every pressable is a HeroUI component with an accessible name; no clickable div. Panels mirror in Arabic, the plan and the
  3D never do. Latin digits.
- New text goes through the catalogue (`console.venue*`, `console.venueEditor*`, `console.venueWall*`) in en, ar and ru.

## Tests

Pure helpers have `node:test` files beside them (`*.test.ts`); the page behaviour is in `apps/e2e/src/__tests__/console/venue-*.test.ts`
(live, bench, editor, wall, speed). The engine's own tests are in `packages/venue/venue`.

## Test ids the specs and the bench use

`venue-live`, `venue-wall`, `venue-bench`, `venue-editor`, `venue-picker`, `venue-quality`, `live-toggle`, `levels`,
`space-details`, `stale-banner`, `updated-at`, `no-3d`, `click-test`, `click-result`, `fps-now`, `scene-numbers`,
`check-tally`, `editor-plan`, `editor-toolbar`, `editor-more`, `surface-controls`, `shape-card`, `draft-conflict`,
`underlay-panel`, `underlay-kept`.
