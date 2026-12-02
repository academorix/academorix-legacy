# 0079 — Product apps own a path on the academy host (Venue first)

- Status: Accepted (CTO Idris, 28 Nov 2026, FIG-88)
- Date: 2026-11-28
- Amended: 2026-11-28, "Amendment 2026-11-28: every product app owns a path prefix (the Website editor at
  `/website/*`)" below (owner yes via CTO Idris, FIG-88): decision 1's fixed list becomes one table of product apps,
  with the rule for adding a row
- Deciders: the owner (28 Nov 2026, FIG-88: Venue leaves the console and becomes its own app on the same sign-in);
  Idris (CTO: the path design, the 12 Dec scope, desktop in the system browser); Claude (write-up)
- Issue: ACA-2653 (HIGH, due 12 Dec 2026); related ACA-2643 (console bundle diet)
- Amends: ADR 0014 §6 ("Features are paths, not hosts"): a path may now be served by its own Worker
- Related: ADR 0008 (Sentry, no personal data), ADR 0014 §§2, 4, 5 and 9, ADR 0053 (the `assertApp` gate), ADR 0058
  (the Venue shape model and `@academorix/venue`), ADR 0072 (repo layout), `apps/academorix/docs/src/internal/standards/ui.md` 5k and 5g.13,
  `apps/academorix/docs/src/internal/standards/aca-2653-shared-parts.md`
- Numbered 0079 (written as 0074, renumbered 28 Nov): 0073 is taken by the video-analysis ADR on the Vision
  branch and 0074-0078 by ADRs on other branches (0074 in-app RTMPS broadcaster, ACA-1441; 0075 company funnel;
  0076 device proof with WebAuthn; 0077 resident academies; 0078 billing accounts).

## Context

- **The console is over its size.** The restore budget is 3900 KiB gzip total until 15 Dec 2026
  (`packages/academorix/cli/src/config/check/console-bundle-budget.json`, `temporary.restore`). The verified deploy-like build of the 22c diet
  line measures 4499.1 KiB. Of that, about 270 KiB leaves with the four Venue routes: three.js (126.5), its scene
  glue, `@academorix/venue` (42.7) and the console's own Venue views (49.4). Nothing outside those routes imports
  `three` or `@academorix/venue`, so the cut is clean.
- **Venue is a product of its own.** The owner treats it as "Venue by Academorix", with its own design canvas
  (`venue-canvas`): a plan and 3D view of the place, the editor, the wall, and later pickups, issues,
  building, emergency, conditions, tournaments and the living venue. It grows on its own schedule and should not
  grow the console.
- **ADR 0014 §6 says features are paths, not hosts.** A host per feature reloads the page, splits cookies and adds
  CORS and CSP origins. A separate `venue.` host would also break §2 (one level under the apex, the slug `venue`
  would have to be reserved), §4 (custom domains have their own host-only session) and §5 (the per-tab academy
  comes from the host). So Venue must leave the console's bundle without leaving the console's address.

## Decision

1. **A product app may own a path prefix on every console host.** Venue owns `/venue` and `/venue/*` on
   `console.academorix.com`, every `<slug>.academorix.com`, every verified custom domain, `staging.console.` and the
   dev and preview hosts. The list of owned prefixes is fixed in code (`/venue` only, for now); a new one needs an
   amendment to this record.
2. **Its own Worker, reached by a service binding.** The app (`apps/venue`, package `@academorix/venue-app`; the
   name `@academorix/venue` stays the engine of ADR 0058) is built and deployed as its own Worker,
   `academorix-venue`, with no route, no custom domain and no public address of its own. The console Worker
   forwards `/venue` and `/venue/*` to it through a Cloudflare service binding (`env.VENUE`). The forward runs
   after the retired-host and reserved-host checks, the slug-move and host redirects and the custom-host step
   (`customHostRoute`: the PKCE hand-off and the same-origin `/api` proxy), and before the console's own page.
   The answer is wrapped by the console's `secured()`, so every host keeps the headers of ADR 0014 §9. The match
   is exact: `/venue` and `/venue/…`, never `/venues` or `/venue-bench`. The edge Worker (`workers/platform/edge`) takes the
   same rule when it takes over production hosts.
3. **Same origin, so the sign-in carries over with no hand-off and no server change.**
   - The session cookie (`Domain=academorix.com`, ADR 0014 §4), and on a custom domain its host-only `__Host-`
     session, reach `/venue/*` like any console path. Venue calls the same API the same way the console does.
   - The tenant comes from the host as `X-Tenant-Hint` (ADR 0014 §5, AGENTS rule 10); two tabs on two academy
     hosts each show their own Venue.
   - The active scope is sent as `X-Scope-Path`, honoured only inside the caller's grants and re-checked by the
     server.
   - The session lock (`@academorix/web-ui/lock`, `session_locked`), step-up and the activity beacon work as in
     the console; the wall sends no beacon, as today.
   - A support session stays acting-for: its credential lives in the tab's `sessionStorage`, which a same-origin
     document load in the same tab keeps.
   - No new endpoint, CORS origin, cookie or realm. Permissions stay the server's answer (`facilities.view`,
     `facilities.manage`).
4. **Signed out goes to the console's sign-in and back.** Venue sends the browser to `/sign-in?next=/venue/…`.
   After sign-in the console reaches `/venue/…` by a full-document navigation, never a client-side one, so the
   console keeps a small `/venue/*` stub that only calls `window.location.replace`. The two old console addresses
   (`/academy/facilities/venue-bench`, `/academy/facilities/venues/:id/edit`) redirect the same way.
5. **The console keeps one entry, "Open Venue →".** It replaces the nav item `venue` (Today rail, Schedule) and its
   ⌘K command: a plain link with the arrow, a full-document load in the same tab (⌘-click opens a new tab). It is
   shown only when the server's grants open the `facilities` area (`facilities.view`) and the `facilities` module is
   on; the console hides it, and Venue and the API refuse on their own. No `assertApp` gate (ADR 0053) is added:
   Venue is in every plan. How the entry looks is written in `apps/academorix/docs/src/internal/standards/ui.md` 5k.
6. **No Venue code in the console bundle, proved by two fail-closed guards.**
   - A source guard in the console's tests fails when `apps/academorix/console/package.json` lists `three`, `@types/three` or
     `@academorix/venue`; when any file under `apps/academorix/console/src` or `apps/academorix/console/src/worker` imports
     `@academorix/venue`, `@academorix/venue/*`, `three` or `three/*`; or when the console's Venue folder exists.
     The list is data (one entry per product app), so a later app joins by adding a row.
   - A build-output guard: the measured build records every module id under `packages/venue/venue/`, the old
     Venue folder or `three` in any chunk, and `console-bundle-budget.mjs` fails when that list is non-empty or
     missing. It matches by module path, never by chunk name (`venue-map-*.js` is the console's MapLibre map and
     must pass). It catches a pull through a shared package, which the source guard cannot see.
7. **Shared parts move, never copy.** What the Venue views take from the console today (about twenty parts) moves
   to `@academorix/web-ui`, `@academorix/console-kit` or the named shared package before the views move. Neither app
   imports the other. The list is `apps/academorix/docs/src/internal/standards/aca-2653-shared-parts.md`.
8. **Desktop opens Venue in the system browser** until the desktop shell can host it. The desktop app signs in with
   a keychain bearer, not the cookie, so the entry hands the address to the system browser there, which signs in
   through the normal web flow.
9. **Deployed through CI only.** `frontends.yml` and `deploy-frontends.sh` gain the target `venue`; `all` deploys
   Venue before the console, because a console deploy with a binding to a Worker that does not exist fails.
   Production goes through the GitHub Environment approval like every frontend. No DNS record or certificate
   changes: there is no new host.

## Consequences

- The console loses about 280 KiB gzip (chunks, the editor's local-data module and the Venue strings), which, with
  PostHog after consent and the ACA-2643 cuts, is planned to bring the deploy-like total to 3900 KiB or under. Until
  16 Dec any train that grows the console total cuts as much in the same train (ui.md 5g.13).
- Venue gets its own bundle budget (the 3D chunk line of ADR 0058, 220 KiB, moves there) and its own measurement in
  CI.
- Two Workers deploy in order. A preview console binds to the Venue Worker's live version, not the pull request's;
  a pull request that touches one app is tested against the other's live version.
- The Venue catalogue strings (433 keys in 15 languages) leave the console's catalogue for a `venue` part.
- The editor's browser data (IndexedDB `academorix-venue-editor`, `localStorage` prefix `academorix.venue-draft`)
  stays on the same origin. The console clears it on sign-out by name, importing no Venue code, and Venue purges
  another person's drafts at boot before it renders.
- Desktop users lose the in-window Venue until the shell can host it.
- The pattern repeats: the Website editor or Studio can leave the same way, with one row in the owned-prefix list
  and one in the guards.

## Alternatives

- **A separate `venue.academorix.com` host. Rejected.** It is the "host per feature" ADR 0014 §6 rules out: a full
  reload and a second origin for CORS and CSP. `venue.<slug>.academorix.com` is two levels, outside the wildcard
  certificate (§2), so the per-tab academy from the host (§5) would be lost and every tab would fall back to the
  session default. The slug `venue`, free today, would have to be reserved. Custom domains would get no Venue at
  all, because their host-only session (§4) cannot reach another host without a new hand-off. It would also need a
  DNS record, a certificate and a CORS origin, owner steps the path design avoids.
- **Keep Venue in the console and cut elsewhere. Rejected.** The other cuts (ACA-2643, PostHog after consent) are
  needed as well; without Venue's 280 KiB the console cannot reach 3900 KiB, and Venue's own boards would keep
  growing it.
- **A lazy route group inside the console. Rejected.** The Venue routes are already lazy; they still count in the
  console's total, still pin `three` in its dependency graph and still ship with every console deploy.
- **An iframe or a separate SPA under the console's Worker assets. Rejected.** An iframe breaks the page's focus,
  history and the lock screen; mixing two builds in one assets folder couples their deploys and their caches.

## Revival trigger

Revisit when the Electron desktop shell can carry the web session to a second app (then the desktop hosts Venue
in-window), or when a product needs its own registrable host for data residency (ADR 0046).

## Amendment 2026-11-28: every product app owns a path prefix (the Website editor at `/website/*`)

- Decided: the owner (28 Nov 2026, via CTO Idris, FIG-88: the Website editor leaves the console as the reserve size
  cut, on the Venue pattern, built straight after Venue); Claude (write-up)
- Issue: the Website editor move (the new ACA issue "Move the Website editor out of the console into its own app";
  ACA-2653 until it has its id); related ACA-2643 (console bundle diet)
- Plan: rounds W0 (these docs) to W5b (staging), production 19 Dec 2026, linked on the issue

### What changes

1. **Decision 1 is generalised.** Any product app, not only Venue, may own a path prefix on every console host
   (the same hosts as decision 1). The owned prefixes are one list in code, `PRODUCT_APPS`, with one row per app;
   the console Worker's forward (decision 2), both guards (decision 6), the console's service worker denylist, the
   console's link handling and the sign-in round trip all read that list, so no second copy of a prefix exists. A
   row is added only by an amendment to this record that fills every column of the table below.
2. **The rows today.**

   | Prefix | App (folder, package) | Worker, binding | Console entry, and who sees it | Catalogue part, canvas |
   | --- | --- | --- | --- | --- |
   | `/venue` | `apps/venue`, `@academorix/venue-app` | `academorix-venue`, `env.VENUE` | "Open Venue →" (Today rail, Schedule, ⌘K); `facilities.view` and the `facilities` module | `venue`, `venue-canvas` |
   | `/website` | `apps/website-editor`, `@academorix/website-editor` | `academorix-website-editor`, `env.WEBSITE_EDITOR` | "Open Website editor →" (Settings → Website, the old-page notice, the Teams page) and "Open Website widgets →" (the settings registry, the connect page); the server opens the `website` area (`site.content.edit`), with the `sites.builder` flag for the editor and `sites.widgets` for widgets | `website`, `sites-canvas` |

   The forward table in the Worker is that data, for example
   `PRODUCT_APPS = [{ prefix: "/venue", binding: "VENUE" }, { prefix: "/website", binding: "WEBSITE_EDITOR" }]`;
   the match stays exact per row (`/website` and `/website/…`, never `/websites`, `/website-…`, `/settings/website`
   or `/teams/website`).
3. **The rule for adding a prefix.** A new row is accepted only when all of these hold; otherwise it is a new ADR,
   not an amendment.
   - **The name.** One lowercase path segment, the product's plain name as people say it (`/venue`, `/website`),
     matched exactly. It is not a segment the console still routes at the top level, not `/api`, `/assets`,
     `/sign-in`, `/connect`, `/.well-known` or any path the Worker answers itself, and not a prefix of another row.
   - **Live addresses kept.** The console's current addresses for the product either sit under the prefix already
     (the Website editor keeps `/website`, its widgets, the notification deep links and bookmarks) or redirect to it
     with a full-document load kept by the console (`/teams/website` → `/website/teams`).
   - **Same origin, nothing new on the server.** No new host, DNS record, certificate, cookie, CORS origin, realm or
     endpoint; the sign-in, tenant hint, scope, lock, step-up and support session carry over as in decision 3.
     Sockets stay under `/api`, never under the prefix; the forward passes a `101` untouched (a Worker test pins it).
   - **Own build under the prefix.** Vite `base` is `/<prefix>/`, so assets live under `/<prefix>/assets/` and never
     collide with the console's `/assets/` or another product's. Its own bundle budget and measurement in CI.
   - **Guards.** One row in each guard of decision 6: the dependencies and import specifiers the console must not
     have, and the module paths the build output must not hold. The row is in place before the console's copy is
     deleted.
   - **Browser data named.** The product's `localStorage` and IndexedDB keys are a row in
     `PRODUCT_LOCAL_STORES` (`@academorix/logic`); the console clears them by name on sign-out importing no product
     code, and the product purges another person's keys at boot before it renders.
   - **Entries and links.** One "Open <product> →" entry per place, gated by the server's answer (decision 5,
     ui.md 5k). Every client-side link the console builds (notification inbox, ⌘K, help) goes through one
     `isProductPath(path)` check over `PRODUCT_APPS` and becomes a full-document load; the console keeps a
     `<prefix>/*` stub that only calls `window.location.replace`. The sign-in `next` accepts any path under a
     listed prefix plus a bounded query (`?tab|page|section|view=[\w-]{1,64}`); anything else lands on the prefix's
     root.
   - **Deploy order.** `frontends.yml` and `deploy-frontends.sh` gain the target; `all` deploys every product
     Worker before the console (decision 9).
   - **Look.** The product follows `apps/academorix/docs/src/internal/standards/ui.md` 5k and section 2; its shared parts are listed, file by
     file, in a `apps/academorix/docs/src/internal/standards/<issue>-shared-parts.md` before the views move (decision 7).
4. **The Website editor's own points.**
   - **Realtime.** The editor opens two sockets, presence (`/presence`) and the co-edit draft (`/website/sync`,
     `sites.coedit`), both under the API (`/api/website/sync` on same-origin hosts). The shared web factory
     (`@academorix/api/http`, web entry) returns the realtime client for this app as well; only the desktop shell's
     socket stays console-only.
   - **Preview end.** Leaving the app is a document unload, not an unmount, so the app ends the site preview on
     `pagehide` with a keep-alive `DELETE /sites/preview` and on its own sign-out. The console's call on sign-out
     and its test go; the server's preview TTL stays the backstop.
   - **Unsaved work.** The editor's `beforeunload` warning already covers every full-document link back to the
     console; no extra guard.
   - **Browser data.** `academorix.website.editor.panel`, `academorix.website.editor.panel.unsent`,
     `academorix.widgets.preview` and `academorix.widgets.narrow` (`PRODUCT_LOCAL_STORES.website`); widget set-up
     drafts are already person-scoped. No IndexedDB.
   - **What stays in the console.** The connect approval page (`/connect/:platform`), because the plugin contract
     (`apps/academorix/docs/src/internal/integrations/connect-contract.md`) fixes it on the console host and in the sign-in round trip; the website
     chip on the dashboard; the `/teams/website` redirect and the `/website/*` stub.
   - **Guard row.** Dependencies `@tiptap/*`, `prosemirror-*` and `@academorix/website-editor`; imports of the same
     and of the `website` catalogue part; module paths `apps/academorix/console/src/components/website/`, `@tiptap/` and
     `prosemirror-`. The console's one rich-text editor (the platform `RichTextEditor`, ui.md 5g.6) uses none of
     them.
   - **Gate.** No `assertApp` gate (ADR 0053): the Website editor is in every plan; the seam stays.
   - **Desktop.** Decision 8 applies as written: the entries open the system browser in the desktop app.
   - **Scope.** The move and parity with today's editor, in the `sites-canvas` boards' shell (the same ruling as
     Venue's).

### Consequences of the amendment

- The console loses about 399 KiB gzip with the Website editor (about 274 KiB if the news posts move to the
  platform rich-text editor first, ACA-2643 cut 4); with Venue, PostHog after consent and ACA-2643 the plan's end
  state is about 3561 KiB, about 339 KiB under the 3900 KiB restore budget.
- Three Workers deploy in order (Venue, the Website editor, then the console); a preview console binds to both
  product Workers' live versions.
- Studio is not moved by this amendment. Studio, or any later product, joins with one amendment that adds one row
  and passes the rule in point 3.
