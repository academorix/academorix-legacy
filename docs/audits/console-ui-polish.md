# Console UI polish audit (row 3.17)

One section per domain. Each pass checks the items below against `docs/standards/ui.md` and adds a
before/after screenshot pair (light + dark, LTR + RTL) under `docs/audits/console-ui-polish/<domain>/`.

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
| Safety, medical and documents | | | open |
| Messaging and notifications | | | open |
| Money (invoices, payments, payroll, expenses) | | | open |
| Marketing and CRM | | | open |
| Reports and analytics | | | open |
| Settings and appearance | | | open |
| Studio | | | open |
| Auth and onboarding | | | open |
