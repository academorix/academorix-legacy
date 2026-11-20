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
| Type scale and radius ratchet: raw `text-*` sizes and `rounded-[…]` radii are at 0 and can only stay there | `apps/console/scripts/typography-ratchet.test.mjs` | done (588 → 0, 14 → 0) |
| Concentric radii (`rounded-concentric`), optical icon alignment, `rounded-inherit` for stretched press targets | `styles.css` polish passes | done |
| Surface depth: card < raised row < overlay (`bg-overlay` + `shadow-overlay`); the console's own floating panels (context menu, mention picker, coach mark, install nudge, drag hint) moved off `shadow-lg` | `styles.css`, component classes | done |
| Hover, press (98%), disabled and focus language for every pressable; floating panels enter with the brand burst curve (`motion-overlay`); all flattened by the reduced-motion rule | `styles.css` | done |
| Focus ring on form and drawer fields; no positive `tabindex` in the console | `styles.css` | done |

## Per-domain checklist

For every page and drawer in the domain:

- [x] Concentric radii (inner radius = outer radius − padding) and optical alignment of icons with text
- [x] Surface depth: card on page, elevated overlay on card; dark mode keeps the same order
- [x] Hover, press and focus states on every interactive element
- [x] Skeleton while loading, `EmptyState` (what · why · action), `ErrorState` with a next step
- [x] Type scale from `type-*` utilities only; money and counts in `type-data` / table cells
- [x] Keyboard order follows the reading order; focus ring visible on every stop
- [x] RTL: layout mirrors, directional icons flip, Latin data stays isolated
- [ ] Before/after screenshots attached

| Domain | Pages + drawers checked | Screenshots | Status |
| --- | --- | --- | --- |
| Athletes and families | athlete drawer (guardians, consents, documents, enrollments, card, history, billing, performance), guardian 360: loading skeleton, ErrorState with retry, EmptyState (what · why) on every section — guarded by `apps/console/scripts/athletes-states.test.mjs` | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |
| Teams, sessions and scheduling | schedule list, map, attendance register drawer, move dialog: every load error has a retry (attendance register, move preview were missing one); EmptyState (what · why) for an empty range, an empty venue and a team with no athletes — guarded by `apps/console/scripts/schedule-states.test.mjs`. Teams, rosters, seasons and matches already had skeleton / ErrorState / EmptyState | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |
| Attendance | registers (list, KPI strip, Focus Mode), check-in + credentials, attendance analytics and the athlete drill-down: Focus Mode's empty day and the analytics breakdown, mix and drop-out lists now use EmptyState (what · why); the check-in KPI strip stops pulsing when the board fails (the board shows the retry); chart series, mix legend, register status, RSVP, "in a row" and the range counts are translated (en / ar / ru, ICU plurals) instead of hard-coded English; register columns relabel on a language switch — guarded by `apps/console/scripts/attendance-states.test.mjs` | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |
| Development and player cards | overview, skills, goals (team board + drawer), performance (team results, sessions, athlete tests, suggestions, norms, squad entry), pathways + scouting (stages, prospects, watch lists, notes drawer), awards (issued, templates, award drawer) and the player card: the awards templates tab and the scouting overview now offer a retry on a load error; every EmptyState and table empty slot carries a why line (what · why), and the watch-list card's bare "Empty" line is now an EmptyState; the attribute radar's series names (Now / Previous) and its table caption are translated (en / ar / ru) — guarded by `apps/console/scripts/development-states.test.mjs` | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |
| Safety, medical and documents | access log, consent report, credentials, incidents, safeguarding (open + closed), medical status, signature requests: every empty table and EmptyState carries a why line (what · why) — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |
| Messaging and notifications | notification template copy sheet: the in-app-only empty state says why its wording can't change; the other notification pages pass the same guard; messaging (inbox, thread, search hits, mute, broadcast sheet): the inbox no longer shows a skeleton under its load error, and an empty inbox is an EmptyState (what · why) — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |
| Money (invoices, payments, payroll, expenses) | cases, dunning, refunds, wallets (balances + activity), expenses (list, recurring, vendors), payroll (runs, profiles): every empty table carries a why line; the ZATCA invoice preview error offers a retry — guarded by `apps/console/scripts/domain-states.test.mjs`. The order quote and instalment schedule hints stay inline form hints | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |
| Marketing and CRM | Read 19 Nov against `ui.md` and L1-L22: marketing reports, campaigns (list, wizard, detail), audiences + builder, automations + editor, templates + editor, content editor, short links, referrals, settings, the household consent card, and the CRM leads board (`enrollment/leads-view.tsx`). Marketing reports' empty range says why; the other pages pass the same guard — guarded by `apps/console/scripts/domain-states.test.mjs`. **Findings, no code change needed:** one solid main action per view and danger actions flat (L10): `campaign-detail.tsx:146-168` (Edit secondary, Approve key, Cancel danger-soft), `automation-editor.tsx:235`, `household-marketing.tsx:229-241`, `leads-view.tsx:199-208`; list pages use `ResourceTable` or `PageState` / `ErrorNote` + skeleton for loading, error with retry and empty (`short-links-view.tsx:252,308`, `leads-view.tsx:269-271,395`, `household-marketing.tsx:73-79`); no physical-direction classes (`ml/mr/pl/pr/left/right`), the wizard's arrows flip with `rtl:-scale-x-100` (`campaign-wizard/index.tsx:504,530`); no hard-coded English strings or raw `toFixed` money; dates and numbers go through `Intl` with the format locale (`shared.tsx:120-141`); no compound field (L14) built by nesting an input in a frame. **Open, owner/lead call:** the leads board's page actions are `size="sm"` (`leads-view.tsx:199,205`) while every marketing page uses the default size (L16 allows a level difference only; both are page-level, so decide whether the dense board keeps small). No new words, so no keys file. | owed to the check lane (no browser on this box); see list below | states done; polish passes 1-7 done; screenshots owed |
| Reports and analytics | reports home (exports, schedules, schedule drawer, digest preview), report view, report charts, academy and front-desk dashboards: every EmptyState carries a why line; the digest preview error offers a retry — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |
| Settings and appearance | connectors (search, not found, activity), webhook deliveries, framework pages, sales and billing, organization entities, users and access: the bare "nothing to set at this level" lines are now EmptyState; every empty state carries a why line — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |
| Studio | home, board editor (canvas, toolbar, inspector, roster, timeline, comments, live), plan / set / lineup builders, drill library, event map, Studio AI, share menu: every load error offers a retry and every empty list is an EmptyState with a why line; the plan builder's drop zone and Studio AI's "nothing to change" answer stay inline hints — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |
| Auth and onboarding | sign-in, sign-up (account, academy, verify steps), forgot / reset password, auth status, /me/security, the academy and personal journeys, wizard frame, onboarding checklist: same checks, no violations found — guarded by `apps/console/scripts/domain-states.test.mjs` | pending (needs the app running) | states done; polish passes 1-7 done (screenshots pending) |

## Screenshots (owed to the check lane)

This box has no browser, so no before/after pair was captured for any domain. The check lane captures them (light + dark, LTR + RTL, desktop and phone width) into `docs/audits/console-ui-polish/<domain>/`. For Marketing and CRM:

- Marketing: campaigns list, campaign wizard (each of the five steps, with the Back / Next pair), campaign detail (awaiting approval, with the cancel confirm open)
- Audiences list and the audience builder drawer (live count)
- Automations list and the automation editor (archive confirm open)
- Templates list and the template editor; content editor with the language tabs and preview
- Short links list, create modal and the QR print preview
- Referrals list with pagination; marketing reports (empty range and filled); marketing settings
- Household marketing consent card (capture form open, history open)
- CRM: leads board (list view and canvas view), the lost-reason dialog and the message sheet
