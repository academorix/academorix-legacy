# Landing triage for a parallel fan-out, 17 Nov 2026 (about 17:55 box time)

Scope: `apps/web`, plus `services/platform/website` and the `apps/operator` Website screens (this lane's). Read-only analysis; nothing here is built. Sources read: `ISSUE-REGISTER.md` (landing rows), `LANDING-QA-2026-11-16.md`, `REVIEW-LANDING-FRONTEND-2026-11-16.md`, `REVIEW-LANDING-BACKEND-2026-11-16.md`, `DESIGN-REVIEW-BACKLOG.md`, `OWNER-CHECKLIST.md` (landing sections), the hand-over (LEAD ORDER, NIGHT BATCH, section 8a), the branch log (500 commits read) and `docs/plans/landing-*.md`. Window B: land before Wed 18 Nov 08:00 Cairo (about 06:00 UTC, about 12 hours). Only S and M items are scheduled before it.

Classes (LEAD ORDER): P2 pilot flow, P3 console shell, P4 states, focus, lint. "none" = fits no class, so it sits below P4. Sizes: S under 1 hour of agent work, M one to three hours, L more.

## 1. Summary

| Bucket | Items | P2 | P3 | P4 | none |
| --- | --- | --- | --- | --- | --- |
| Doable now, in 9 families (F1 to F9) | 28 | 1 | 0 | 9 | 18 |
| Excluded: keep-out | 8 | 0 | 0 | 0 | 8 |
| Excluded: waits for a board or an owner file | 7 | 0 | 0 | 1 | 6 |
| Excluded: needs an owner decision | 9 | 0 | 0 | 0 | 9 |
| Excluded: other lane, deploy, or too large/risky tonight | 8 | 0 | 0 | 1 | 7 |
| **Open total (doable plus excluded)** | **60** | 1 | 0 | 11 | 48 |
| In progress now (N4: 4 items, N5: 8 items), not counted above | 12 | | | | |

Verified DONE on this branch and so not listed: C-25.04 (`3c14e32fd`), C-25.07 and C-25.08 (`c03018b1a`, `88c85b486`), C-29 pickers as bottom sheets and C-33 (`8af813a68`, `bb76c687e`), C-32 hero scenes, D-221 safeguarding on every plan (pricing.ts), review BLOCK 1 prices (tokens, `prices-in-content.test.mjs`), backend B1 and B2 (sentinel, cron catalogue), D3, D8 (retention cron), D9 (edge proof), D14 (entities), QA D1b (`live-shot-anchors.test.mjs`), E1 and E2 (sport terms, parity), backlog W2 (shadow sweep), W3 (headroom), W5 to W8 and A4 (Coming, Previous and Next), E2 (one kanban), Ops raw buttons (A11) and stub screens (A18).

Free for N4 and N5 (in progress, do not touch their files): N4 owns `components/land/sections/ai/**`, `styles/land/ai.css`, and `docs/land/ai.ts` strings for AI-J6, J9, J10, J11. N5 owns the motion family H2 to H5, E4, S1, F2, A2: `kit/motion.tsx`, `kit/enter*`, `styles/land/enter.css`, `sections/home/**`, `sections/modules/{schedule,front-desk,enrolment}*`, `sections/addons/*` heroes, `sections/apps/**`, and their CSS. Another agent has uncommitted CSS merge edits (`styles/land/{addons-developer-tools,addons-sms-sender,company,kit-rules}.css`, `scripts/css-cascade-proof*`): P3 CSS merges are therefore in progress too; no family below touches `styles/land/*.css` except where named, and F3 owns `integrations.css`.

## 2. Doable families (disjoint file sets, one agent each)

Wave 1 (start now, 6 agents): F1, F2, F3, F4, F5, F7. F6 joins when a slot frees. Wave 2 (only after N4 and N5 report): F8, F9. Only F3 edits `apps/web/AGENTS.md` and the two READMEs; every other family sends its doc lines to F3's agent in the report.

### F1. Token pages: states audit and fixes (P2, M, before 08:00)
Items: T01. Pay `/pay/<token>`, join `/join/<token>`, magic link `/auth/magic`, share `/s/<token>`, certificate check `/check/<number>` and `/c/<token>`, document signing. These are what a pilot family touches first (go or no-go Mon 23 Nov), so a missing state here outranks polish elsewhere.
Files: `components/pay/**`, `components/auth/**`, `components/join/**`, `components/share/**`, `components/land/sections/flows/**` (not the lint-warning lines), `app/[locale]/{pay,join,auth,c,s,check,documents}/**`, `lib/pay/**`, `lib/recognition/**`, new `scripts/token-page-states.test.mjs`.
Brief: (1) For each route list its states against `ui.md` (loading, empty, error with retry, expired or used link, wrong link, offline, disabled and pending buttons, focus order, one h1) and mark each present, missing, or broken. (2) Fix only missing or broken states with existing kit parts and tokens; buttons states only, no change to link validation, payment or session logic. (3) Write the static test that pins the states per route; end with a table in `docs/plans/landing-token-states-2026-11-17.md`.
Proof: `check-states`, `check-words`, `heading-structure.test.mjs`, `pay-route.test.mjs`, `join-route.test.mjs`, typecheck, new test. Browser look goes to the check lane.

### F2. Land form hook adoption, stage A (HIGH RISK forms, M for the first three forms; L for all nine)
Items: T02 (nine forms), T03 (C-29 form states: disabled, loading, invalid come with it).
Files: `kit/use-land-form.ts`, `kit/land-form-machine.ts`, `kit/form-states.tsx`, `sections/{company/contact-form,orgs/contact-form,oversight/briefing-form,apps/beta-form,trust/dpa-form,library/subscribe-form,addons/shared/notify,founding/apply-form,demo/booking-client,demo/form}.tsx`, `lib/forms/*`, `scripts/land-form-machine.test.mjs`, new `scripts/land-form-behaviour.test.mjs`.
Brief: (1) Switch Contact, Enterprise and Briefing to the hook, one commit per form, markup and text unchanged (html-snapshot en and ar); add disabled, loading and invalid states from the kit. (2) A deterministic behaviour test per form drives the old and new paths: same request body, same failure names, same countdown. (3) Beta and DPA next only if time allows; leave Newsletter, Notify, Founding and Demo for a later wave. Label every commit HIGH RISK (forms); the check lane must read the diff.
Before 08:00: the first three forms only. Do not touch the Briefing endpoint (excluded X03).

### F3. Pickers, check-pickers wiring and doc owner (P4, S, before 08:00)
Items: T04 (C-34: native `<select>` in the integrations directory), T05 (check-pickers decision, defaulted to the register's recommendation: HeroUI Select allowed under about eight options, wired into `lint` with `--allow` entries).
Files: `sections/integrations/directory-filter.tsx`, `styles/land/integrations.css` (`.ig-sel` only), `apps/web/package.json` (lint line), `apps/web/AGENTS.md`, `apps/web/README.md`, `components/land/README.md` (also fixes the stale pointer: ui.md with its rules index and 5g is now in this tree).
Brief: move the category filter to the existing `Picker` pattern of `sections/founding/picker.tsx` (popover on desktop, sheet on phones) or to the buttons already beside it; wire `check-pickers` into lint with a small allow file that names the six Select imports and why; update the AGENTS.md rule text and both READMEs. Proof: `check-pickers`, `check-states`, lint, typecheck, html-snapshot of `/integrations` en and ar.

### F4. Kit `Section` batch 2, Heads, and the safe lint renames (none, M; stage 2 L)
Items: T06 (HomeCapabilities, HomeDataBand, library related, apps hub devices, template how and use, coach-studio Kinds; Careers stays skipped, it redirects and cannot be proven), T07 (Heads of stage 3), T08 (lint warnings: `RelatedFor` to `relatedFor` 3, `style` prop to `look` 3, the playbook `firstOpen` 1).
Files: `sections/{home/capabilities*,home/data-band*,library/*,apps/hub*,coach-studio/*,modules/{end,body}.tsx,orgs/next.tsx,oversight/next.tsx,tours-run/run.tsx,trust/sections.tsx,tours-grow/parts.tsx,platform/overview.tsx}`, `util/related-products.tsx`, `kit/base.tsx`, `scripts/land-section.test.mjs`. EXCLUDES `sections/home/**` hero and day files and `sections/apps/**` motion files that N5 edits: take only the named data-band, capabilities and hub-devices files and re-read N5's diff first; if a file is touched, skip it and list it.
Brief: add only the props `Section` needs; one area per commit; proof is `html-snapshot` diff empty per area (en and ar, markup outside the dev flight scripts) plus `land-section.test.mjs`.

### F5. Shell menus: spacing and names (P4, S, before 08:00)
Items: T09 (C-24 stacked menus keep a 4 px gap, 6 px panel padding, selected never looks hovered; audit first, change only what differs), T10 (D17 help link keeps its "(opens in a new tab)" name).
Files: `components/land/shell/**` (header, mobile menu, product bar, footer, menus), `components/land/util/preferences/**`, shell CSS under `styles/land/` that holds `.lk-pbar*`, `.lk-menu*`, `.ld-foot*`. Does not touch the lint-warning lines in these files (browser needed, excluded X20).
Proof: `check-states`, `check-words`, lint, typecheck, a spacing grep recorded in the commit body; no behaviour change.

### F6. Ops Website screens: tidy (none, M; before 08:00 except T14)
Items: T11 (A17 new-tab names: one shared `ExternalLink`, 5 anchors), T12 (A15 and D8: the 13 hand-made `bg-*-soft` strips become `Notice`, and `bg-white` on the preview iframe becomes a token), T13 (A9 toast versus inline: write the exception down), T14 (A10: use `Loading`, `LoadError`, `Empty`, `ReasonDialog` instead of the parallel set; L, do not schedule before 08:00), T15 (A8 and A20: operator AGENTS.md records the direct `/website/operator/*` calls and the Website PII row).
Files: `apps/operator/src/screens/website/**`, `apps/operator/src/lib/website/**`, `apps/operator/AGENTS.md`.
Proof: `cd apps/operator && mise exec -- pnpm run typecheck`, its lint, `src/lib/website/*.test.ts` through the node test runner for the files touched.

### F7. Website service: small conformance items (none, S to M)
Items: T16 (D10 add `publicWebsiteFallbackReport` and `publicWebsiteRedirectHit` to `services/endpoints.json`), T17 (D11 docs: fold `content-README.md` into `README.md`, fix the AGENTS.md link to the missing plan file, update the platform list in `services/README.md`), T18 (D6 stage the history row before the external write or log the transaction id; M), T19 (D7 and D16: write the operator-trail scope note, log in `fromRecordOn`, add test weights, note the local fake in `content-source.ts`).
Files: `services/platform/website/**`, `services/endpoints.json`, `services/scripts/test-weights.json`, `tests/e2e/api/inventory.json` (generated by script only).
Proof: `node tools/scripts/endpoint-registry.mjs`, the hooks generator `--check`, `cd services && pnpm run typecheck`. Name the service so the check lane runs `lane-test platform/website`; never run it with a broader path.

### F8. Visual fit after N5 (none, M each; wave 2, only if N5 reports before about 21:00 UTC)
Items: T20 (A1 the whole phone at true proportions in every phone hero), T21 (O2 product frames bleed past the right edge on phones, text cut), T22 (O3 faint hairline above the home console frame), T23 (E3 enrolment: the form on a white surface panel, shadow on the page ground).
Files: `kit/shot.tsx`, `sections/modules/{hero,enrolment*}.tsx`, hero stage CSS in `styles/land/{enter,modules,home}.css`. Needs a local preview look at 390 and 1440 through `box-heavy`, ports 4081 to 4089; run `shadow-sweep.mjs` on the touched routes; delete the `.next-408*` folder afterwards.

### F9. After N4 and N5: checks and generated files (none, S, wave 2)
Items: T24 (AI-J5 the language switch keeps `#hash`: read `lib/` and the menu, add a small test), T25 (AI-J8 grep that no copy claims tracking outside football match video, ar and ru too), T26 (W1 and H1 verify count-up, draw-in and settle states against the enter runtime; report gaps to the lead, do not fix N5's files), T27 (translation delta for strings the waves changed: `node scripts/land-i18n-missing.mjs --check`, export, hand the delta to the translation step; never edit `public/i18n/*.json` by hand), T28 (a closing proof run: `html-snapshot` of 20 routes en and ar against the commit before the wave).
Files: read-only except new tests and the generated delta files.

## 3. Item list for the doable families (T01 to T28)

T01 token pages states (F1, P2, M). T02 forms hook adoption (F2, none, M then L). T03 C-29 form states (F2, P4, S). T04 C-34 directory select (F3, P4, S). T05 check-pickers wiring (F3, P4, S). T06 Section batch 2 (F4, none, M). T07 Heads (F4, none, M). T08 safe lint renames (F4, P4, S). T09 C-24 menu spacing (F5, P4, S). T10 help link name (F5, P4, S). T11 new-tab names (F6, none, S). T12 Notice strips (F6, none, M). T13 toast exception (F6, none, S). T14 parallel primitives (F6, none, L). T15 operator AGENTS rows (F6, none, S). T16 endpoints.json (F7, none, S). T17 service docs (F7, none, S). T18 history before write (F7, none, M). T19 notes and weights (F7, none, S). T20 phone in hero (F8, none, M). T21 phones bleed (F8, none, M). T22 hairline (F8, none, S). T23 enrolment panel (F8, none, S). T24 AI-J5 (F9, none, S). T25 AI-J8 (F9, none, S). T26 W1 and H1 verify (F9, none, S). T27 translation delta (F9, none, S). T28 snapshot proof run (F9, none, S).
Landing before 08:00: all S and M items of F1 to F7, plus F8 and F9 only if N4 and N5 finish early. Not before 08:00: T14 (L), the remaining six forms of T02 (L), T07 Heads if the Section batch is not green first.

## 4. Excluded items (X01 to X32), with the reason

Keep-out (staff access and sessions, money, permissions, retention and deletion, data migrations, theme files, deploys, new dependency):
- X01 C-22 "Start 15-day free trial" shown to everyone while the start is by invitation: self-service entry, plus an owner choice. `docs/land/site.ts`, CTA tokens.
- X02 Money display: A7 and D2 `minorAmountText` (`apps/operator/src/lib/website/values.ts`), D13 `formatFixed`, D15 `llms.txt` using `formatMoney` ("AED 249" against "249.00"), P7 one display-currency store, `athleteCrossoverIn` in the domain package.
- X03 Owner checklist 19: the 1% fee prints two ways (money copy).
- X04 D4 scheduled publish keeps running on the scheduler's authority (permissions).
- X05 D12 v4 ids in the migration 4 seed (data migration of existing rows).
- X06 B10 Devanagari, Bengali, Malayalam, Han, Urdu and Persian fonts (`@fontsource/*`, a new dependency, build lane).
- X07 Studio `netWord` field and the seed import (owner checklist 20, a deploy and a data import).
- X08 Branch rebase and the repo-tidy deletes (lead, and the owner's two-copies rule).

Waits for a board or an owner file (design canvases are not on this box):
- X09 C-28 recapture of product frames and D-204 to D-220 board-driven redraws (`LAND_CANVAS` needed).
- X10 D1 Community, Desk, Video and Planner pages, `/product/front-desk` redirect (boards listed in `LANDING-CHANGED-BOARDS-2026-11-17.md`).
- X11 D4 Venue 3D hero, D3 work-surface frames, A3 Ads hero, E5 enrolment tiles.
- X12 W4 and A3 official logo files for Microsoft 365, Zendesk, Freshdesk, Tawk.to, Google Workspace, Entra ID, Okta, OpenStreetMap.
- X13 O1 capability hero collage cut with about 200 px empty below (a design question in the QA report).
- X14 AI-J3 a judo photo for the library.
- X15 Hero titles inside their column (needs the corrected board to compare).

Needs an owner decision:
- X16 The 17 "ask" Coming labels (defaulted to leave as they are; "labels OK" or numbers).
- X17 The Oversight briefing endpoint `/api/forms/oversight` (HIGH RISK forms; checklist 21; recommendation: kind `oversight` reusing `enterpriseSchema` if the fields are equal).
- X18 AI-J1 the "Type @" line (build the mentions or drop the line from `docs/land/ai.ts`, ar and ru).
- X19 AI-J4 highlights if the clip runner is not ready; AI-J2 wording kept if persona tools ship.
- X20 Checklist 16: the ten sport "AI and analysis" chips, if the flags are still off at launch.
- X21 Ops strings (review BLOCK 2): move the bundles into the shared catalogs with Russian, or write the en and ar exception down.
- X22 D5 reasons and a second operator for page publish, schedule and redirects (changes operator step-up policy).
- X23 D2 add-on chips Live while the price book says soon (build lane flips the price book first).
- X24 D12 and D13 of the front-end review, AI-J7 and AI-J9: `ui.md` amendments (lead edits `docs/standards/ui.md`; proposals are in `LANDING-UI-STANDARD-PROPOSALS.md`).

Other lane, too large, or needs the browser:
- X25 P8 `LandForm` on `@academorix/forms/web` (forms package lane, HIGH RISK).
- X26 Sweep item 1: content types generated from the Studio schema (waits until Friday).
- X27 B3, B4, B5 and D9: the `ld-*` CSS layer exception and per-route CSS splitting (L, ui.md decision first).
- X28 The other 40 of 47 lint warnings (effects, refs, timers in header, product bar, maps, day scene; each needs a browser check). Listed in `landing-lint-warnings-2026-11-17.md`.
- X29 Analytics F3: GA4, Meta and Google Ads add the full page address (analytics package lane, checklist 18).
- X30 The seven boundary crossings not routed through a contract (notify seam, payments seam, domain contract entry, recognition client, Oversight leads endpoint, canvas product keys).
- X31 Intercom code in `services/platform/support` (support lane) and C-25.01 to C-25.03, C-25.05, C-25.09 to C-25.15, C-35, C-36 to C-39 (other apps and lanes).
- X32 P3 CSS safe merges: in progress by another agent (uncommitted edits in the tree); do not start a second one.

## 5. Order and conflicts

1. Wave 1 files never overlap: F1 (token pages), F2 (form sections and `lib/forms`), F3 (integrations filter, docs), F4 (listed section areas), F5 (`shell/**`), F7 (services). F6 (operator) shares nothing with them.
2. F4 and F2 both live under `components/land/sections/`: F4 must not edit any of the ten form files named in F2, and F2 must not edit `kit/base.tsx`.
3. F8 and F9 read N5's output: start them only after N5 and N4 report clean and committed.
4. Each family commits by explicit path, own check request, no waiting for the answer; HIGH RISK labels (forms: F2) go in the commit body.
5. Highest value: F1 (P2 outranks everything), F2 (largest open work and the form states of C-29, HIGH RISK so read by the check lane), F3 (a lint guard that keeps the picker rule true, small and sure).
