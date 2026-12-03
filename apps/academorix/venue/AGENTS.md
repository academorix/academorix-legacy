# apps/academorix/venue — agent guide

Venue by Academorix (`@academorix/venue-app`): the venue's plan, 3D view and editor as an app of its own on the
`/venue` path of every console host. Read ADR 0079 (`apps/academorix/docs/src/internal/adr/0079-product-apps-own-a-path-on-the-academy-host.md`),
`apps/academorix/docs/src/internal/standards/ui.md` 5k and the shared-parts list
(`apps/academorix/docs/src/internal/standards/aca-2653-shared-parts.md`) first. `@academorix/venue` (no `-app`) is the
engine of ADR 0058.

## Rules

1. **Same host, same session.** The page calls the API through the shared web factory
   (`@academorix/api/http/web`, `src/functions/backend.function.ts`) and screens read data through the hooks of
   `@academorix/api/react` only. No `fetch`, no cookie or bearer assumption in a screen: the transport is the factory's
   (the desktop app bundles this app with its own bearer, ACA-2666).
2. **Tenant and scope come from the session** (AGENTS rule 10). The host's academy is a hint (`setHostAcademy`, from the
   Bootstrap Config); the active scope is a view filter (`activeScope`, `X-Scope-Path`). Both are checked by the server.
   Read them through `@academorix/tenancy` (`useTenant`, `useActiveScope`, `useScopeLabel`, `useCan`); never hard-code an
   academy name, a level word or a scope id.
3. **Signed out goes to the console.** Venue never signs anyone in: a visitor with no session is sent, by a
   full-document load, to `/sign-in?next=/venue/…` (`src/functions/product-path.function.ts`). Leaving Venue for the
   console is a full-document load too (the console is another build); only Venue's own addresses navigate inside the app.
4. **Parts move, never copy.** Anything the console also draws lives in `@academorix/web-ui`, `@academorix/console-kit` or
   the named shared package, and the console switches to it. Neither app imports the other. This app's own code is what
   only Venue draws: the shell wiring, the rail's list and the views (R3: live, wall, editor, bench).
5. **One look.** `apps/academorix/docs/src/internal/standards/ui.md` and 5k: the brand package and the theming tokens only, HeroUI and HeroUI Pro,
   the shared rail primitives, brand pictograms and illustrations. Light, dark and right to left. Words from the `venue`
   catalogue part (`packages/figentra/i18n/assets/lang/<lang>/venue.json`) or an existing shared key; never in a
   component.
6. **Browser data by name.** What Venue keeps in this browser is `PRODUCT_LOCAL_STORES.venue` (`@academorix/domain`): the
   tracing underlay (IndexedDB) and the unsaved drafts (localStorage). Venue purges another person's at boot
   (`purgeOthersLocalStores` of `@academorix/web-ui/local-stores`, called by the session provider); the console deletes them by name on sign-out. Rename nothing: the names
   are on people's devices.
7. **Three.js is lazy.** Only the three `*-3d-pane.tsx` files import `@academorix/venue/scene` or `three` as values, each
   through `lazy()` from its `*-3d.tsx` twin (`src/__tests__/lazy-three.test.ts`). The console holds none of Venue: its source
   guard and the build-output guard of its bundle budget (`apps/academorix/console/src/build/product-guards.ts`) fail otherwise.
8. **Addresses go through `useOpenPath`.** Venue's own (`/venue/…`) navigate inside the app, every other address is the
   console's and is a full-document load. A screen never calls `navigate` with a console path, and never reads the console
   shell's chrome (plan row 20: every screen is a canvas in Venue's shell).

## Layout

| Folder | What |
| --- | --- |
| `src/app/` | `providers.tsx` (query client, API, language), `root.tsx` (the gates, the shell), `router.tsx` (basename `/venue`) |
| `src/components/` | `config/` (Bootstrap Config gate), `i18n/` (language, the `venue` part), `security/` (lock screen), `session/`, `shell/` (rail, top bar, frame, access), `tenancy/`; the views: `live/`, `wall/`, `editor/`, `bench/`, `plan/` (see its README) |
| `src/constants/` | the prefix, the console's places on the rail |
| `src/functions/` | `backend` (API client, identity, realtime), `config`, `session-view`, `product-path`, `session-lock`, `worker-route` (what the Worker serves); tests in `__tests__/` |
| `src/worker/` | the app's own Worker `academorix-venue` (ADR 0079 decision 2): serves the build under `/venue/` from its assets; no route, no host, no variable, no secret, no log; the console Worker forwards `/venue` to it by service binding `VENUE` |
| `wrangler.jsonc`, `runway.yaml` | the Worker per environment (production, staging, staging-aws, dev), and the unit's deploy description; deployed by `deploy-frontends.sh <env> venue` (`all` runs it before the console), never by hand |
| `src/screens/` | `live` (`/venue`), `wall`, `editor` (`/venue/:venueId/edit`), `bench`, `not-found` |
| `src/hooks/` | `use-open-path` |

## Verify

```bash
pnpm --filter @academorix/venue-app typecheck
pnpm --filter @academorix/venue-app test
pnpm --filter @academorix/venue-app format:check
```
