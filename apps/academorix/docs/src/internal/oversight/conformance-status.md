# Oversight conformance: status after the finishing run (17 Nov 2026)

The audit is `OVERSIGHT-CONFORMANCE.md` (16 Nov, read-only, in the briefs folder `.claude/worktrees` of the main repository;
this file never edits it). It judged branch `feat/oversight-beta-demo` at `4c9a856ac`. This file re-reads its rows against the
branch head at the end of the finishing run (code head `b995086c9`) and says which are now OK.

**How to read the words.** Every status is read from the code and from the static checks only (format, typecheck, lint
scripts, i18n check, spec drift check). No test, build or browser was run in this run, so **OK means "done and statically
consistent", not "seen working"**. `OK, not seen` marks a visual or behavioural row that needs the final pass
(`FINAL-PASS-LIST.md`). `BUILD LANE` and `BACKEND` mark rows that are the build lane's or `services/oversight`'s to close and
cannot be closed in this branch. `OPEN` is open work in this branch's scope that was not done.

The audit counted 177 rows: OK 68, DEVIATION-INTENTIONAL 16, DEVIATION-ACCIDENTAL 38,
MISSING 23, N-A 32. What is left is listed at the end of this file.

## 1a. Root `AGENTS.md`, rules 1 to 11

| Item | Was | Now | Evidence |
| --- | --- | --- | --- |
| R1 hooks only, adapters only in `backend.ts` | DEVIATION-INTENTIONAL | OK | `scripts/check-no-fixtures.mjs` (lint ok); `lib/backend.ts` the only adapter import |
| R1 the exception is written in the repo | MISSING | OK | root `AGENTS.md` rule 1 carries the sentence; ADR 0060 (Proposed) holds the reasons, the untracked briefs are no longer cited |
| R1 tenant and scope never request parameters | OK | OK; BACKEND for one point | contract has no authority id in an input; `getSignInContext({ host })` is public; the service must read the `Host` header and ignore a client-chosen host |
| R2 sport agnostic | DEVIATION-ACCIDENTAL | OK | `SportKey` is `@academorix/domain`'s; `SPORT_KEYS` / `NAMED_SPORT_KEYS` are the only lists (`participation.tsx`, `map-filters.tsx` read them); `sports.test.ts` holds the list to the registry (written, not run in this run) |
| R3 money in minor units | DEVIATION-ACCIDENTAL | OK | no `/ 100` and no `Intl.NumberFormat` in `settings-approvals.tsx` and `issue-step-sheet.tsx`; `money.test.ts` |
| R4 writes: hooks, `ApiError`, `aborted` | DEVIATION-ACCIDENTAL | OK, not seen | the sweep is done (AGENTS rules 1a, 1b, 17): intent keys on every form sheet and decision, revision and `useEditGuard`, a default mutation-cache failure bus and the 401 handler (`onUnauthenticated`), `lib/write-failure.ts`; the list of writes left without a key on purpose is in AGENTS "Writes" |
| R5 persona is presentation | OK | OK | server flags and `session.can.*`, including `can.administrator` |
| R6, R7 native styling and feel | N-A | N-A | web app; the mobile app is not built |
| R8 secrets | OK | OK | no secret in any file; the Worker's one secret binding is a name |
| R9 git | OK | OK | trailer on every commit; explicit paths; whether `--no-verify` was ever used cannot be seen |
| R10 tenant and scope from the session | DEVIATION-INTENTIONAL | OK on our side; BACKEND for `AuthData` | ADR 0057 (the authority principal, Accepted, on the sign-in session's branch) and our ADRs 0060 to 0066; `AuthData` itself changes on that branch |
| R11 one UI | OK with deviations | OK | `ui.md` 5h |

## 1b. `apps/oversight/oversight/AGENTS.md`

| Item | Was | Now | Evidence |
| --- | --- | --- | --- |
| 1 hooks only | OK | OK | check ran ok |
| 1a intent key, revision, `aborted` | DEVIATION-ACCIDENTAL | OK, not seen | swept over about 30 sheets; rules 1a and 1b; `lib/conflict.ts` tested (written, not run) |
| 2, 3, 4, 5, 5a, 6, 8, 9, 11, 13, 14 | OK | OK | `check-strings` ok (8,227 keys en and ar), `check-pressables`, `check-pickers`, `check-cursors`, `check-rtl` ok |
| 5 glossary (Arabic athlete word, Academorix in Latin) | DEVIATION-ACCIDENTAL | OK | the 72 messages and the one Arabic-script brand name are fixed; the six remaining uses of the letters لاعب are "pitch" and "gaming" words, and `oversight-catalogs.mjs --check` (part of `i18n check`, ok) now enforces both rows |
| 5 checklist `ru` | DEVIATION-INTENTIONAL | DEVIATION-INTENTIONAL | thirteen languages deferred by the owner |
| 7 strip | OK | OK | demo strip "Beta preview · sample data"; production strip only where the server says `beta` (rule 7, mode flag) |
| 10 nothing loads from another address | OK | OK; BUILD LANE for the object store host | the Worker builds the CSP from bindings (`OBJECT_STORE_ORIGIN` unset until the object store has a host) |
| 12 deploy is prepared, not done | OK | OK | `wrangler.jsonc` Worker with environments `demo`, `dev`, `staging`, `production` |
| 12b demo and production are one flag | (new) | OK | `lib/mode.ts`, three layers of proof, `check-no-fixtures --dist` |
| "Known gaps" hold open work | DEVIATION-ACCIDENTAL | OK | REMAINING-TASKS rows 21.1 to 21.12 carry the open work; the app guide's last section now says how the beta behaves (rewritten in this run); the spec's sections 6 and 10.9 are rewritten to current state |

## 1c. `packages/oversight/api/AGENTS.md`

| Item | Was | Now | Evidence |
| --- | --- | --- | --- |
| 1, 2, 4, 5, 6, 7, 7a, 7c, 8, 9, 10, 12 | OK | OK | contract-first discipline kept; 354 calls |
| 3 privacy is the server's, one pure module | DEVIATION-ACCIDENTAL | OK | `@academorix/oversight-api/privacy` (suppression, reach, person-in-text, export guard `assertExportable`) and `/approvals` exported and tested; the fixture imports them |
| 3a sports | (new) | OK | see R2 |
| 4 `dataRegion` | DEVIATION-ACCIDENTAL | OK | `dataRegion: { key: DataRegionId; label }` from the domain registry; both sample authorities in `uae` |
| 7b the secret is never kept | DEVIATION-ACCIDENTAL | OK | `WITHHELD_CALLS` has 21 calls (named records, API key secrets, SCIM token, signed links, single-use sign-in handles), all `gcTime: 0`; `react.withheld.test.ts` |
| 11 route table is the source of truth | OK | OK; OPEN for the diff script | ADR 0062; the script that diffs `services/endpoints.json` `oversight.*` against `OVERSIGHT_ROUTES` is not written (needs the service) |
| Errors use the platform's model | DEVIATION-INTENTIONAL | OK (decided); BUILD LANE to register | ADR 0063: the platform's error shape; 174 proposed codes in `apps/academorix/docs/src/internal/specs/oversight-error-codes.md` kept equal to the code by a test |
| Step-up refusal name | DEVIATION-ACCIDENTAL | OK | `reauth_required` is the platform's `step_up_required`, 10 minute window (ADR 0063) |

## 2. ADRs

| Item | Was | Now | Evidence |
| --- | --- | --- | --- |
| The nine decisions that deserve their own ADR | MISSING | OK (Proposed) | 0060 package, 0061 privacy, 0062 route table, 0063 wire protocol, 0064 jurisdiction and languages, 0065 audit and governed writes, 0066 cells and the Apps catalogue; the authority principal and realm hosts are ADR 0056 and 0057 (Accepted, sign-in session). The owner accepts them |
| 0004 file purposes registered | OK | OPEN (BACKEND) | new purposes listed in `BACKEND-BRIEF.md` section 6, row 17 |
| 0007, 0038 AI engine and credits | DEVIATION-ACCIDENTAL, MISSING | OPEN (BACKEND, owner) | Assistant through `platform/ai`, flag, evals; who pays for an authority's Assistant use is owner question 3 of the brief |
| 0008 error element and reporter | MISSING | OK for the app; OWNER for the DSN | `RouteError` on every route, `reportError` called by every boundary and by uncaught faults, build id and request id on the error page; Sentry is wired (ACA-812): `lib/sentry.ts` starts it after the first paint when the build has `VITE_OVERSIGHT_SENTRY_DSN`, every event goes through `lib/error-scrub.ts`, and the Worker lets the DSN host into `connect-src` through `ERROR_REPORTER_ORIGIN`; the owner sets the DSN, `ERROR_REPORTER_ORIGIN` and `cap-observability` per environment |
| 0010 placement | OK / see rows | OPEN (owner) | ADR 0066 recommends an eighth group; the go is pending |
| 0014 host map, Worker, CORS | DEVIATION-ACCIDENTAL | OK for the Worker; BUILD LANE for the runbook | the authority-host Worker and the same-origin proxy are built, so no CORS origin is needed; `apps/academorix/docs/src/internal/runbooks/domains.md` and the host map are the build lane's |
| 0018, 0019 generated hooks, endpoint registry | DEVIATION | OK (decided) | ADR 0062 |
| 0030, 0032 organizations, custom roles | DEVIATION-ACCIDENTAL | OK (relation written) for 0030; OPEN for 0032 | ADR 0057 states the relation to 0030; the fixed role set against iam groups has no record |
| 0044 manifest | DEVIATION-ACCIDENTAL | BUILD LANE | `apps/oversight/figentra.yaml` still says "Beta demo SPA on sample data" and `pii: none` |
| 0046, 0047 to 0049 | DEVIATION-ACCIDENTAL, MISSING | OK (Proposed) | ADR 0066: authority region, outside the Apps catalogue, thin modules |

## 3a. `ui.md` MUST lists

| Item | Was | Now | Evidence |
| --- | --- | --- | --- |
| Tokens only, no hex | DEVIATION-INTENTIONAL | OPEN (S) | the print rules' white page still has no paragraph in `ui.md` |
| Raw `<table>` never | DEVIATION-INTENTIONAL | OPEN (S) | same print page |
| `SummaryTable`, status and lifecycle chips, `CreateFlow`, `AvatarGroup` | DEVIATION-ACCIDENTAL | OK for tables and chips | `SummaryTable` (48 files), `ResourceTable` (14), `StatusChip`, `LifecycleChip`, `EligibilityChip`, `AttentionChip` local kit copies (commit `b4e37ba1a`); `CreateFlow` and `AvatarGroup` are not used by a screen that needs them |
| Charts: summary sentence and Show as table | DEVIATION-ACCIDENTAL | OK, not seen | `components/chart-figure.tsx` wraps every chart (overview, scorecard, score guide, participation, alert drawer) |
| Forms | OK | OK | |
| Uploads through a dropzone with limits, progress, scan, retry | DEVIATION-INTENTIONAL | OK, not seen | `components/file-upload.tsx` over `useOversightUpload`, used by brand logos, boundary import, requirement and appeal documents, inspector photos, finding replies, the portal CSV |
| Exports as menu items, large exports as jobs | DEVIATION-INTENTIONAL | OK, not seen | `ExportMenu` and the status sheet over `useExportJob`; `lib/no-local-export.test.ts` fails if a device-made export returns |
| Overlays, states | OK | OK | rule 17 (one behaviour for every data view) |
| Density | DEVIATION-ACCIDENTAL | OK, not seen | `lib/density.ts` and a setting; compact and dense need a look |
| Motion tokens and reduced motion | DEVIATION-ACCIDENTAL | OK, not seen | `lib/motion.ts` reads the tokens (0 ms; sprint and sweep 120 ms); the code field's 90 ms per cell is the owner's number |
| Screens never write `z-index` | DEVIATION-ACCIDENTAL | OPEN (S) | `components/kpi.tsx` still has `className="z-10"` (component local) and eight `z-index` rules remain in `styles.css` |
| RTL logical classes | OK | OK | `check-rtl` ok (329 files) |
| Avatars | DEVIATION-ACCIDENTAL | OPEN (S) | `person-avatar.tsx` is still a local copy; import the set from the brand package when the athlete-character branch lands |
| Maps, copy, colour not alone, AI mark | OK | OK | |
| Accessibility: axe in CI | DEVIATION-ACCIDENTAL | OK for the scan; BUILD LANE for CI | `tests/a11y/` (routes in en and ar, light and dark); no Playwright project in CI yet |
| Perf budget | DEVIATION-ACCIDENTAL | OK, not run | `packages/academorix/cli/src/core/scripts/check/oversight-bundle-budget.script.mjs` with `packages/academorix/cli/src/config/check/oversight-bundle-budget.json`; English is its own chunk; the fixture is absent from a production build |
| `ui.md` section 2 stack table row | MISSING | OPEN (S) | no Oversight row |
| `ui.md` section 7 lint list | DEVIATION-ACCIDENTAL | OK | the app's `lint` now runs info icons, toggles, notices, platform and ai-mark checks |

## 3b. `console-pr-checklist.md`

| Item | Was | Now | Evidence |
| --- | --- | --- | --- |
| Theme tokens only, comfortable, compact, dense | DEVIATION | see 3a (print: OPEN S; density: OK, not seen) | |
| Validation at field and form level, `notify.apiError` | DEVIATION-ACCIDENTAL | OK, not seen | `lib/write-failure.ts`, `FailureHost`, typed field errors on the portal CSV, `person_in_text` mapped to its field |
| Every string in en, ar, ru | DEVIATION-INTENTIONAL | DEVIATION-INTENTIONAL | |
| Tests: unit and e2e per route | DEVIATION-ACCIDENTAL | PARTIAL | 64 unit test files in the app and 102 in the package (everything of this run **written, not run**); authority-host journeys (mock and live) and the axe scan exist; no component tests and no per-route Playwright project |
| Other rows | OK | OK | |

## 3c. Other standards

| Item | Was | Now | Evidence |
| --- | --- | --- | --- |
| `arabic-glossary.md` | DEVIATION-ACCIDENTAL | OK | see 1b |
| `ai-quality-bar.md`, `ai-voice-and-tone.md` | MISSING | OPEN (BACKEND, owner) | the Assistant's flag, evals, DPIA row and native read before switch-on |
| `oversight-languages.md` | OK | OK | |

## 4. Structure

| Item | Was | Now | Evidence |
| --- | --- | --- | --- |
| Routing error element | DEVIATION-ACCIDENTAL | OK | `RouteError` on every route |
| Error boundaries, reporter | MISSING | OK; OWNER for the DSN | Sentry wired (ACA-812); see ADR 0008 above |
| Analytics | DEVIATION-ACCIDENTAL | OK (decided: none) | DPIA row "Analytics: none" |
| Package scripts | DEVIATION-ACCIDENTAL | OK | the lint runs the console's check scripts through `--root`; `build` runs the dist check and the budget |
| Fixture sentinel, production build holds no fixture | DEVIATION-ACCIDENTAL | OK, not run | `check-no-fixtures --dist`, `scripts/dist-rules.mjs` |
| `figentra.yaml` | DEVIATION-INTENTIONAL | BUILD LANE | wrong at the first real deploy |
| Wrangler, headers | OK | OK | |
| CI coverage | MISSING | BUILD LANE | the list is in `HANDOFF-NOTE.md` section 5 |
| Env variable naming and a guard against shipping the fixture | DEVIATION-ACCIDENTAL | OK | `lib/config.ts`: a wrong setting stops the app naming the variable; production forces the HTTP adapter whatever the data variables say |
| Contract package conventions | OK | OK | now also exports `./approvals` and `./privacy` |
| Docs conventions (flat spec file) | DEVIATION-ACCIDENTAL | OPEN (S) | `apps/academorix/docs/src/internal/specs/oversight-api.md` is still a flat file |
| REMAINING-TASKS rows | MISSING | OK | rows 21.1 to 21.12, statuses brought to date in this run |

## 5. `services/oversight` checklist (19 rows)

All BACKEND. Rows 1 to 4, 6 to 9, 12 to 18: MISSING and still missing (no service exists). Row 5 (error codes): proposals
written and tested (174), registration is the build lane's. Row 10 (endpoints declared once): the route table is complete; the
diff script is not written. Row 11 (CORS): closed in effect by the same-origin proxy. Row 19 (reuse of pure code): **OK**, the
privacy and approvals modules are exported. The hard part (an authority has no tenant: a second RLS dimension, authority
keyed idempotency and audit) is written out in `BACKEND-BRIEF.md` sections 5 and 6.

## 6. Security and privacy

| Item | Was | Now | Evidence |
| --- | --- | --- | --- |
| Root PII table row for Oversight | MISSING | OK | one row in root `AGENTS.md` |
| App and package PII tables | OK | OK | rewrite for real data at the flip |
| Officials never see a child's name | OK | OK | contract tests |
| Named record never cached | DEVIATION-ACCIDENTAL | OK | `WITHHELD_CALLS` |
| Safeguarding as counts and times | OK | OK | the DPO's answer on banding is open |
| DPIA | MISSING | DRAFT written; owner and DPO sign | `apps/academorix/docs/src/internal/policies/dpia-oversight.md` (row 21.12) |
| Data residency | DEVIATION-ACCIDENTAL | PARTIAL | `dataRegion` typed; the public CARTO tiles are still a placeholder (not allowed for real use); `figentra.yaml` residency is the build lane's |
| Logs, analytics, notifications, fonts, medical data | OK / N-A | same | |

## 7. The audit's fix list

Blockers for hand-off: 1 ADRs and the exception line: **done**. 2 the authority principal: **decided** (ADR 0057), `AuthData`
merge belongs to the sign-in branch. 3 REMAINING rows: **done**. 4 the pure privacy module: **done**. 5 PII rows and DPIA:
**done as draft**; sign-off is the owner's. 6 the wire shape: **decided** (ADR 0063), the Worker is **built**, registering
the codes is the build lane's. 7 `gcTime: 0`: **done**.
Before the first screen uses `http`: 8 the sweep: **done, not seen**. 9 route error element, reporter seam, a11y script,
budget, English chunk, fixture tree-shaken, build guard: **done**; Sentry wiring and CI projects are the build lane's.
10 charts, density, motion: **done, not seen**; `ui.md` addenda (print, section 2 row, chips): OPEN (S). 11 glossary, money,
sport keys, `dataRegion`: **done**.

## What is left, in plain lists

**Open in this branch's scope (each small, size S):** a paragraph in `ui.md` for the print page's white palette and its raw
table (two audit rows); `z-index` in `kpi.tsx` and the eight rules of `styles.css`; the shared avatar instead of the local
copy of `person-avatar.tsx`; the Oversight row of the `ui.md` section 2 stack table; the flat spec file against the numbered
spec folders; a record of why the authority's roles are a fixed set (ADR 0032); the script that diffs the endpoint registry
against `OVERSIGHT_ROUTES` (it needs the service to exist first).

**The build lane's:** `figentra.yaml` (manifest, compliance, residency), the CI wiring, the deploy script target, the runbook
and host-map lines, Sentry, registering the error codes, the object store host binding, the portal's server half, the sign-in
host's invitation page, the passkey step-up.

**`services/oversight`'s:** every row of section 5 except 5, 10, 11 and 19.

**Visual or behavioural rows that need the final pass** (marked `OK, not seen`): the write sweep, charts, uploads, exports,
density, motion, write failures.
