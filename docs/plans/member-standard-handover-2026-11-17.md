# Hand-over: member-standard (kept in git because `.claude/worktrees/handover/member-standard.md` is reset by something outside this lane)

The file under `.claude/worktrees/handover/` was overwritten with its 04:32 content twice on 17 Nov (about 06:32 and 07:21 UTC; my edits vanished, the folder's
modified time changed at the same moments). Nobody in this lane knows what does it, so this file, committed on `feat/member-standard-2026-11-17`, is the hand-over
that counts. Brief: `.claude/worktrees/MEMBER-STANDARD.md` (original) and `docs/plans/member-standard-2026-11.md` (version 2, this branch).

## 3. Done and proven (branch `feat/member-standard-2026-11-17`, cut from `launch/merged-2026-11-16` at `0eb0f4854`; nothing pushed)
- **Step 1.** `docs/plans/member-standard-inventory-2026-11.md`, written by `tools/scripts/unit-inventory.mjs` (`pnpm units:inventory`): 45 services, 1970
  endpoints (equals the compiler-based `api:inventory`), 121 topics, 260 subscriptions, 87 cron jobs, 41 databases, 817 test files none in `__tests__`, 783
  cross-service import statements a move must rewrite. Version 2 of the standard: `docs/plans/member-standard-2026-11.md`.
- **Step 2.** `pnpm units:check` (`tools/scripts/unit-check.mjs`, test `pnpm units:check:test`, 5 pass), report-only. Baseline on `0eb0f4854`: services 225/495
  (45%), apps 43/106 (41%), worker 3/7 (43%). It lists `apps/console` as owned by console-revamp and counts `runway.yaml` / `figentra.yaml` without ever editing them.
- **Step 3.** 54 `CHANGELOG.md`; apps' `tsconfig.json` extend one role preset of `tools/typescript-config/` (`tsc --showConfig` byte-identical before and after, re-run
  by me for the 7 apps); `turbo.jsonc` with `tier:*` tags; `AGENTS.md` with `## PII` for docs, mobile, pitch, sites, studio and the worker (rows verbatim from the root
  table); root `AGENTS.md` "Declared differences". After: services 270/495 (55%), apps 77/106 (73%), worker 6/7 (86%).
- **Audit of the tools that read the service layout** (inventory section "Tools that read the service layout"): 61 items, 25 safe, 21 partly break, 15 break. Several
  guards would pass silently after a move (guard-queries finds files by `api*.ts`, field-classes by root `entities.ts`, rls-audit and restore-check by root `db.ts`,
  event-catalogue needs a sibling `domain.ts`, the CI test selection pairs `x.test.ts` with `x.ts`). I verified those claims in the source; the other verdicts are the
  agents' reading.

- **Tools (17 Nov, after the owner's "keep implementing" instruction), commits `a435e482d`, `f9967bf0b`, `c344d5cac`:** the unowned silent guards are content-driven with
  a pinned floor (`guard-queries`: covers `*.action.ts`/`*.query.ts`, floor 63 files, `--report-uncovered` shows it covers only 63 of 483 endpoint-declaring files and 23
  unmarked `orm.em` uses sit in the rest; `rls-audit`, `restore-check`, `structure-inventory`: databases by `new SQLDatabase("name"`, floor 41); the move script
  (`pnpm units:move <domain>/<service>`, whole-file engine, import / re-export / `import()` / `vi.mock` rewriting, headers, stubs, proof that no wire name changed; 18 tests);
  the map proposer (`pnpm units:propose-map`; drafts for all 45 services validate). `platform-foundations` fixed its own tools (commits `b1ac47658`, `c27a80540`, `c77740066`,
  `3ecbbddef`; `anyOf` sorting is left to the build lane).

## 4. In progress
Steps 1 to 3 are committed. The check request filed 17 Nov 05:45 (`lane check-request member-standard`, commit `d43e83a33`) was never answered: the owner has since said
the check lane starts at the very end, so the next request is filed when the whole plan is implemented. Lint and format only until then.
Working now (17 Nov, owner: "keep implementing, 4 to 6 agents at a time, no waiting"): content-driven fixes of the unowned silent guards, the move script, reviewed module
maps for the service waves, the unit standard for the packages, and the apps that no other lane is working in.

## 5. Queue, in order
1. DONE: the unowned silent guards, the move script, the map proposer. 2. Module maps, proposed by one agent and read by a second, for every service, leaf first (batch 1 of
6 running; next batches by import graph, skipping `academy/structure`, `platform/wallet`, `platform/forms`). 3. Teach the move script to embed a reviewed map into the service
README at landing time and to leave `string path` readers (38 files, 31 tests) to a report, then dry-run every reviewed map. 4. Service waves the moment the generator decision of
`encore-gen` lands (step 5). 5. Apps and packages once their lanes release them (step 6). 6. Switch the check on in `pnpm verify` (step 7), then ONE `lane check-request member-standard`.

## 7. What was running when you stopped
Nothing outside this session's own workflows.

## 9. Other lanes, and decisions DEFAULTED to my recommendation (owner's instruction of 17 Nov: never sit blocked; the owner may override any)
**Defaulted:** (1) silent guards fixed first, the unowned ones by this lane, the owned ones not touched but sent the exact fix, and until then every move is proved with this
lane's own content-driven counts; (2) Encore resource files (`db.ts`, `cache.ts`, `orm.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`) stay at the service root,
not `src/config`; (3) no service moves before the generator decision lands; (4) `academy/structure`, `platform/wallet` and `platform/forms` are `encore-gen`'s kit services:
do not move or pick them. Everything else is free, including `platform/onboarding`, `academy/calendar-sync` and `platform/verification`.
**Other lanes:**
- `encore-gen` (session `encore-gen-13`): pilot committed on `feat/encore-gen-pilot-2026-11-16` (HEAD `5619edd60`); kit services `academy/structure` (done), `platform/wallet`,
  `platform/forms`. The kit is plain functions; generated files (GENERATED header, from `service.declaration.ts`, `node tools/scripts/gen-service.mjs <service>`) sit at the
  service root; Encore refuses a non-literal `SQLDatabase` name (tested on 1.58.8). Message it before any other service moves.
- `repo-tidy` (`chore/repo-tidy-2026-11-17`): removes a service's dead files before that service's wave and hands me the list; will not touch console, migrations,
  docs/policies or my root files. Its inputs (`docs/plans/repo-tidy-2026-11-17.md` sections 3 and 7): `academy/structure/wire.api.ts` unused (encore-gen's service), five
  unused `services/package.json` dependencies, stale references in `services/lib/env-config.ts:24`, `env-config.test.ts:32`, `services/lib/seed/portraits.ts:6`, wrong
  fixture paths in the READMEs of people, safety, attendance, scheduling, two diverged copies of the README. Its branch removes `ci/scripts/pre-push.mjs`, which the root
  `AGENTS.md` "Verify" text names (whoever lands it updates that sentence).
- `venue-build` (`feat/venue-build-2026-11-17`, wave A tip `85ce2407b`): the `academy/facilities` venue files are free to move into a `venues` module; it will not edit them until I
  tell it the move landed. **Tell it when `academy/facilities` moved.**
- `console-revamp`: owns `apps/console`; it should take section 4 of the standard and the `vite-app` preset. `kiosk-station.test.mjs` and `settings-module-gate.test.mjs`
  read front-desk and community files by path: those paths stay (or a thin re-export stays) until it moves them.
- `deploy-units`: never edited; `apps/mobile` and `apps/sites` have no `figentra.yaml` yet, shown as `pending`.
- `platform-foundations` and the build lane: owed the exact fixes for the silent guards they own (event-catalogue webhook lookup, field-classes and measure and addon-facts
  discovery, `ci/scripts/encore-affected.mjs` test pairing and its always-run lists, `.github/workflows/infra-platform.yml` path filter, `services/scripts/test-weights.json` keys).
**Owed to the owner or another lane (found in step 3):** the root PII row "Support chat transcripts" says Chatwoot but `apps/mobile` wires Intercom (owner decided "Intercom out"
on 15 Nov); no root PII row for apps/web's pay page, certificate pages and form email; `pnpm catalog:check` already fails on the base (`services/package.json`
`encore.dev = ^1.58.8`); `apps/pitch` `typecheck` is only `node --check`.
