# Unit standard: inventory of the backend services (17 Nov 2026)

Step 1 of `.claude/worktrees/MEMBER-STANDARD.md` (lane `member-standard`, branch `feat/member-standard-2026-11-17`, cut from `launch/merged-2026-11-16`). Nothing in this file is hand-counted: every table comes from `node packages/academorix/cli/src/core/scripts/structure/unit-inventory.script.mjs --doc`, which reads the source text and needs no running Encore and no secrets. Regenerate the tables with the same command; the prose between them is written by hand.

Cross-check: the script finds 1,970 `api()` declarations and the compiler-based `pnpm api:inventory` finds 1,970 as well.

File counts include the 45 service `CHANGELOG.md` files that step 3 added: before them the 45 services held 2,710 files (2,150 at the service roots), after them 2,755 (2,195). Every other column is unaffected.

## What the reading changed in the standard (version 2 of MEMBER-STANDARD.md)

1. **45 services, not about 44**, in 7 domains. Four have no database and no migrations (`coaching/studio-sync`, `comms/site-sync`, `platform/live`, `platform/presence`); they are the realtime relays and carry one raw or stream endpoint each.
2. **The deploy file is one per Encore app, not per service.** The deploy-units lane puts one `runway.yaml` at `services/` and one beside each app and worker. A service has no deploy file of its own and that is not a fault. The unit check counts `runway.yaml` (or `figentra.yaml` until that lands) and never edits it.
3. **All 817 test files sit beside the code as `<name>.test.ts`** (777 in the 45 services, 40 in `services/platform/service-kit`). None is in a `__tests__/` folder and none carries a tier infix. Moving them is the largest mechanical change of the whole standard, and every one of them imports its subject by a relative path the script must rewrite.
4. **Source headers: 1 file of about 1,450 has a contract header** (and it reads `Figentra file contract:`). The header added by the move script uses our own prefix, `Academorix file contract:`, as a declared difference from Stackra's frozen `Stackra file contract:` (ADR 0007).
5. **Every service already has `README.md` and `AGENTS.md` with a `## PII` section** (45 of 45); none has `CHANGELOG.md`. Step 3 adds the 54 missing `CHANGELOG.md` files.
6. **Services import each other's files directly** (see "Cross-service imports" below): the move cannot be per service in isolation. Events (Pub/Sub topics) are the main surface because Encore needs the `Topic` object to subscribe. After the move each service exposes exactly these through `src/contracts/` (topics, settings definitions, wire types), and the script rewrites every importer, including the tests of other services.
7. **`@stackra/typescript-config` cannot be extended as it is.** It sets another custom condition (`@stackra/source`), legacy decorators, `erasableSyntaxOnly`, `noUnusedLocals`, `exactOptionalPropertyTypes` and `verbatimModuleSyntax`; our members resolve workspace source through `academorix-source` and compile without those flags. Role presets with Stackra's role names and today's options live in `packages/academorix/typescript-config/`, and each unit's resolved config was proved identical with `tsc --showConfig`.
8. **`services/tsconfig.json` is the Encore app's** and carries the `paths` Encore itself reads. Whether Encore follows an `extends` there, and whether it accepts a nested `tsconfig.json`, `package.json` or `src/database/migrations`, are the pilot's questions (`db.ts` declares `migrations: "./migrations"` today). Until the pilot answers, the unit check shows those rules as `pending`, not as faults.
9. **Scripts outside the task vocabulary stay** (`build:cf`, `preview:cf`, `deploy`, `postinstall`, platform checks): workflows and the deploy-units lane call them. They are declared as unit-specific extras.
10. **The worker is Python** (`workers/academorix/vision-worker`: `pyproject.toml`, no `package.json`), so it has no `tsconfig.json` or `turbo.jsonc`; this is a declared difference.
11. **The console is another lane's** (`console-revamp`); the unit check lists it as owned and does not score it.

12. **What the moves taught (17 Nov, after twelve services moved):** Encore names a typed-client type by the directory that declares it, so a file declaring a type used in an endpoint signature (including an unexported request interface), `entities.ts` and everything the generator writes stay in the service's root directory; the services lint rule exempts test helpers by file name, so they keep their names; a file another lane reads as text by path stays; a wave must write its output to a file, never a pipe. The rules are in `cbc6fc6270:docs/plans/member-standard-tools.md` and the root `AGENTS.md`.
13. **Counts below were regenerated on 17 Nov after the twelve moves** (endpoints still 1970, topics 121, subscriptions 260, cron jobs 87, databases 41: the repo-wide proof that no wire name changed); the file counts per service reflect the moved layout.

## Tools that read the service layout (read-only audit, 17 Nov)

Four read-only worker agents audited 61 tools, scripts, workflows and cross-folder readers for one question: after files move under `src/modules`, does it still find everything and answer the same? Result: **25 are safe, 21 partly break, 15 break.** I re-read the source for three of the most serious claims (`guard-queries`, `rls-audit` and `restore-check`, `event-catalogue`) and all three are true; every other verdict below is the agents' reading and is not yet confirmed by a run. The full per-item findings (assumption with file:line, failure mode, smallest fix) are in the workflow journal of the lane session, not in git.

**The finding that matters most: several guards pass silently after a move.** They do not fail; they check less and exit 0.

- `guard-queries` (the tenant-isolation query guard, run by the services `lint`) selects endpoint files by the name pattern `api*.ts`: 63 files today. Once endpoints live in `*.action.ts` / `*.query.ts` it finds none, prints `no direct queries in endpoint files` and exits 0.
- `field-classes` (privacy classification) lists services by a root `entities.ts` (40 services); after `entities.ts` moves into `models/` it finds no service and its AI allow-list rule can never fire.
- `rls-audit` and `restore-check` find databases only through a file named `db.ts` at the service root (41 services). If `db.ts` leaves the root they check fewer or zero databases and exit 0 (the restore drill would pass with `0 databases`).
- `event-catalogue` looks for a `domain.ts` beside the webhooks subscription file; after the move the webhook event types of athlete-registered, attendance-submitted and invoice-changed would silently become empty, and the fixer would write that loss into the committed catalogue.
- `packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs` and `pre-push.mjs` pair `x.test.ts` with `x.ts` and keep path lists of the guard tests that always run; after a move they select fewer tests with no error.

**Consequences for the plan (my recommendations; the owner or the owning lane decides):**

1. **Make these tools layout-agnostic before the first service moves, as their own change**, each finding by content (`api(` declarations, `new SQLDatabase(`, `defineEntity`) and each failing when it finds fewer than a pinned baseline. Otherwise every move turns a guard off while CI stays green. Owners: the catalogue and measure tools are platform-foundations' (headers F1 to F30); the rest have no stated owner; `ba83a0d643:ci/scripts/*` and the workflows are the build lane's.
2. **Keep Encore resource declarations (`db.ts` and the other literal `new SQLDatabase` / `Topic` / cache files) as literal files at the service root.** Encore refuses a non-literal resource name (encore-gen tested it on 1.58.8), `rls-audit`, `restore-check` and `structure-inventory` already look there, and encore-gen's generator writes them there. This reverses the `src/config` row of section 3 of the standard; it is an open decision for the owner, listed in the hand-over.
3. **The move script must also rewrite what is not an import:** `vi.mock` and dynamic `import()` specifiers (7 and 16 today), string paths built from `import.meta.url` or `__dirname` (38 files, 31 of them tests), the keys of `services/scripts/test-weights.json` (so shards stay balanced), `services/package.json` script filters (`evals`), and the generated help-corpus paths of `insights/assistant`.
4. **Order of the gate after a move:** regenerate `apps/academorix/journeys/src/__tests__/api/inventory.json` first, then the action catalogue, then the event catalogue, and compare each with `source` stripped; `api:inventory` can also reorder union members when files are met in another order (a spurious `api:compat` warning on an unchanged wire).
5. **Files outside `services/` that read a service file by path** keep working only if the path stays or a thin re-export stays at the old name: the console's `kiosk-station.test.mjs` (front-desk `wire.ts`, `station.ts`, `reception.ts`) and `settings-module-gate.test.mjs` (community `settings-definitions.ts`) are `console-revamp`'s and I do not edit them; `apps/academorix/help` `content.test.mjs` (support `help-articles.ts`), `apps/web` `join-route.test.mjs` (notifications `core.ts`, people `invites.ts`), `infra/platform` `stacks.test.ts` and the `infra-platform.yml` path filter (platform/files `scan.ts`) must be updated in the same commit as that service. Services that carry such a reader name it in their module map.

| Tool or script | Owner (as stated) | Verdict | After the move | Smallest fix |
|---|---|---|---|---|
| `.github/workflows/infra-platform.yml` | unknown | yes | Silent for the workflow: a change to the scan bucket map or to a new Encore bucket in the moved files no longer triggers infra-platform on PRs or on push to main, so SCA… | Filter on content-agnostic paths: `services/platform/files/**` for push and PR, and `services/**/*.ts` is too wide, so use `services/platform/files/*… |
| `apps/academorix/console/scripts/__tests__/kiosk-station.test.mjs (apps/academorix/console is another lane: report only)` | console revamp lane | yes | Loud: readFileSync throws ENOENT as soon as front-desk's wire.ts, station.ts or reception.ts are moved (wire.ts to contracts/types/, station.ts to src/modules/.../servic… | For the console lane's information only: point the three paths at the new files (or read through a small map), or have the move lane leave thin re-ex… |
| `apps/academorix/console/scripts/__tests__/settings-module-gate.test.mjs (apps/academorix/console is another lane: report only)` | console revamp lane | yes | Loud: ENOENT when the file moves to src/modules/community/community.settings.ts. | Information for the console lane: read the new <module>.settings.ts file(s) (or all community modules' settings files) instead; |
| `apps/academorix/help/scripts/__tests__/content.test.mjs` | unknown | yes | First read: loud ENOENT when platform/support/help-articles.ts moves. | Keep help-articles.ts as one data file (it is a data table, not an endpoint), or have the test glob services/platform/support/**/help-articles*.ts an… |
| `apps/academorix/landing/scripts/__tests__/join-route.test.mjs` | unknown | yes | Loud: ENOENT once core.ts (notifications) or invites.ts (people) moves; | Point the two reads at the new files in the same commit as the notifications and people moves, or read the pair through a one-line module map; |
| `infra/platform/src/__tests__/stacks.test.ts and .github/workflows/infra-platform.yml` | build lane / infra | yes | stacks.test.ts: loud ENOENT when scan.ts moves (it is also an Encore subscription file, so a move to modules/<m>/listeners is likely). | Read the file from the new path (or export SCAN_BUCKET_BY_ENV_NAME from contracts/ and import it); |
| `services/** files that import or read outside services/ by relative depth (cross-folder, inside services)` | unknown | yes | A move script that rewrites import specifiers will fix the static imports (they are module paths), but string paths built from import.meta.url or __dirname are not impor… | Derive the repo root once (e.g. a helper in lib/testing.ts that walks up to pnpm-workspace.yaml) and replace the counted ../ in these tests; |
| `services/package.json (scripts block)` | unknown | yes | `pnpm evals` filters by the substring insights/assistant/evals; | Change the filter to a name that survives the move (e.g. |
| `services/scripts/ai-live.ts` | the owner, by hand only | yes | Loud but late: nobody runs it in CI, so the break shows only when the owner runs `pnpm ai:live` (ERR_MODULE_NOT_FOUND on the import, or ENOENT on safeguarding.json). | Rewrite lines 22-24 and 54 together with the assistant move (the JSON follows the evals folder as a block); |
| `services/scripts/help-corpus-gen.ts` | unknown | yes | Loud. The script's own two imports are plain relative imports a script could rewrite, but line 39 (the template string) and line 20 (the target) are not imports, so a mo… | Put the output path and the import specifier in one constant derived with path.relative(dirname(target), <build module path>) (or move the generated … |
| `services/scripts/public-help-corpus-gen.ts` | unknown | yes | Loud for the two imports (module not found, or tsc error) and ENOENT on write if generated/ moves. | Rewrite lines 19, 20 and 27 with the assistant move; |
| `packages/academorix/cli/src/core/scripts/gen/field-classes.script.mjs (+ checks/field-classes.mjs adapter)` | platform-foundations lane | yes | After entities.ts moves into models/, listServices returns no service (40 of them have a root entities.ts today). | Discover the service by encore.service.ts (as addon-facts serviceDirs does), then read every models/*.model.ts and legacy entities.ts under the servi… |
| `packages/academorix/cli/src/core/scripts/check/guard-queries.script.mjs (pnpm queries:check; run in services lint, services/package.json:21)` | unknown | yes | Silent total loss of coverage. 66 files named api*.ts are checked today. | Make isEndpointFile accept the new endpoint kinds: |
| `packages/academorix/cli/src/core/scripts/deploy/restore-check.script.mjs` | unknown | yes | Silent false pass. If db.ts is removed by the service kit (rule: | Walk every non-test .ts file (skip node_modules, encore.gen, dot dirs) and match `new SQLDatabase(\s*"name"` with \s*; |
| `packages/academorix/cli/src/core/scripts/check/rls-audit/run.script.mjs (+ rls-verify.sql, global-tables.json)` | unknown | yes | Silent. 41 services have a root db.ts and no SQLDatabase( is declared elsewhere in services. | Find databases by content: walk services/ recursively (skip node_modules and encore.gen), read every non-test .ts and match SQLDatabase("name"; |
| `.github/workflows/backend.yml` | unknown | partly | The workflow file itself is layout-agnostic. | No workflow edit; fix encore-affected.mjs. |
| `packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs` | unknown | partly | Mostly silent undercount in the SELECTED list, never a crash. | Make the five lists content-driven instead of path-driven: |
| `packages/academorix/cli/__tests__/ci/encore-affected.test.mjs and ba83a0d643:ci/scripts/pre-push.test.mjs` | unknown | partly | Loud for the real-repo test: `pnpm ci:scripts:test` (node --test ba83a0d643:ci/scripts/*.test.mjs) fails with 'a listed test no longer exists' as soon as the first ALWAYS/READS tes… | Update the names and AUTH_HANDLER in the same commit as the first move; |
| `ba83a0d643:ci/scripts/pre-push.mjs` | unknown | partly | When run: silent shrink of the local test set. | Fix in encore-affected.mjs testsForFactory (accept __tests__/<base>.test.ts and .int variants). |
| `services/package.json scripts` | unknown | partly | test and typecheck: unchanged. settings:gen, help-corpus:gen, public-help-corpus:gen, ai:live, seed:documents: | Re-export settings from contracts/ as planned and update definitions.ts in the same commit as the first service that moves. |
| `services/scripts/gen-client.mjs` | unknown | partly | The endpoint set, method names and paths do not change (rule 1 of the move), so the client answers the same. | Keep JSDoc on every moved export; treat a gen:client:check diff after a service move as expected noise, regenerate and confirm with the API compatibi… |
| `services/scripts/settings-gen.ts` | unknown | partly | Loud, not silent: if definitions.ts is not rewritten, node dies with ERR_MODULE_NOT_FOUND on the first moved settings-definitions.ts / settings.ts, and `settings:gen:che… | Have platform/settings/definitions.ts import each module's <module>.settings.ts leaf file directly (or a contracts/settings.ts that imports only data… |
| `services/scripts/test-shards.ts (with services/scripts/test-weights.json, consumed by services/vitest.config.ts:3,8-26 and packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs:685,712)` | unknown | partly | Silent for balance, not for correctness. Every shard computes the same packing from the same checkout, so no test is skipped or run twice. | Have the move script rewrite the keys of test-weights.json with the same old-to-new path map it uses for git mv (one line per moved test), in the sam… |
| `services/scripts/test-shards.ts + test-weights.json + test-weights.mjs` | unknown | partly | Silent: after a service moves, its tests lose their weights (median used), packShards and shardPlan (encore-affected.mjs:663-677) mis-estimate shard counts and minutes; | Have the move script rename keys in test-weights.json in the same commit as the files, or re-run test-weights.mjs on a CI run after each wave. |
| `services/vitest.config.ts` | unknown | partly | Test discovery unchanged (same files, same count). | Rewrite the keys of services/scripts/test-weights.json with the same old-path to new-path map the move script produces (see the test-shards item). |
| `apps/academorix/journeys/src/__tests__/api/inventory.json (read by apps/academorix/journeys/src/__tests__/api/sweep.test.ts, support/inventory.ts; generated by packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs)` | unknown | partly | The sweep still tests the same endpoints (service name, path, methods unchanged), so its answer is the same. | Re-run `pnpm api:inventory` after each service move or once at the end and commit; |
| `packages/academorix/cli/src/core/scripts/api/action-catalogue.script.mjs` | platform foundations | partly | If the catalogue is rebuilt before the inventory is regenerated, row.source points at files that no longer exist and every one of the 1,842 actions silently becomes perm… | Order the gate as inventory first, then catalogue. |
| `packages/academorix/cli/src/core/scripts/gen/addon-facts.script.mjs (pnpm addons:facts)` | platform-foundations lane | partly | Silent drift in `tables`: tableName from entities.ts is no longer read once entities become models/<e>.model.ts, so any table that is in an entity but has no CREATE TABL… | Read tableName from every non-test .ts (the regex is already content-based) instead of requiring /entities.ts; |
| `packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs` | unknown | partly | Every endpoint is still found (the walk is recursive and keyed on api( calls), and the service.endpoint key, method and path do not change. | Regenerate the inventory after each service move and diff it with `source` stripped. |
| `packages/academorix/cli/src/core/check/functions/api-catalogue.function.mjs` | platform foundations | partly | Inherits action-catalogue.mjs. After a service moves it reports 'The committed action catalogue does not match the code' (error, fixable) because every `source` changed; | Regenerate inventory then catalogue on each move; |
| `packages/academorix/cli/src/core/check/functions/events-catalogue.function.mjs` | platform foundations | partly | Inherits event-catalogue.mjs. After a move it reports 'does not match the code' because every `source` changed; | Fix event-catalogue.mjs:317 (follow the import of the mapper instead of a sibling domain.ts), and compare the regenerated catalogue with `source` rem… |
| `packages/academorix/cli/src/core/scripts/event-catalogue/event-catalogue.script.mjs` | platform foundations | partly | Discovery of topics, subscriptions and cron jobs is unchanged (apps/academorix/help/src/internal/api/events.json today: | Replace the sibling lookup at :317 with the import the subscription file already has: |
| `packages/academorix/cli/src/core/scripts/event-catalogue/event-versions.script.mjs` | unknown | partly | Loud failure if the lane puts topics one per file (events/<name>.event.ts) and moves the payload interfaces to contracts/types or schemas (the table sends 'wire.ts and e… | Make parseTopics follow the file's relative imports to find the payload interface (or accept a service-wide interface index), and build `byName` in c… |
| `packages/academorix/cli/src/core/api/functions/handler-facts.function.mjs` | platform foundations | partly | Silent undercount, no error. If the move keeps functions as functions and imports directly from the new file, the facts are the same and only the depth budget matters. | Follow `export { x } from` and `export * from` in load() (record re-exports and resolve them when looking up imported functions and constants). |
| `packages/academorix/cli/src/core/scripts/gen/measure.script.mjs (+ checks/measures.mjs adapter)` | platform-foundations lane | partly | Discovery is safe: totals, casts and ceremony per service stay the same, except that line and file counts and comment-counted call names shift with headers and splits, s… | Regenerate apps/academorix/journeys/src/__tests__/api/inventory.json (pnpm api:inventory) before measures, and make the generated measures show a non-zero `unmeasured` as a failu… |
| `packages/academorix/cli/src/core/scripts/structure/structure-inventory.script.mjs` | unknown | partly | Silent: the `db.ts` column turns from yes to no for every service that moves its database declaration (documentation table only, no gate reads it); | Replace the db.ts test by a content test: |
## Totals and per service

| Service | Files | Source | At root | Tests | Tests outside `__tests__` | Migrations | Endpoints | Topics | Subs | Crons | DBs | Secrets | Docs |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| academy/attendance | 54 | 24 | 16 | 22 | 0 | 5 | 24 | 8 | 2 | 0 | 1 | 0 | 3/3 |
| academy/calendar-sync | 33 | 21 | 30 | 6 | 6 | 3 | 17 | 1 | 4 | 1 | 1 | 4 | 3/3 |
| academy/competition | 34 | 20 | 30 | 7 | 7 | 4 | 35 | 2 | 6 | 0 | 1 | 0 | 3/3 |
| academy/facilities | 37 | 22 | 34 | 9 | 9 | 3 | 37 | 3 | 1 | 0 | 1 | 0 | 3/3 |
| academy/front-desk | 55 | 28 | 20 | 19 | 0 | 5 | 33 | 0 | 7 | 1 | 1 | 0 | 3/3 |
| academy/people | 124 | 65 | 89 | 37 | 37 | 19 | 129 | 12 | 14 | 2 | 1 | 2 | 3/3 |
| academy/scheduling | 75 | 33 | 60 | 24 | 24 | 15 | 77 | 6 | 12 | 3 | 1 | 1 | 3/3 |
| academy/structure | 30 | 17 | 15 | 7 | 0 | 3 | 10 | 1 | 1 | 0 | 1 | 0 | 3/3 |
| care/documents | 39 | 23 | 16 | 8 | 0 | 5 | 20 | 0 | 2 | 1 | 1 | 0 | 3/3 |
| care/medical | 38 | 19 | 32 | 10 | 10 | 6 | 19 | 2 | 1 | 1 | 1 | 0 | 3/3 |
| care/safety | 78 | 33 | 70 | 34 | 34 | 8 | 76 | 3 | 14 | 4 | 1 | 1 | 3/3 |
| coaching/development | 88 | 44 | 66 | 21 | 21 | 20 | 96 | 9 | 12 | 2 | 1 | 1 | 3/3 |
| coaching/studio | 53 | 31 | 47 | 13 | 13 | 6 | 46 | 1 | 2 | 1 | 1 | 0 | 3/3 |
| coaching/studio-sync | 11 | 6 | 11 | 2 | 2 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 3/3 |
| coaching/video-analysis | 77 | 48 | 69 | 18 | 18 | 8 | 55 | 0 | 6 | 5 | 1 | 1 | 3/3 |
| coaching/wearables | 47 | 38 | 23 | 5 | 0 | 1 | 19 | 5 | 5 | 0 | 1 | 4 | 3/3 |
| comms/community | 81 | 45 | 55 | 18 | 18 | 15 | 42 | 1 | 9 | 2 | 1 | 1 | 3/3 |
| comms/marketing | 71 | 37 | 58 | 18 | 18 | 13 | 68 | 3 | 14 | 3 | 1 | 10 | 3/3 |
| comms/messaging | 47 | 26 | 40 | 11 | 11 | 7 | 29 | 2 | 6 | 1 | 1 | 0 | 3/3 |
| comms/site-sync | 10 | 6 | 10 | 1 | 1 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 3/3 |
| insights/assistant | 190 | 104 | 91 | 54 | 54 | 13 | 71 | 0 | 5 | 9 | 1 | 0 | 3/3 |
| insights/reports | 42 | 24 | 37 | 10 | 10 | 5 | 42 | 3 | 16 | 2 | 1 | 0 | 3/3 |
| money/commerce | 243 | 120 | 142 | 71 | 71 | 46 | 197 | 13 | 16 | 11 | 1 | 8 | 3/3 |
| money/finance | 48 | 29 | 42 | 10 | 10 | 6 | 43 | 1 | 5 | 2 | 1 | 0 | 3/3 |
| platform/activity | 27 | 16 | 24 | 5 | 5 | 3 | 19 | 0 | 1 | 0 | 1 | 1 | 3/3 |
| platform/ai | 78 | 38 | 69 | 28 | 28 | 9 | 28 | 1 | 3 | 2 | 1 | 2 | 3/3 |
| platform/audit | 26 | 15 | 24 | 6 | 6 | 2 | 10 | 1 | 2 | 1 | 1 | 0 | 3/3 |
| platform/config | 40 | 19 | 38 | 16 | 16 | 2 | 16 | 1 | 1 | 0 | 1 | 2 | 3/3 |
| platform/files | 62 | 30 | 54 | 19 | 19 | 8 | 35 | 3 | 3 | 2 | 1 | 2 | 3/3 |
| platform/forms | 30 | 20 | 13 | 5 | 0 | 2 | 9 | 0 | 1 | 0 | 1 | 0 | 3/3 |
| platform/iam | 52 | 25 | 46 | 18 | 18 | 6 | 33 | 2 | 7 | 1 | 1 | 0 | 3/3 |
| platform/identity | 174 | 83 | 142 | 56 | 56 | 32 | 102 | 4 | 4 | 6 | 1 | 16 | 3/3 |
| platform/live | 12 | 7 | 12 | 2 | 2 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 3/3 |
| platform/notifications | 144 | 76 | 108 | 46 | 46 | 19 | 72 | 5 | 42 | 5 | 1 | 16 | 3/3 |
| platform/ocr | 32 | 23 | 14 | 5 | 0 | 1 | 8 | 2 | 2 | 1 | 1 | 2 | 3/3 |
| platform/onboarding | 36 | 26 | 18 | 5 | 0 | 2 | 13 | 1 | 2 | 0 | 1 | 0 | 3/3 |
| platform/person-registry | 29 | 20 | 17 | 5 | 0 | 1 | 13 | 0 | 1 | 1 | 1 | 0 | 3/3 |
| platform/presence | 14 | 7 | 14 | 4 | 4 | 0 | 1 | 1 | 2 | 0 | 0 | 0 | 3/3 |
| platform/settings | 38 | 21 | 35 | 11 | 11 | 3 | 21 | 1 | 1 | 0 | 1 | 1 | 3/3 |
| platform/support | 76 | 43 | 68 | 22 | 22 | 8 | 83 | 0 | 3 | 2 | 1 | 3 | 3/3 |
| platform/tenancy | 228 | 111 | 183 | 69 | 69 | 45 | 223 | 18 | 15 | 11 | 1 | 6 | 3/3 |
| platform/verification | 45 | 28 | 23 | 9 | 1 | 5 | 19 | 1 | 1 | 1 | 1 | 4 | 3/3 |
| platform/wallet | 29 | 19 | 18 | 5 | 0 | 1 | 4 | 0 | 1 | 0 | 1 | 8 | 3/3 |
| platform/webhooks | 34 | 25 | 17 | 5 | 1 | 1 | 9 | 1 | 5 | 1 | 1 | 1 | 3/3 |
| platform/website | 61 | 40 | 56 | 13 | 13 | 5 | 64 | 0 | 0 | 2 | 1 | 2 | 3/3 |
| **Total (45)** | 2872 | 1555 | 2096 | 789 | 691 | 371 | 1970 | 121 | 260 | 87 | 41 | 99 | |

## Wave order from the facts

A service that no other service imports from or calls is a leaf. `Imports` are relative imports into another service's folder (a coupling that moves with the folder); `Calls` are `~encore/clients` names (the wire, which does not change).

| Service | Imports other services' files | Calls (Encore clients) |
|---|---|---|
| academy/attendance | platform/audit, platform/live, platform/settings, platform/tenancy | activity, people, scheduling, settings, support, tenancy |
| academy/calendar-sync | academy/scheduling, platform/audit, platform/tenancy | scheduling, settings, support |
| academy/competition | academy/people, coaching/development, platform/audit, platform/live, platform/tenancy | competition, config, development, support, tenancy |
| academy/facilities | platform/audit, platform/live, platform/tenancy | ai, commerce, config, scheduling, settings, support |
| academy/front-desk | academy/people, money/commerce, platform/audit, platform/live, platform/settings, platform/tenancy | commerce, iam, identity, notifications, people, safety, scheduling, settings, support, tenancy |
| academy/people | academy/scheduling, care/medical, coaching/development, money/commerce, platform/audit, platform/identity, platform/live, platform/notifications, platform/tenancy | activity, commerce, config, forms, iam, identity, medical, notifications, people, settings, structure, support, tenancy |
| academy/scheduling | academy/competition, academy/facilities, academy/people, care/medical, care/safety, money/commerce, platform/audit, platform/live, platform/settings, platform/tenancy | commerce, competition, notifications, people, safety, scheduling, settings, support, tenancy |
| academy/structure | platform/audit, platform/tenancy | support |
| care/documents | academy/people, platform/audit, platform/live, platform/tenancy | files, iam, notifications, people, safety, support |
| care/medical | platform/audit, platform/tenancy | files, iam, notifications, safety, scheduling, support |
| care/safety | academy/people, academy/scheduling, care/medical, platform/audit, platform/iam, platform/identity, platform/settings, platform/tenancy | files, iam, identity, notifications, safety, scheduling, settings, support, tenancy |
| coaching/development | academy/attendance, academy/competition, academy/people, coaching/wearables, money/commerce, platform/audit, platform/live, platform/tenancy | competition, config, development, files, iam, notifications, people, settings, support, tenancy |
| coaching/studio | care/medical, insights/assistant, platform/audit, platform/live, platform/tenancy | ai, config, development, files, iam, people, safety, scheduling, settings, support |
| coaching/studio-sync | - | config, studio |
| coaching/video-analysis | academy/competition, academy/people, care/safety, coaching/development, platform/audit, platform/settings, platform/tenancy | ai, competition, config, development, files, notifications, people, safety, settings, studio, support |
| coaching/wearables | academy/people, platform/audit, platform/tenancy | identity, people, scheduling, support, tenancy |
| comms/community | academy/people, care/safety, platform/audit, platform/config, platform/iam, platform/identity, platform/settings, platform/tenancy | community, config, files, iam, notifications, people, safety, settings, support, tenancy |
| comms/marketing | academy/people, academy/scheduling, money/commerce, platform/audit, platform/live, platform/notifications, platform/tenancy | commerce, config, files, iam, identity, marketing, notifications, people, scheduling, settings, tenancy |
| comms/messaging | platform/audit, platform/identity, platform/notifications, platform/settings, platform/tenancy | files, iam, identity, notifications, safety, settings, support |
| comms/site-sync | - | marketing |
| insights/assistant | academy/competition, care/safety, coaching/development, platform/audit, platform/identity, platform/tenancy | ai, attendance, commerce, competition, config, development, files, iam, identity, messaging, notifications, people, reports, safety, scheduling, settings, studio, support, tenancy, video_analysis |
| insights/reports | academy/attendance, academy/people, academy/scheduling, money/commerce, platform/audit, platform/notifications, platform/tenancy | activity, development, documents, files, iam, identity, messaging, notifications, people, reports, settings, support, tenancy |
| money/commerce | academy/attendance, academy/facilities, academy/people, academy/scheduling, platform/audit, platform/identity, platform/live, platform/notifications, platform/settings, platform/tenancy | activity, commerce, config, facilities, files, iam, identity, medical, notifications, people, reports, scheduling, settings, support, tenancy, verification |
| money/finance | academy/attendance, coaching/wearables, platform/audit, platform/live, platform/notifications, platform/tenancy | commerce, files, finance, iam, identity, notifications, scheduling, settings, support, tenancy |
| platform/activity | platform/audit, platform/tenancy | files, iam, identity, notifications, studio, support, tenancy |
| platform/ai | platform/audit, platform/identity, platform/settings, platform/tenancy | config, iam, identity, settings, support, tenancy |
| platform/audit | platform/tenancy | support, tenancy |
| platform/config | platform/audit, platform/tenancy | commerce, community, iam, identity, notifications, tenancy |
| platform/files | platform/audit, platform/tenancy | config, iam, support, tenancy |
| platform/forms | platform/audit, platform/tenancy | - |
| platform/iam | academy/people, platform/audit, platform/identity, platform/notifications, platform/tenancy | iam, identity, notifications, onboarding, settings, support, tenancy |
| platform/identity | platform/audit, platform/tenancy | commerce, iam, identity, medical, messaging, notifications, people, settings, support, tenancy |
| platform/live | - | people |
| platform/notifications | academy/attendance, academy/competition, academy/people, academy/scheduling, coaching/development, coaching/wearables, insights/reports, money/commerce, platform/ai, platform/audit, platform/files, platform/identity, platform/live, platform/tenancy | assistant, commerce, competition, config, documents, iam, identity, notifications, people, safety, scheduling, settings, support, tenancy |
| platform/ocr | platform/audit, platform/tenancy | config, files |
| platform/onboarding | platform/audit, platform/tenancy | notifications, tenancy |
| platform/person-registry | platform/audit, platform/tenancy | identity, people, support, tenancy |
| platform/presence | coaching/studio | commerce, config, marketing, messaging, people, scheduling, studio |
| platform/settings | academy/attendance, academy/calendar-sync, academy/facilities, academy/front-desk, academy/people, academy/scheduling, care/safety, coaching/development, coaching/studio, coaching/video-analysis, comms/community, comms/marketing, comms/messaging, insights/assistant, money/commerce, money/finance, platform/ai, platform/audit, platform/config, platform/identity, platform/notifications, platform/support, platform/tenancy | config, support, tenancy |
| platform/support | insights/assistant, platform/ai, platform/audit, platform/live, platform/settings, platform/tenancy | ai, assistant, commerce, config, iam, identity, notifications, safety, settings, tenancy |
| platform/tenancy | academy/people, academy/scheduling, care/safety, money/commerce, platform/audit, platform/iam, platform/identity, platform/live, platform/notifications, platform/settings | activity, assistant, attendance, audit, calendar_sync, commerce, community, competition, config, development, documents, facilities, files, finance, frontdesk, iam, identity, marketing, medical, messaging, notifications, people, person_registry, reports, safety, scheduling, settings, structure, studio, support, tenancy, wearables |
| platform/verification | platform/audit, platform/tenancy | config, iam, identity, support |
| platform/wallet | platform/audit, platform/tenancy | people, tenancy |
| platform/webhooks | academy/attendance, academy/people, money/commerce, platform/audit, platform/tenancy | support |
| platform/website | platform/support | config, support, tenancy |

Imported by another service's files: platform/audit (39), platform/live (15), platform/settings (11), platform/tenancy (39), academy/scheduling (9), academy/people (17), coaching/development (6), money/commerce (10), care/medical (4), platform/identity (11), platform/notifications (9), academy/competition (5), academy/facilities (3), care/safety (6), platform/iam (3), academy/attendance (7), coaching/wearables (3), insights/assistant (3), platform/config (2), insights/reports (1), platform/ai (3), platform/files (1), coaching/studio (2), academy/calendar-sync (1), academy/front-desk (1), coaching/video-analysis (1), comms/community (1), comms/marketing (1), comms/messaging (1), money/finance (1), platform/support (2).

## Cross-service imports (what a move must rewrite)

812 import or re-export statements reach into another service's folder (32 are type-only), naming 116 distinct files. They are the de facto surface of each service today; after the move they go through `src/contracts/`.

| Kind | Statements | Distinct files |
|---|---:|---:|
| test support (test files importing another service's files) | 477 | 75 |
| events (Pub/Sub topics) | 285 | 20 |
| other source | 26 | 12 |
| settings definitions | 20 | 20 |
| wire types | 4 | 4 |

Source (non-test) targets other than events:

academy/attendance/src (10), coaching/wearables/src (4), coaching/development/test-world (2), insights/assistant/checks (2), academy/calendar-sync/settings-definitions (1), academy/competition/test-world (1), academy/facilities/settings-definitions (1), academy/front-desk/src (1), academy/people/settings-definitions (1), academy/people/testing (1), academy/people/wire (1), academy/scheduling/settings-definitions (1), academy/scheduling/test-world (1), academy/scheduling/wire (1), care/safety/settings-definitions (1), care/safety/test-world (1), care/safety/testing (1), coaching/development/settings-definitions (1), coaching/studio/settings-definitions (1), coaching/video-analysis/settings-definitions (1), comms/community/settings-definitions (1), comms/marketing/settings-definitions (1), comms/messaging/settings-definitions (1), insights/assistant/operator-feedback-wire (1), insights/assistant/settings (1), money/commerce/pdf (1), money/commerce/settings-definitions (1), money/finance/settings-definitions (1), platform/ai/credits-wire (1), platform/ai/settings-definitions (1), platform/config/settings (1), platform/identity/settings (1), platform/notifications/settings-definitions (1), platform/support/settings (1), platform/support/test-world (1), platform/tenancy/settings (1)

## What each service holds

### academy/attendance

- Files 54, source 24, at the root 16; folders: migrations, src; migrations 5.
- Endpoints 24 in 6 files (api.ts, credentials.ts, history-import.ts, src/database/seeders/demo-data.seeder.ts, src/database/seeders/demo-purge.seeder.ts, src/modules/attendance/actions/missed.action.ts).
- Topics: attendance-submitted, member-checked-in, attendance-rejected, consecutive-absence-detected, attendance-recorded, attendance-corrected, attendance-history-imported, attendance-conflict-detected.
- Subscriptions: attendance-tenant-erasure, attendance-settings-cache.
- Cron jobs: none.
- Databases: attendance. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 12.
- Endpoint path groups: /attendance/credentials (6), /internal/attendance (5), /attendance (2), /attendance/gates (2), /attendance/marks (2), /attendance/athletes (1), /attendance/check-in (1), /attendance/history (1), /attendance/lock (1), /attendance/registers (1).

### academy/calendar-sync

- Files 33, source 21, at the root 30; folders: migrations; migrations 3.
- Endpoints 17 in 5 files (api.ts, demo-data.ts, demo-purge.ts, state.ts, workers.ts).
- Topics: calendar-sync-requested.
- Subscriptions: calendar-sync-staff-links, calendar-sync-tenant-erasure, calendar-sync-worker, calendar-sync-push-sessions.
- Cron jobs: calendar-sync-renew-channels.
- Databases: calendar_sync. Secrets (names only): GoogleCalendarClientSecret, MicrosoftCalendarClientSecret, CalendarTokenEncryptionKey, EdgeWorkerSharedSecret.
- Candidate modules by file stem (heuristic, files incl. tests): demo (2), erasure (2), settings (2), state (2); single files: 18.
- Endpoint path groups: /internal/calendar-sync (6), /integrations/calendar (4), /calendar-sync (1), /calendar-sync/connect (1), /calendar-sync/connections (1), /calendar-sync/disconnect (1), /calendar-sync/preferences (1), /calendar-sync/settings (1), /calendar-sync/sync (1).

### academy/competition

- Files 34, source 20, at the root 30; folders: migrations; migrations 4.
- Endpoints 35 in 6 files (api.ts, demo-data.ts, demo-purge.ts, internal.ts, ladders.ts, match-events.ts).
- Topics: fixture-changed, match-events.
- Subscriptions: competition-tenant-erasure, competition-athletes, competition-squads, competition-guardians, competition-follow-scopes, competition-teams.
- Cron jobs: none.
- Databases: competition. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): match (3), demo (2), erasure (2); single files: 19.
- Endpoint path groups: /competition/fixtures (10), /competition/ladders (9), /internal/competition (7), /competition/competitions (6), /competition/ladder-challenges (3).

### academy/facilities

- Files 37, source 22, at the root 34; folders: migrations; migrations 3.
- Endpoints 37 in 7 files (api.ts, demo-data.ts, demo-purge.ts, series.ts, venue-draft-ai.ts, venue-live.ts, venues.ts).
- Topics: facility-occupancy-changed, booking-created, booking-cancelled.
- Subscriptions: facilities-tenant-erasure.
- Cron jobs: none.
- Databases: facilities. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): venue (6), settings (3), venues (3), demo (2), erasure (2); single files: 14.
- Endpoint path groups: /facilities/venues (8), /internal/facilities (6), /facilities/bookings (5), /facilities/series (5), /facilities (2), /facilities/blocks (2), /facilities/my-bookings (2), /facilities/availability (1), /facilities/book (1), /facilities/bookable (1).

### academy/front-desk

- Files 55, source 28, at the root 20; folders: migrations, src; migrations 5.
- Endpoints 33 in 10 files (api.ts, approvals.ts, reception.ts, src/database/seeders/demo-data.seeder.ts, src/database/seeders/demo-purge.seeder.ts, src/modules/front_desk/actions/passes.action.ts, src/modules/front_desk/actions/till.action.ts, src/modules/front_desk/queries/today.query.ts, station.ts, visitors.ts).
- Topics: none.
- Subscriptions: front-desk-tenant-erasure, frontdesk-approvals-refunds, frontdesk-approvals-extra-sessions, frontdesk-approvals-transfers, frontdesk-approvals-documents, frontdesk-invoices, frontdesk-settings-cache.
- Cron jobs: frontdesk-visitor-retention.
- Databases: frontdesk. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 16.
- Endpoint path groups: /front-desk/till (8), /front-desk/visitors (4), /internal/frontdesk (4), /front-desk/approvals (3), /front-desk/day-passes (3), /front-desk/station (3), /front-desk/day-pass-venues (2), /front-desk/board (1), /front-desk/check-in (1), /front-desk/pickup (1).

### academy/people

- Files 124, source 65, at the root 89; folders: crm, migrations, trials; migrations 19.
- Endpoints 129 in 33 files (account-export.ts, athlete-avatar.ts, athletes.ts, crm/lead-unsubscribe.ts, crm/leads.ts, crm/registrations.ts, crm/search.ts, crm/sweep.ts, crm/waitlist.ts, custom-fields.ts, data-export.ts, demo-data.ts, demo-purge.ts, documents.ts, facts-sweep.ts, family.ts, guardians-import.ts, guardians.ts, guests.ts, held-invites.ts, households.ts, internal.ts, invites.ts, jobs.ts, marketing.ts, placements.ts, quick-add.ts, record-access.ts, rosters.ts, search.ts, shareable.ts, trials/trial-video.ts, trials/trials.ts).
- Topics: athlete-registered, enrollment-changed, guardian-linked, offer-changed, registration-decided, lead-message-requested, transfer-changed, document-changed, athlete-updated, lead-changed, people-job-requested, trial-video-consent-changed.
- Subscriptions: people-tenant-erasure, people-jobs, people-job-resume, people-account-erased, people-teams, people-seasons, people-age-rules, people-windows, people-follow-scopes, people-registration-invoices, people-trial-sessions, people-card-mirror, people-medical-clearance, people-guardian-verified.
- Cron jobs: people-enrollment-sweep, people-facts-sweep.
- Databases: people. Secrets (names only): LeadUnsubscribeSigningKey, EdgeWorkerSharedSecret.
- Candidate modules by file stem (heuristic, files incl. tests): held (5), guardians (3), account (2), athlete (2), athletes (2), custom (2), data (2), demo (2), erasure (2), facts (2), family (2), guests (2); single files: 43.
- Endpoint path groups: /internal/people (36), /people/athletes (21), /people/invites (11), /people/leads (9), /people/trials (7), /people/documents (6), /people/waitlist (5), /people/offers (4), /people/registrations (4), /people/rosters (4).

### academy/scheduling

- Files 75, source 33, at the root 60; folders: migrations; migrations 15.
- Endpoints 77 in 15 files (api.ts, bookings.ts, coach-reminders.ts, demo-data.ts, demo-purge.ts, feeds.ts, fill-forecast.ts, history-import.ts, internal.ts, private-sessions.ts, record-access.ts, search.ts, site-data.ts, smart-reminder.ts, waitlist.ts).
- Topics: session-changed, trial-session-changed, roster-changed, private-booking-changed, session-booking-changed, session-history-imported.
- Subscriptions: scheduling-session-booking-release, scheduling-tenant-erasure, scheduling-rewrite-scope-paths, scheduling-facility-occupancy, scheduling-settings-cache, scheduling-teams, scheduling-staff-links, scheduling-guardian-links, scheduling-athletes, scheduling-rosters, scheduling-eligibility, scheduling-fixtures.
- Cron jobs: scheduling-coach-reminders, scheduling-smart-rsvp-reminders, scheduling-waitlist-offers.
- Databases: scheduling. Secrets (names only): EdgeWorkerSharedSecret.
- Candidate modules by file stem (heuristic, files incl. tests): booking (3), coach (3), bookings (2), demo (2), erasure (2), fill (2), history (2), private (2), sessions (2), settings (2), site (2), smart (2); single files: 28.
- Endpoint path groups: /internal/scheduling (35), /private-sessions/bookings (5), /private-sessions/coaches (5), /calendar/feeds (3), /events/bookings (3), /schedule/sessions (3), /events (2), /events/waitlist (2), /schedule/calendar (2), /schedule/move (2).

### academy/structure

- Files 30, source 17, at the root 15; folders: migrations, src; migrations 3.
- Endpoints 10 in 3 files (api.ts, src/modules/structure/actions/demo-data.action.ts, src/modules/structure/actions/demo-purge.action.ts).
- Topics: structure-changed.
- Subscriptions: structure-tenant-erasure.
- Cron jobs: none.
- Databases: structure. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 11.
- Endpoint path groups: /internal/structure (5), /structure/custom-attributes (4), /admin/structure (1).

### care/documents

- Files 39, source 23, at the root 16; folders: migrations, src; migrations 5.
- Endpoints 20 in 8 files (api.ts, src/database/seeders/demo-data.seeder.ts, src/database/seeders/demo-purge.seeder.ts, src/modules/documents/actions/family.action.ts, src/modules/documents/actions/queue.action.ts, src/modules/documents/actions/reminders.action.ts, src/modules/documents/actions/signatures.action.ts, src/modules/documents/actions/templates.action.ts).
- Topics: none.
- Subscriptions: documents-tenant-erasure, documents-records.
- Cron jobs: documents-expiry-reminders.
- Databases: documents. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 12.
- Endpoint path groups: /documents/signature-requests (6), /internal/documents (6), /documents/templates (3), /documents/file (1), /documents/mine (1), /documents/queue (1), /documents/reject (1), /documents/reminders (1).

### care/medical

- Files 38, source 19, at the root 32; folders: migrations; migrations 6.
- Endpoints 19 in 6 files (account-export.ts, api.ts, card-prompt.ts, demo-data.ts, demo-purge.ts, lifecycle.ts).
- Topics: medical-status-changed, medical-accessed.
- Subscriptions: medical-tenant-erasure.
- Cron jobs: medical-clearance-lifecycle.
- Databases: medical. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): card (2), demo (2), erasure (2), lifecycle (2), status (2); single files: 18.
- Endpoint path groups: /internal/medical (8), /medical/card-prompts (2), /medical/cards (2), /medical/injuries (2), /medical/profiles (2), /medical/clearances (1), /medical/roster (1), /medical/teams (1).

### care/safety

- Files 78, source 33, at the root 70; folders: migrations; migrations 8.
- Endpoints 76 in 9 files (coach.ts, console.ts, demo-data.ts, demo-purge.ts, family.ts, internal.ts, late-pickup.ts, no-lead.ts, retention.ts).
- Topics: safety-alert, consent-changed, emergency-handoff.
- Subscriptions: safety-emergency-handoff, safety-tenant-erasure, safety-athletes, safety-guardians, safety-enrollments, safety-medical-status, safety-medical-access, safety-account-erased, safety-settings-cache, safety-staff, safety-teams, safety-dsl-rota, safety-rosters, safety-athlete-updates.
- Cron jobs: safety-credential-expiry, safety-late-pickups, safety-no-lead-reminder, safety-retention-sweep.
- Databases: safety. Secrets (names only): PickupCodePepper.
- Candidate modules by file stem (heuristic, files incl. tests): emergency (9), ai (3), athlete (2), case (2), consent (2), demo (2), erasure (2), incident (2), late (2), member (2), migrations (2), no (2); single files: 26.
- Endpoint path groups: /internal/safety (30), /safety/incidents (7), /safety/emergency-broadcasts (6), /safety/admin (4), /safety/safeguarding (4), /safety/settings (4), /safety/sessions (3), /safety/alerts (2), /safety/consents (2), /safety/credentials (2).

### coaching/development

- Files 88, source 44, at the root 66; folders: migrations, pdf; migrations 20.
- Endpoints 96 in 18 files (api-avatars.ts, api-awards.ts, api-cards.ts, api-goals.ts, api-gradings.ts, api-notes.ts, api-pathways.ts, api-player-card.ts, api-scouting.ts, api-shares.ts, api-tests.ts, demo-data.ts, demo-purge.ts, internal.ts, settings-read.ts, skills.ts, story-facts.ts, video.ts).
- Topics: card-updated, award-issued, goal-proposed, goal-status-changed, goal-achieved, goal-due-soon, goal-nudged, goal-cheered, coach-note-shared.
- Subscriptions: development-tenant-erasure, development-match-events, development-athletes, development-enrollments, development-guardians, development-attendance, development-goal-awards, development-follow-scopes, development-wearable-suggestions, development-teams, development-seasons, development-athlete-facts.
- Cron jobs: development-goals-daily, development-outbox-relay.
- Databases: development. Secrets (names only): EdgeWorkerSharedSecret.
- Candidate modules by file stem (heuristic, files incl. tests): suggestion (4), athlete (3), goal (3), goals (3), avatars (2), demo (2), erasure (2), match (2), notes (2), player (2), settings (2), shares (2); single files: 31.
- Endpoint path groups: /internal/development (25), /development/athletes (12), /development/goals (8), /development/gradings (7), /development/scouting (7), /development/awards (5), /development/pathways (5), /development/teams (3), /development/award-templates (2), /development/cards (2).

### coaching/studio

- Files 53, source 31, at the root 47; folders: migrations; migrations 6.
- Endpoints 46 in 15 files (ai.ts, boards.ts, collab.ts, curricula.ts, demo-data.ts, demo-purge.ts, drills.ts, event-map.ts, formations.ts, lineups.ts, plans.ts, props.ts, retention.ts, session-draft.ts, sessions.ts).
- Topics: studio-record-changed.
- Subscriptions: studio-tenant-erasure, studio-medical-status.
- Cron jobs: studio-event-map-retention.
- Databases: studio. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): ai (4), session (4), collab (2), demo (2), erasure (2), event (2), formations (2), props (2); single files: 23.
- Endpoint path groups: /internal/studio (9), /studio/curricula (5), /studio/boards (4), /studio/drills (3), /studio/formations (3), /studio/lineups (3), /studio/plans (3), /studio/props (3), /studio/teams (3), /studio/ai (2).

### coaching/studio-sync

- Files 11, source 6, at the root 11; folders: none; migrations 0.
- Endpoints 1 in 1 files (stream.ts).
- Topics: studio-sync-fanout.
- Subscriptions: studio-sync-fanout-log.
- Cron jobs: none.
- Databases: none. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 7.
- Endpoint path groups: /studio/sync (1).

### coaching/video-analysis

- Files 77, source 48, at the root 69; folders: migrations; migrations 8.
- Endpoints 55 in 11 files (api.ts, ask.ts, highlights-api.ts, highlights-internal.ts, internal.ts, jobs-api.ts, moment.ts, skills-api.ts, skills-internal.ts, trial-day-api.ts, worker-api.ts).
- Topics: none.
- Subscriptions: video-analysis-tenant-erasure, video-highlights-consent, video-analysis-consent, video-skills-consent, video-skills-settings-cache, video-trial-consent.
- Cron jobs: video-highlights-retention, video-raw-retention, skills-clip-retention, video-trial-retention, video-batch-poll.
- Databases: video_analysis. Secrets (names only): VideoWorkerCallbackSecret.
- Candidate modules by file stem (heuristic, files incl. tests): skills (11), batch (6), highlights (6), trial (6), highlight (4), worker (3), allowance (2), erasure (2), jobs (2), moment (2); single files: 21.
- Endpoint path groups: /video/matches (14), /internal/video (11), /video/trials (11), /video/skills (10), /video/highlights (5), /video/fixtures (2), /video/jobs (1), /video/worker (1).

### coaching/wearables

- Files 47, source 38, at the root 23; folders: migrations, src; migrations 1.
- Endpoints 19 in 6 files (api.ts, connect.ts, demo-data.ts, epts.ts, src/modules/wearables/actions/demo-purge.action.ts, src/modules/wearables/actions/footbar-webhook.action.ts).
- Topics: wearable-connection-changed, wearable-session-imported, wearable-cost-incurred, footbar-webhook-received, epts-job-requested.
- Subscriptions: wearables-tenant-erasure, wearables-placements, wearables-rewrite-scope-paths, wearables-epts-job, wearables-webhook-worker.
- Cron jobs: none.
- Databases: wearables. Secrets (names only): EdgeWorkerSharedSecret, FootbarClientSecret, FootbarTokenEncryptionKey, FootbarWebhookPathToken.
- Candidate modules by file stem (heuristic, files incl. tests): epts (2); single files: 17.
- Endpoint path groups: /internal/wearables (5), /wearables/footbar (4), /wearables/epts (3), /integrations/footbar (2), /wearables/sessions (2), /wearables/events (1), /wearables/footbar-integration (1), /wearables/teams (1).

### comms/community

- Files 81, source 45, at the root 55; folders: external, migrations, video; migrations 15.
- Endpoints 42 in 10 files (api-external.ts, api-live.ts, api-moderation.ts, api-posts.ts, api-social.ts, demo-data.ts, demo-purge.ts, lifecycle.ts, readiness.ts, stream.ts).
- Topics: community-fanout.
- Subscriptions: community-tenant-erasure, community-fanout-log, community-athlete-facts, community-athlete-teams, community-consent-centre, community-switched-off, community-leavers, community-account-erasure, community-settings-cache.
- Cron jobs: community-consent-reconcile, community-purge.
- Databases: community. Secrets (names only): CloudflareStream.
- Candidate modules by file stem (heuristic, files incl. tests): external (3), demo (2), erasure (2), gate (2), live (2), moderation (2), readiness (2), realtime (2), settings (2); single files: 32.
- Endpoint path groups: /internal/community (7), /community/posts (6), /community/live (5), /community/comments (3), /community/blocks (2), /community/external (2), /community/follows (2), /community/moderation (2), /community/oversight (2), /community/stories (2).

### comms/marketing

- Files 71, source 37, at the root 58; folders: migrations; migrations 13.
- Endpoints 68 in 13 files (api-automations.ts, api-campaigns.ts, api-consent.ts, api-library.ts, api-referrals.ts, crm-twenty.ts, short-links.ts, site-live.ts, site-preview.ts, site-references.ts, site-v2.ts, site.ts, website-leads.ts).
- Topics: marketing-consent-changed, campaign-state-changed, marketing-job-requested.
- Subscriptions: marketing-ad-conversions, marketing-delivery-updated, marketing-inbound-keyword, marketing-jobs, marketing-job-resume, marketing-conversion-signup, marketing-conversion-payment, marketing-tenant-erasure, marketing-referral-registered, marketing-referral-payment, marketing-site-team-changed, marketing-site-session-changed, marketing-site-trial-changed, marketing-site-plan-changed.
- Cron jobs: marketing-dispatch, marketing-crm-leads-sync, marketing-website-leads-retry.
- Databases: marketing. Secrets (names only): MetaConversionsApiToken, Ga4MeasurementProtocolSecret, GoogleAdsDeveloperToken, GoogleAdsOAuthClientSecret, GoogleAdsRefreshToken, TwentyApiKey, TwentyBaseUrl, EdgeWorkerSharedSecret, ShortLinkSigningKey, SitesRevalidateToken.
- Candidate modules by file stem (heuristic, files incl. tests): site (12), referrals (3), short (3), ad (2), campaigns (2), consent (2), conversions (2), crm (2), erasure (2), readiness (2), settings (2), website (2); single files: 18.
- Endpoint path groups: /marketing/site (12), /marketing/campaigns (10), /internal/marketing (8), /marketing/templates (6), /marketing/audiences (4), /marketing/automations (4), /marketing/short-links (4), /marketing/consent (2), /marketing/referrals (2), /marketing/reports (2).

### comms/messaging

- Files 47, source 26, at the root 40; folders: migrations; migrations 7.
- Endpoints 29 in 7 files (access.ts, account-export.ts, api.ts, demo-data.ts, demo-purge.ts, reports-feed.ts, stream.ts).
- Topics: messaging-fanout, messaging-unfurl.
- Subscriptions: messaging-tenant-erasure, messaging-fanout-log, messaging-account-erased, messaging-settings-cache, messaging-unfurl-fetch, messaging-whatsapp-inbound.
- Cron jobs: messaging-retention.
- Databases: messaging. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): access (2), demo (2), erasure (2), member (2), realtime (2), report (2), settings (2); single files: 22.
- Endpoint path groups: /internal/messaging (9), /messages/threads (8), /messages (2), /messages/broadcasts (1), /messages/contacts (1), /messages/delivered (1), /messages/groups (1), /messages/hide (1), /messages/preview (1), /messages/reactions (1).

### comms/site-sync

- Files 10, source 6, at the root 10; folders: none; migrations 0.
- Endpoints 1 in 1 files (stream.ts).
- Topics: site-sync-fanout.
- Subscriptions: site-sync-fanout-log.
- Cron jobs: none.
- Databases: none. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 6.
- Endpoint path groups: /website/sync (1).

### insights/assistant

- Files 190, source 104, at the root 91; folders: agent, evals, generated, migrations, stories, workflows; migrations 13.
- Endpoints 71 in 26 files (api.ts, chat.ts, connectors.ts, demo-data.ts, demo-purge.ts, demo-world.ts, drafts.ts, guides.ts, hints.ts, match-report-retention.ts, match-reports.ts, mcp.ts, operator-feedback.ts, permissions.ts, preferences.ts, public-help.ts, retention.ts, run.ts, stories/api.ts, stories/retention.ts, thread-retention.ts, threads.ts, workflows/api.ts, workflows/jobs.ts, workflows/runner.ts, workflows/term-reports.ts).
- Topics: none.
- Subscriptions: assistant-ai-consent-withdrawn, assistant-tenant-erasure, assistant-account-erased, assistant-stories-match-events, assistant-stories-awards.
- Cron jobs: assistant-draft-retention, assistant-prompt-retention, assistant-thread-retention, assistant-coach-brief, assistant-family-weekly, assistant-workflow-run-retention, assistant-connector-expiry, assistant-story-draft-retention, assistant-match-report-retention.
- Databases: assistant. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): chat (6), public (5), ai (4), match (4), minors (4), demo (3), help (3), operator (3), thread (3), video (3), blocks (2), checks (2); single files: 23.
- Endpoint path groups: /internal/assistant (26), /assistant/hints (5), /assistant/stories (5), /assistant/connectors (4), /assistant/match-reports (4), /assistant/threads (4), /assistant/academy-features (2), /assistant/drafts (2), /assistant/guides (2), /assistant/permissions (2).

### insights/reports

- Files 42, source 24, at the root 37; folders: migrations; migrations 5.
- Endpoints 42 in 10 files (analytics.ts, api.ts, cron.ts, demo-data.ts, demo-purge.ts, engagement.ts, internal.ts, rollup.ts, term-review.ts, weekly-digest.ts).
- Topics: report-digest-requested, weekly-digest-requested, reports-job-requested.
- Subscriptions: reports-jobs, reports-job-resume, reports-tenant-erasure, reports-attendance, reports-sessions, reports-session-history, reports-attendance-history, reports-invoices, reports-refunds, reports-payment-attempts, reports-athletes, reports-enrollments, reports-follow-scopes, reports-teams, reports-staff, reports-leads.
- Cron jobs: reports-digests, reports-weekly-digests.
- Databases: reports. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): analytics (2), demo (2), erasure (2), rollup (2), weekly (2); single files: 23.
- Endpoint path groups: /internal/reports (21), /reports/analytics (5), /reports/athletes (3), /reports/saved (3), /reports/schedules (3), /reports/attendance (1), /reports/catalog (1), /reports/export (1), /reports/recipients (1), /reports/run (1).

### money/commerce

- Files 243, source 120, at the root 142; folders: entitlements, migrations, pdf, pricing, zatca; migrations 46.
- Endpoints 197 in 47 files (account-export.ts, alerts.ts, api-admin.ts, api-billing.ts, api-connect.ts, api-family.ts, api-fx.ts, api-opening-balances.ts, api-wallets.ts, api-zatca.ts, balances.ts, demo-data.ts, demo-purge.ts, dev-seed.ts, entitlements/adjust.ts, entitlements/admin.ts, entitlements/exceptions.ts, entitlements/extras.ts, entitlements/family.ts, entitlements/forecast.ts, entitlements/freeze.ts, entitlements/funding.ts, entitlements/offers.ts, entitlements/packs.ts, entitlements/reports.ts, entitlements/trial.ts, external-orders.ts, internal.ts, membership-start.ts, ops-payments.ts, outbox.ts, pay-links.ts, payment-attempts.ts, payment-config.ts, payment-reversal.ts, pricing/policies.ts, pricing/price-book.ts, recommendations.ts, record-access.ts, retention.ts, sandbox-copy.ts, search.ts, site-data.ts, tax-export.ts, vat-status.ts, walk-in.ts, webhook.ts).
- Topics: commerce-notice, membership-suspended, invoice-changed, refund-changed, payment-attempt-recorded, wallet-credited, session-units-expiring, invoice-issued-for-registration, plan-changed, commerce-job-requested, entitlement-notice, extra-session-changed, session-booking-release.
- Subscriptions: commerce-jobs, commerce-job-resume, commerce-consume-attendance, commerce-correct-attendance, commerce-session-booking-units, commerce-session-cancel-units, commerce-attendance-conflicts, commerce-tenant-erasure, commerce-account-erased, commerce-attendance-marks, commerce-resident-settings-cache, commerce-settings-cache, commerce-start-membership, commerce-booking-order, commerce-confirm-booking, commerce-void-booking-order.
- Cron jobs: commerce-unresolved-reservations, commerce-funding-holds, commerce-dunning, commerce-credit-expiry, commerce-unit-expiry, commerce-zatca-submit, commerce-reconcile, commerce-fx-backfill, commerce-settings-move, commerce-outbox-relay, commerce-retention-sweep.
- Databases: commerce. Secrets (names only): StripeSecretKey, StripeWebhookSecret, StripeConnectWebhookSecret, StripeConnectClientId, StripeTestSecretKey, StripeTestWebhookSecret, StripeTestConnectWebhookSecret, ZatcaCredentialKey.
- Candidate modules by file stem (heuristic, files incl. tests): fx (5), refund (5), settings (5), tax (5), billing (4), late (4), payment (4), family (3), numbering (3), pay (3), stripe (3), connect (2); single files: 62.
- Endpoint path groups: /commerce/admin (98), /internal/commerce (50), /commerce/payment-methods (5), /commerce/cases (4), /commerce/extras (4), /commerce/invoices (4), /commerce/memberships (4), /commerce/family (3), /commerce/internal (2), /commerce/orders (2).

### money/finance

- Files 48, source 29, at the root 42; folders: migrations; migrations 6.
- Endpoints 43 in 12 files (api.ts, budgets.ts, demo-data.ts, demo-purge.ts, jobs.ts, journal.ts, op.ts, overview.ts, recurring.ts, retention.ts, settings.ts, staff-file.ts).
- Topics: finance-job-requested.
- Subscriptions: finance-tenant-erasure, finance-jobs, finance-job-resume, finance-registers, finance-wearable-costs.
- Cron jobs: finance-deliver, finance-retention-sweep.
- Databases: finance. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): demo (2), documents (2), erasure (2), expense (2), settings (2), staff (2); single files: 26.
- Endpoint path groups: /internal/finance (8), /finance/pay-runs (7), /finance/staff (6), /finance/expenses (5), /finance/budgets (2), /finance/categories (2), /finance/pay-profiles (2), /finance/recurring (2), /finance/settings (2), /finance/vendors (2).

### platform/activity

- Files 27, source 16, at the root 24; folders: migrations; migrations 3.
- Endpoints 19 in 5 files (api.ts, app-sessions.ts, demo-data.ts, demo-purge.ts, records.ts).
- Topics: none.
- Subscriptions: activity-tenant-erasure.
- Cron jobs: none.
- Databases: activity. Secrets (names only): RecordQrSigningKey.
- Candidate modules by file stem (heuristic, files incl. tests): demo (2), erasure (2); single files: 16.
- Endpoint path groups: /internal/activity (5), /activity/comments (3), /records/qr-tokens (3), /activity/records (2), /records/refs (2), /activity/app-ping (1), /activity/mentionable (1), /internal/records (1), /records/qr-resolve (1).

### platform/ai

- Files 78, source 38, at the root 69; folders: migrations; migrations 9.
- Endpoints 28 in 9 files (allowances-api.ts, api.ts, credits-api.ts, external.ts, platform-generate.ts, retention.ts, settings-read.ts, step.ts, video-allowance.ts).
- Topics: ai-credit-alert.
- Subscriptions: ai-tenant-erasure, ai-settings-cache, ai-account-erased.
- Cron jobs: ai-usage-retention, ai-video-reservation-expiry.
- Databases: ai. Secrets (names only): BedrockApiKey, AnthropicApiKey.
- Candidate modules by file stem (heuristic, files incl. tests): provider (6), credits (4), step (4), video (4), bedrock (3), inference (3), platform (3), engine (2), erasure (2), external (2), fake (2), prices (2); single files: 20.
- Endpoint path groups: /internal/ai (16), /ai/credits (3), /ai/settings (3), / (1), /ai/allowances (1), /ai/operator (1), /ai/step (1), /ai/step-once (1), /ai/stream (1).

### platform/audit

- Files 26, source 15, at the root 24; folders: migrations; migrations 2.
- Endpoints 10 in 4 files (api.ts, demo-data.ts, demo-purge.ts, retention.ts).
- Topics: audit-recorded.
- Subscriptions: audit-tenant-erasure, audit-append.
- Cron jobs: audit-retention-sweep.
- Databases: audit. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): demo (2), erasure (2); single files: 16.
- Endpoint path groups: /internal/audit (5), /audit/history (1), /audit/log (1), /audit/reveal (1), /audit/summary (1), /audit/verify (1).

### platform/config

- Files 40, source 19, at the root 38; folders: migrations; migrations 2.
- Endpoints 16 in 3 files (api.ts, health.ts, internal.ts).
- Topics: flag-override-changed.
- Subscriptions: config-tenant-erasure.
- Cron jobs: none.
- Databases: config. Secrets (names only): EdgeWorkerSharedSecret, ….
- Candidate modules by file stem (heuristic, files incl. tests): api (2), compose (2), deep (2), erasure (2), etag (2), health (2), hints (2), sentinel (2); single files: 18.
- Endpoint path groups: /internal/config (12), /config/bootstrap (1), /health (1), /health/deep (1), /me/config (1).

### platform/files

- Files 62, source 30, at the root 54; folders: migrations; migrations 8.
- Endpoints 35 in 10 files (api.ts, demo-data.ts, demo-purge.ts, exports.ts, public-brand-asset.ts, scan.ts, skill-clip.ts, upload.ts, video-job-files.ts, video-upload.ts).
- Topics: file-uploaded, file-quarantined, file-derive.
- Subscriptions: files-derive, files-tenant-erasure, files-virus-scan.
- Cron jobs: files-export-purge, files-scan-sweep.
- Databases: files. Secrets (names only): ScanAwsAccessKeyId, ScanAwsSecretAccessKey.
- Candidate modules by file stem (heuristic, files incl. tests): svg (5), video (4), reuse (3), scan (3), demo (2), derive (2), erasure (2), fake (2), public (2), skill (2), upload (2); single files: 19.
- Endpoint path groups: /internal/files (30), /file-uploads (1), /files/complete (1), /files/download (1), /files/status (1), /files/uploads (1).

### platform/forms

- Files 30, source 20, at the root 13; folders: migrations, src; migrations 2.
- Endpoints 9 in 2 files (api.ts, src/modules/forms/actions/forms-internal.action.ts).
- Topics: none.
- Subscriptions: forms-tenant-erasure.
- Cron jobs: none.
- Databases: forms. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 9.
- Endpoint path groups: /forms/draft (3), /forms (2), /internal/forms (2), /forms/publish (1), /forms/targets (1).

### platform/iam

- Files 52, source 25, at the root 46; folders: migrations; migrations 6.
- Endpoints 33 in 10 files (api.ts, custom-roles.ts, demo-data.ts, demo-purge.ts, founder.ts, holders.ts, invite-reminders.ts, invites.ts, organization.ts, staff-import.ts).
- Topics: grant-changed, iam-job-requested.
- Subscriptions: iam-rewrite-scope-paths, iam-tenant-erasure, iam-jobs, iam-job-resume, iam-guardian-role, iam-invitee-verified, iam-team-coaches.
- Cron jobs: iam-invite-reminder-sweep.
- Databases: iam. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): custom (4), demo (2), erasure (2), grants (2), holders (2), invite (2), invites (2), organization (2), role (2), staff (2), team (2); single files: 18.
- Endpoint path groups: /internal/iam (18), /iam/grants (5), /iam/invites (5), /iam/custom-roles (4), /iam/check (1).

### platform/identity

- Files 174, source 83, at the root 142; folders: migrations; migrations 32.
- Endpoints 102 in 37 files (account-deletion.ts, account-erase-job.ts, api-keys.ts, api.ts, appearance.ts, authority-members.ts, breach-check.ts, console-handoff.ts, contacts.ts, custom-host-sign-in.ts, data-export.ts, demo-accounts.ts, demo-data.ts, demo-purge.ts, desktop-sign-in.ts, dev-authority.ts, dev-sign-in.ts, directory.ts, impersonation.ts, me.ts, member-auth.ts, member-avatars.ts, member-match.ts, operator-factor-reset.ts, passkey-sign-in.ts, password-policy.ts, password-reset.ts, pending-reconcile.ts, profile.ts, scim.ts, security-events.ts, security.ts, signup.ts, sso-routes.ts, sso.ts, step-up.ts, uae-pass-verification.ts).
- Topics: account-deletion-requested, account-erased, email-verified, account-data-export-requested.
- Subscriptions: identity-custom-domain-removed, identity-realm-host-removed, identity-account-data-export, identity-tenant-erasure.
- Cron jobs: identity-breach-recheck, identity-erase-deleted-accounts, identity-pending-reconcile, identity-purge-data-exports, identity-security-events-purge, identity-sso-domain-sweep.
- Databases: identity. Secrets (names only): EdgeWorkerSharedSecret, BetterAuthSecret, GoogleClientSecret, AppleClientSecret, AppleSignInPrivateKey, AppleSignInKeyId, AppleTeamId, MicrosoftClientSecret, UaePassClientId, UaePassClientSecret, BetterAuthApiKey, TwilioAccountSid, TwilioAuthToken, TwilioVerifyServiceSid, DemoAccountPassword, SsoSecretKeyring.
- Candidate modules by file stem (heuristic, files incl. tests): security (9), operator (8), account (7), member (6), sso (6), console (4), demo (4), password (4), sign (4), signup (4), uae (4), auth (3); single files: 24.
- Endpoint path groups: /internal/identity (33), /identity/me (15), /authority/sso (5), /organizations/sso (5), /identity/api-keys (4), /public/sso (4), /authority/members (3), /identity/desktop (3), /identity/password (3), /authority/invitations (2).

### platform/live

- Files 12, source 7, at the root 12; folders: none; migrations 0.
- Endpoints 1 in 1 files (stream.ts).
- Topics: record-changed.
- Subscriptions: live-record-changed.
- Cron jobs: none.
- Databases: none. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 8.
- Endpoint path groups: /live/changes (1).

### platform/notifications

- Files 144, source 76, at the root 108; folders: migrations, providers; migrations 19.
- Endpoints 72 in 22 files (api.ts, channel-test.ts, copy-api.ts, demo-data.ts, demo-purge.ts, dev-seed-competition.ts, dev-seed.ts, email-branding.ts, email-webhooks.ts, engagement.ts, invite-text.ts, jobs.ts, marketing-bridge.ts, ops-health.ts, ses-webhook.ts, short-links.ts, sms-api.ts, test-outbox-internal.ts, transactional.ts, webhooks.ts, whatsapp-templates.ts, whatsapp.ts).
- Topics: delivery-updated, inbound-keyword, whatsapp-inbound, notifications-workflow-tick, background-job-resume.
- Subscriptions: notifications-account-notice, notifications-closure-notice, notifications-ai-credit-alert, notifications-assessments, notifications-dunning-stage, notifications-tenant-erasure, notifications-goal-proposed, notifications-goal-status, notifications-goal-achieved, notifications-goal-due-soon, notifications-goal-nudged, notifications-goal-cheered, notifications-workflow-tick, notifications-lead-messages, notifications-match-events, notifications-account-erased, notifications-commerce-notice, notifications-private-bookings, notifications-session-bookings, notifications-guardian-links, notifications-invoices, notifications-refunds, notifications-wallet, notifications-entitlement-notices, notifications-session-units, notifications-membership-suspended, notifications-sessions, notifications-late-marks, notifications-absences, notifications-register-rejected, notifications-absence-streaks, notifications-offers, notifications-registration-decisions, notifications-fixtures, notifications-transfers, notifications-trial-reminder, notifications-wearables, notifications-awards, notifications-coach-notes, notifications-file-quarantined, notifications-weekly-digests, notifications-report-digests.
- Cron jobs: notifications-deliveries, notifications-digests, notifications-background-jobs, notifications-workflows, notifications-whatsapp-templates.
- Databases: notifications. Secrets (names only): ResendApiKey, ExpoAccessToken, WebPushVapidPrivateKey, SesAccessKeyId, SesSecretAccessKey, ResendWebhookSecret, ProviderCredentialKey, UnifonicAppSid, UnifonicWebhookSecret, TwilioAccountSid, TwilioAuthToken, TwilioApiKeySid, TwilioApiKeySecret, WhatsAppAccessToken, WhatsAppAppSecret, WhatsAppWebhookVerifyToken.
- Candidate modules by file stem (heuristic, files incl. tests): copy (4), transfer (4), whatsapp (4), ai (3), delivery (3), family (3), quota (3), sms (3), test (3), demo (2), dev (2), email (2); single files: 46.
- Endpoint path groups: /internal/notifications (27), /notifications/admin (17), /notifications/webhooks (5), /internal/ops (3), /notifications/workflow-runs (3), /notifications/announcements (2), /notifications/jobs (2), /notifications/preferences (2), /notifications/push-devices (2), /notifications/short-links (2).

### platform/ocr

- Files 32, source 23, at the root 14; folders: migrations, src; migrations 1.
- Endpoints 8 in 5 files (api.ts, src/modules/ocr/actions/confirmed-fields.action.ts, src/modules/ocr/actions/ocr-sweep.action.ts, src/modules/ocr/actions/review-job.action.ts, submit.ts).
- Topics: ocr-job-queued, ocr-extraction-confirmed.
- Subscriptions: ocr-tenant-erasure, ocr-extract.
- Cron jobs: ocr-sweep.
- Databases: ocr. Secrets (names only): OcrAwsAccessKeyId, OcrAwsSecretAccessKey.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 10.
- Endpoint path groups: /ocr/jobs (6), /internal/ocr (2).

### platform/onboarding

- Files 36, source 26, at the root 18; folders: migrations, src; migrations 2.
- Endpoints 13 in 5 files (api.ts, internal.ts, sample.ts, start.ts, summary.ts).
- Topics: sample-load-requested.
- Subscriptions: onboarding-tenant-erasure, onboarding-sample-load.
- Cron jobs: none.
- Databases: onboarding. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 14.
- Endpoint path groups: /onboarding/runs (7), /onboarding/sample (3), /internal/onboarding (1), /onboarding/analytics (1), /onboarding/summary (1).

### platform/person-registry

- Files 29, source 20, at the root 17; folders: migrations, src; migrations 1.
- Endpoints 13 in 4 files (api.ts, registry.ts, src/database/seeders/demo-purge.seeder.ts, views.ts).
- Topics: none.
- Subscriptions: person-registry-tenant-erasure.
- Cron jobs: person-registry-link-expiry.
- Databases: person_registry. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 13.
- Endpoint path groups: /person-registry/link-requests (6), /internal/person-registry (3), /person-registry/lookup (1), /person-registry/my-ids (1), /person-registry/overview (1), /person-registry/persons (1).

### platform/presence

- Files 14, source 7, at the root 14; folders: none; migrations 0.
- Endpoints 1 in 1 files (stream.ts).
- Topics: presence-fanout.
- Subscriptions: presence-fanout-log, presence-record-changed.
- Cron jobs: none.
- Databases: none. Secrets (names only): none.
- Candidate modules by file stem (heuristic, files incl. tests): admission (2); single files: 8.
- Endpoint path groups: /presence (1).

### platform/settings

- Files 38, source 21, at the root 35; folders: migrations; migrations 3.
- Endpoints 21 in 2 files (api.ts, internal.ts).
- Topics: settings-changed.
- Subscriptions: settings-tenant-erasure.
- Cron jobs: none.
- Databases: settings. Secrets (names only): SettingsEnvelopeKey.
- Candidate modules by file stem (heuristic, files incl. tests): definitions (2), erasure (2), operator (2), secrets (2); single files: 23.
- Endpoint path groups: /internal/settings (14), /settings/values (3), /settings/effective (2), /settings/history (1), /settings/scopes (1).

### platform/support

- Files 76, source 43, at the root 68; folders: migrations; migrations 8.
- Endpoints 83 in 15 files (academy-invites.ts, ai-assist.ts, ai-operator.ts, api.ts, chatwoot.ts, health-history.ts, help.ts, intercom.ts, internal.ts, operator-console.ts, operator.ts, ops-jobs.ts, ops-platform.ts, test-outbox.ts, tickets.ts).
- Topics: none.
- Subscriptions: support-tenant-erasure, support-settings-cache, support-ops-slack.
- Cron jobs: support-health-sample, support-grant-expiry.
- Databases: support. Secrets (names only): IntercomIdentitySecret, ChatwootIdentityValidationToken, SlackOpsWebhook.
- Candidate modules by file stem (heuristic, files incl. tests): ops (10), ai (5), health (4), help (4), operator (3), academy (2), erasure (2), policy (2), settings (2), test (2), ticket (2), tickets (2); single files: 24.
- Endpoint path groups: /support/operator (52), /internal/support (13), /support/grants (5), /support/tickets (5), /ops/test (2), /dev/support (1), /support/chat (1), /support/help (1), /support/intercom (1), /support/session (1).

### platform/tenancy

- Files 228, source 111, at the root 183; folders: migrations; migrations 45.
- Endpoints 223 in 56 files (academy-invites.ts, account.ts, ai-health.ts, ai-top-ups.ts, api.ts, billing.ts, brand-import.ts, branding.ts, console.ts, data-region.ts, demo-data.ts, demo-ops.ts, demo-purge.ts, demo-run.ts, dev-seed.ts, domain-connect.ts, domains.ts, dunning.ts, entity-document-url.ts, erasure.ts, founding-offer-ops.ts, founding-places.ts, internal.ts, invoicing.ts, jobs.ts, operator-directory.ts, ops.ts, org-billing.ts, org-jobs.ts, organizations.ts, plans.ts, policies.ts, preview-seed.ts, readiness.ts, realms.ts, reply-to.ts, review-run.ts, rollups.ts, sample.ts, sandbox.ts, seasons-rules.ts, signup.ts, site-data.ts, sso-members.ts, staff-assignments.ts, staff-directory.ts, staff-photos.ts, structure.ts, teams-bulk.ts, teams-import.ts, teams-season.ts, tenant-context.ts, theme-draft.ts, theme.ts, video-top-ups.ts, workspace-slug.ts).
- Topics: scope-changed, team-changed, season-changed, age-rule-changed, window-changed, staff-changed, trial-reminder, dunning-stage, account-notice, demo-seed-requested, tenant-updated, tenant-erasure-requested, tenant-erasure-handled, custom-domain-removed, academy-signed-up, tenancy-job-requested, tenancy-workflow-tick, realm-host-removed.
- Subscriptions: branding-cache-tenant, branding-cache-settings, demo-seed-worker, tenancy-tenant-erasure, tenancy-erasure-receipts, tenancy-workflow-tick, reply-to-verify, tenancy-rollup-invoices, tenancy-rollup-athletes, tenancy-rollup-enrollments, tenancy-rollup-concerns, tenancy-staff-photo-leavers, tenancy-staff-photo-account-erased, tenancy-jobs, tenancy-job-resume.
- Cron jobs: tenancy-trial-sweep, tenancy-demo-seed-recover, tenancy-dunning-sweep, tenancy-erasure-sweep, tenancy-custom-domain-sweep, tenancy-staff-transfer-sweep, tenancy-staff-photo-purge, tenancy-workflows, tenancy-org-owner-backfill, tenancy-org-rollups, tenancy-realm-host-sweep.
- Databases: tenancy. Secrets (names only): StripeSecretKey, StripeBillingWebhookSecret, ContextDevApiKey, CloudflareApiToken, EdgeWorkerSharedSecret, SeedKey.
- Candidate modules by file stem (heuristic, files incl. tests): demo (17), brand (11), founding (9), erasure (6), org (6), reply (5), staff (5), teams (5), theme (5), billing (4), dunning (4), readiness (4); single files: 32.
- Endpoint path groups: /internal/tenancy (73), /internal/ops (19), /tenancy/staff (11), /account/entities (7), /tenancy/seasons (6), /tenancy/teams (6), /tenancy/billing (5), /tenancy/branding (5), /tenancy/domains (5), /tenancy/theme (5).

### platform/verification

- Files 45, source 28, at the root 23; folders: migrations, src; migrations 5.
- Endpoints 19 in 8 files (api.ts, badges.ts, kyb.ts, open.ts, review.ts, session.ts, src/modules/cases/actions/evidence-retention.action.ts, webhook.ts).
- Topics: verification-case-decided.
- Subscriptions: verification-tenant-erasure.
- Cron jobs: verification-evidence-retention.
- Databases: verification. Secrets (names only): DiditApiKey, DiditWebhookSecret, DiditKycWorkflowId, DiditKybWorkflowId.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 19.
- Endpoint path groups: /verification/cases (5), /verification/business (4), /verification/review (4), /internal/verification (2), /verification/badges (1), /verification/mine (1), /verification/requests (1), /verification/webhooks (1).

### platform/wallet

- Files 29, source 19, at the root 18; folders: migrations, src; migrations 1.
- Endpoints 4 in 3 files (api.ts, issue.ts, resolve.ts).
- Topics: none.
- Subscriptions: wallet-tenant-erasure.
- Cron jobs: none.
- Databases: wallet. Secrets (names only): AppleWalletPassTypeId, AppleWalletTeamId, AppleWalletCertificate, AppleWalletPrivateKey, AppleWalletWwdrCertificate, GoogleWalletIssuerId, GoogleWalletServiceAccountEmail, GoogleWalletPrivateKey.
- Candidate modules by file stem (heuristic, files incl. tests): none; single files: 13.
- Endpoint path groups: /wallet/passes (3), /internal/wallet (1).

### platform/webhooks

- Files 34, source 25, at the root 17; folders: migrations, src; migrations 1.
- Endpoints 9 in 3 files (api.ts, src/modules/webhooks/actions/endpoint-secrets.action.ts, src/modules/webhooks/actions/purge-deliveries.action.ts).
- Topics: webhook-delivery-requested.
- Subscriptions: webhook-delivery-worker, webhooks-athlete-registered, webhooks-invoice-changed, webhooks-attendance-submitted, webhooks-tenant-erasure.
- Cron jobs: webhooks-purge-deliveries.
- Databases: webhooks. Secrets (names only): WebhookSecretKeyring.
- Candidate modules by file stem (heuristic, files incl. tests): domain (2); single files: 11.
- Endpoint path groups: /webhooks/endpoints (5), /webhooks/deliveries (2), /internal/webhooks (1), /webhooks/catalog (1).

### platform/website

- Files 61, source 40, at the root 56; folders: migrations; migrations 5.
- Endpoints 64 in 9 files (catalogue-versions.ts, content-activity.ts, content-pages.ts, content-redirects.ts, content-structure-api.ts, promotions.ts, providers.ts, public.ts, status.ts).
- Topics: none.
- Subscriptions: none.
- Cron jobs: website-publish-due-pages, website-content-counts-retention.
- Databases: website. Secrets (names only): SanityOpsToken, EdgeWorkerSharedSecret.
- Candidate modules by file stem (heuristic, files incl. tests): content (17), catalogue (6), limit (3), provider (3), status (3), locales (2), promotion (2), public (2); single files: 14.
- Endpoint path groups: /website/operator (55), /website/public (7), / (2).

