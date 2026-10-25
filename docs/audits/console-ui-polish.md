# Console UI polish audit (row 3.17)

One section per domain. Each pass checks the items below against `docs/standards/ui.md` and adds a
before/after screenshot pair (light + dark, LTR + RTL) under `docs/screenshots/console/<domain>/`.

## Console-wide baseline (in place)

Set once in `apps/console/src/styles.css`, guarded by `apps/console/scripts/polish-baseline.test.mjs`:

| Item | Where | Status |
| --- | --- | --- |
| Reduced motion: every transition/animation lands at once; spinners and progress keep turning slowly | `@media (prefers-reduced-motion: reduce)` global rule; brand `tokens.css` zeroes the motion tokens | done |
| Visible focus ring on bare keyboard stops (links, row buttons, `tabIndex` cards) at zero specificity | `:where(…):focus-visible` | done |
| Tabular numerals in table cells and description lists | `:is(.table__cell, dd)`; inline figures use `type-data` | done |
| RTL mirrored directional icons | `ci/scripts/check-rtl.mjs` (lint gate) | done |
| Pending press feedback (spinner on `isPending` buttons) | `.button[data-pending]` | done |
| Surface hover / selected hierarchy, light + dark | `--surface-hover`, `--surface-selected` | done |
| Toast tone, start-edge bar, reachable close | `.toast--*` | done |
| Type scale and radius ratchet: raw `text-*` sizes (588 → 480 → 251) and `rounded-[…]` radii (14 → 5) can only go down; each pass lowers the ceiling | `apps/console/scripts/typography-ratchet.test.mjs` | ratchet in place; see "Type scale pass (ACA-513)" |
| `type-*` utilities sort before font-size / weight / leading / tracking utilities, so `type-small font-semibold`, `type-title italic`, `type-data text-sm` render as written (the bare `font` shorthand used to sort last and reset them) | `@utility type-*` in `src/styles.css` opens with `font-family`; guarded by the same ratchet test | done |

## Per-domain checklist

For every page and drawer in the domain:

- [ ] Concentric radii (inner radius = outer radius − padding) and optical alignment of icons with text
- [ ] Surface depth: card on page, elevated overlay on card; dark mode keeps the same order
- [ ] Hover, press and focus states on every interactive element
- [ ] Skeleton while loading, `EmptyState` (what · why · action), `ErrorState` with a next step
- [ ] Type scale from `type-*` utilities only; money and counts in `type-data` / table cells
- [ ] Keyboard order follows the reading order; focus ring visible on every stop
- [ ] RTL: layout mirrors, directional icons flip, Latin data stays isolated
- [ ] Before/after screenshots attached

| Domain | Pages + drawers checked | Screenshots | Status |
| --- | --- | --- | --- |
| Athletes and families | athlete drawer (guardians, consents, documents, enrollments, card, history, billing, performance), guardian 360: loading skeleton, ErrorState with retry, EmptyState (what · why) on every section — guarded by `apps/console/scripts/athletes-states.test.mjs` | pending (needs the app running) | states done |
| Teams, sessions and scheduling | schedule list, map, attendance register drawer, move dialog: every load error has a retry (attendance register, move preview were missing one); EmptyState (what · why) for an empty range, an empty venue and a team with no athletes — guarded by `apps/console/scripts/schedule-states.test.mjs`. Teams, rosters, seasons and matches already had skeleton / ErrorState / EmptyState | pending (needs the app running) | states done |
| Attendance | registers (list, KPI strip, Focus Mode), check-in + credentials, attendance analytics and the athlete drill-down: Focus Mode's empty day and the analytics breakdown, mix and drop-out lists now use EmptyState (what · why); the check-in KPI strip stops pulsing when the board fails (the board shows the retry); chart series, mix legend, register status, RSVP, "in a row" and the range counts are translated (en / ar / ru, ICU plurals) instead of hard-coded English; register columns relabel on a language switch — guarded by `apps/console/scripts/attendance-states.test.mjs` | pending (needs the app running) | states done |
| Development and player cards | overview, skills, goals (team board + drawer), performance (team results, sessions, athlete tests, suggestions, norms, squad entry), pathways + scouting (stages, prospects, watch lists, notes drawer), awards (issued, templates, award drawer) and the player card: the awards templates tab and the scouting overview now offer a retry on a load error; every EmptyState and table empty slot carries a why line (what · why), and the watch-list card's bare "Empty" line is now an EmptyState; the attribute radar's series names (Now / Previous) and its table caption are translated (en / ar / ru) — guarded by `apps/console/scripts/development-states.test.mjs` | pending (needs the app running) | states done |
| Safety, medical and documents | access log, consent report, credentials, incidents, safeguarding (open + closed), medical status, signature requests: every empty table and EmptyState carries a why line (what · why) — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done |
| Messaging and notifications | notification template copy sheet: the in-app-only empty state says why its wording can't change; the other notification pages pass the same guard; messaging (inbox, thread, search hits, mute, broadcast sheet): the inbox no longer shows a skeleton under its load error, and an empty inbox is an EmptyState (what · why) — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done |
| Money (invoices, payments, payroll, expenses) | cases, dunning, refunds, wallets (balances + activity), expenses (list, recurring, vendors), payroll (runs, profiles): every empty table carries a why line; the ZATCA invoice preview error offers a retry — guarded by `apps/console/scripts/domain-states.test.mjs`. The order quote and instalment schedule hints stay inline form hints | pending (needs the app running) | states done |
| Marketing and CRM | marketing reports: the empty range says why; the other marketing pages pass the same guard — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done |
| Reports and analytics | reports home (exports, schedules, schedule drawer, digest preview), report view, report charts, academy and front-desk dashboards: every EmptyState carries a why line; the digest preview error offers a retry — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done |
| Settings and appearance | connectors (search, not found, activity), webhook deliveries, framework pages, sales and billing, organization entities, users and access: the bare "nothing to set at this level" lines are now EmptyState; every empty state carries a why line — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done |
| Studio | home, board editor (canvas, toolbar, inspector, roster, timeline, comments, live), plan / set / lineup builders, drill library, event map, Studio AI, share menu: every load error offers a retry and every empty list is an EmptyState with a why line; the plan builder's drop zone and Studio AI's "nothing to change" answer stay inline hints — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done |
| Auth and onboarding | sign-in, sign-up (account, academy, verify steps), forgot / reset password, auth status, /me/security, the academy and personal journeys, wizard frame, onboarding checklist: same checks, no violations found — guarded by `apps/console/scripts/domain-states.test.mjs` | sign-in, sign-up, forgot password: after only, 2026-10-25 (`docs/screenshots/console/auth/`); journeys need a signed-in run | states done |

## Type scale pass (ACA-513, 2026-10-25)

- Converted 229 raw sizes to the scale: `text-sm` → `type-small`, `text-base` → `type-body`,
  `text-lg` → `type-body-lg`, where the swap is safe without a side-by-side check — the class list
  sets its own weight (`font-medium` / `font-semibold` …, which now wins over the `type-*`
  shorthand), or the element is a block (`p`, `div`, `li`, `ul`, `dl`, `dd`, `table` …) that does
  not inherit a bold weight.
- Left on purpose (251): `text-xs` (88 — the scale has no 12px regular role; `type-caption` is
  Geist 500, a visible change), `text-xl` and larger (headline numbers / hero copy, no 1:1 role),
  inline `span` / `a` / `label` / components without their own weight (they may sit in a bold
  parent; `type-*` resets the weight), and sizes inside `clsx()` / template strings or behind a
  breakpoint (`xl:text-xl`).
- Radii: `rounded-[var(--radius)]` → `rounded-lg`; field inputs → `rounded-field`; focus wrappers
  around a `Button` / `Card` → `rounded-3xl` so the ring is concentric with the control;
  `calc(var(--radius)*2)` → `rounded-2xl`; 2px swatches → `rounded-xs`. Kept: three
  `rounded-[inherit]` (inner layers follow their card), the 1px slash and the 1.75rem auth stage.
- States: hover added to bare buttons that had only a focus ring (drag handles, row buttons,
  connector cards, text links, chip remove); the goals board name link keeps the global focus ring.

## Screenshots (ACA-514)

`tests/e2e/screens/console-polish.spec.ts` (`E2E_ONLY=screens pnpm --filter @academorix/e2e
screens:console`) writes `docs/screenshots/console/<domain>/<page>-<light|dark>-<en|ar>.png` at
1440×900. The auth pages need no backend; the signed-in domains need the local API up and seeded
plus `ACADEMORIX_DEMO_PASSWORD` (they skip otherwise). "Before" shots are no longer possible —
the polish passes landed before capture — so every domain records "after" only.

Captured 2026-10-25 on ci-box: `auth/` (12 shots, light/dark × en/ar). The signed-in domains
(athletes … studio, 88 shots) wait for a run with a seeded API and `ACADEMORIX_DEMO_PASSWORD`
(owner / lander): start the API, seed, export the password, run the command above, commit the PNGs.
