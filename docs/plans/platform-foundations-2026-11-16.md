# Platform foundations: the plan and the progress record

- Date: 2026-11-16. Session: "Academorix platform foundations (build)". Branch
  `claude/platform-foundations-c7c5a4`, cut from `build/integrate-2026-11-15` at `f2180b7ae`.
- Brief: `.claude/worktrees/PROMPT-PLATFORM-FOUNDATIONS.md` (main checkout). Sources: the three Stackra studies of
  15 Nov (`STACKRA-DECISION`, `STACKRA-LEARNINGS`, `STACKRA-STUDY`, same folder) and the owner's words of 16 Nov
  (`OWNER-ANSWERS-2026-11-16.md`).
- What this is: path A in full. Keep the hand-written Encore backend, depend on nothing from Stackra, rebuild its
  good ideas in our own code, copy two small developer tools, build our own generators. Path B and C (Stackra as a
  dependency, or a rebuild on it) are the owner's to choose and nothing here starts them.
- This file is kept current. The "State" column of each table is the progress record.

## 1. Measured again at `f2180b7ae` (16 Nov)

The head is the studies' head (`e2355e609`) plus two documents-only commits, so the numbers hold.

| What | 15 Nov (studies) | 16 Nov (this branch) | How |
| --- | --- | --- | --- |
| Services (`encore.service.ts`) | 44 | 44 | `find` |
| Endpoints in `tests/e2e/api/inventory.json` | 1,843 | 1,843 (typed 1,805, raw 29, stream 9) | the file |
| Exposed / signed in / public / internal signed in / internal open | 1,242 / 1,175 / 67 / 225 / 376 | same | the file |
| Exposed writes (any method but GET, HEAD) | 708 | 732 | the file; the study's 708 is a text heuristic |
| Rows with an `Idempotency-Key` header field | 466 declarations | 638 rows | one declared request type serves several endpoints |
| `guard(` / `tenantCaller()` / `requirePermission(` / `can(` | 1,539 / 915 / 278 / 330 | 1,568 / 915 / 278 / 330 | `grep`, non-test service source |
| `idempotent(` / `recordAudit(` / `recordSystemAudit(` | 454 / 490 / 68 | 454 / 490 / 68 | `grep` |
| `fromPublicId(` / `as never` / `as unknown as` (services) | 1,333 / 3,197 / not counted | 1,333 / 3,197 / 79 | `grep` |
| `as never` in `apps/` and `packages/` (not generated) | not counted | 247 | `grep` |
| `coded.*` / raw `APIError.*` | 3,116 / 345 | 3,116 / 345 | `grep` |
| `defineEndpoint(` uses in `services/` | 0 | 0 | `grep` |
| `*Wire` declarations in services | 1,102 | 1,102 | `grep` |
| `services/endpoints.json` entries | 184 | 184 | the file |
| Hand hooks / generated hooks | 928 / 189 in 30 domains | 928 / 189 in 30 files | `grep` |
| Contract parts / HTTP adapter / hand hook lines | 21,189 / 14,912 / 13,107 | 21,189 / 14,912 / 12,180 without tests | `wc` |
| Permission keys | 143 | 143 (13 `restricted`) | `permissions.ts` |
| Chat-agent tools / MCP tools / eval cases | 28 / 5 / 66 in 15 files | 28 / 5 / 66 in 15 files | `names.ts`, `mcp.ts`, `evals/cases` |
| `events.ts` files / topics / subscriptions / cron jobs | 34 / 120 / 260 / 83 | same | `find`, `grep` |
| Entities (`defineEntity`) | 350 | 350 | `grep` |
| Service source / test lines | 297,907 / 153,897 | same | `wc` |
| Id kinds in `ID_PREFIX` | not counted | about 228 | `packages/academorix/domain/src/ids.ts` |
| Agent trees | `.claude/agents` 5, `.opencode` 11 + 12, `.agents/agents` about 49 | `.claude/agents` 5; `.opencode` 11 agents, 14 rules, 12 commands, 7 skills; `.agents/agents` 49 entries, 14 rules, 121 skills | `ls` |

**The stop rule of the brief (F1 cannot resolve types for more than 15% of endpoints): not triggered.** The
extractor already resolves request and response types for 1,805 of 1,843 endpoints. The 38 others are raw or
stream endpoints, which have no typed shape by nature (2.1%). 78 endpoints (4.2%) hold a nested type cut at depth
6 and 43 (2.3%) hold an `any` somewhere. Even if those three groups did not overlap that is 159 endpoints, 8.6%.

Facts found while reading that change an item:

1. **No release tag exists.** The 111 tags are archives and snapshots. F2 ("against the previous release tag")
   needs a baseline: see question Q1.
2. **`.agents/README.md` describes `tools/scripts/agents-sync.mjs`, `pnpm agents:sync` and `pnpm agents:check`,
   and none of the three exists on this branch.** `.claude/rules` does not exist either. F27 builds what that
   README already promises.
3. **`apps/oversight` is not on the integration branch** (it lives on the Oversight session's branch), and
   `apps/docs` exists and has no `AGENTS.md`. F28 covers `docs` too and hands the Oversight text to that session.
4. **Typed ids exist as a weak brand**: `Id<K>` in `ids.ts:462` has optional brand fields ("for Encore
   compatibility"), so any string is accepted where an id is expected. That is why 3,197 `as never` casts exist.
5. **Flags are one table** (`packages/academorix/api/src/flags.ts`, `FlagDefinition` at line 270, `MODULE_FLAGS`
   at line 63) with a free-text `note` and no owner or date.
6. **Field classes exist for audit only**: `packages/figentra/audit/src/classification.ts` classifies by target
   type and by field-name pattern, four classes (`public`, `internal`, `pii`, `special`). No `secret` class, and
   export, erasure and the AI allow-lists each keep their own list.
7. **One Intercom row is in the inventory.** The catalogue leaves it out by rule until the build lane's
   `chore/intercom-out-2026-11-16` removes the code.

## 2. Rules for every item (from the brief, section 5)

- No Stackra dependency of any kind. Field names follow Stackra's where they mean the same thing (`key`,
  `permission`, `risk`, `actors`, `idempotency`, `endpoint`, `tool`).
- Every generator: deterministic, a "generated, do not edit" header, `--check`, a test, output committed.
- Every new check starts report-only. The build lane decides when it blocks.
- AI tools are off unless a row says otherwise, and never return special-category data.
- I never push, merge, open a pull request, run CI or deploy. The build lane ("academorix-legacy-8c") does.
- I do not rewrite another session's screens. Helpers and generated files go beside their code.

**Design choice that follows from six sessions working at once: annotations live in side tables, not inside
shared files.** Risk levels, flag owners and expiry dates, and field classes are new files keyed by the existing
key (permission key, flag key, entity and field name). A report-only check lists a key with no row. So no
session's branch conflicts with mine in `permissions.ts`, `flags.ts` or an `entities.ts`, and a key another
branch adds shows up as one finding, not as a broken merge.

**Pull requests.** I do not open them. Each "PF" group below is a run of commits on my branch that ends at a local
marker branch `pf/<nn>-<name>`. The build lane can open one pull request per group (they stack in order) or one
per wave.

## 3. The items

Size: S under 3 days, M under 2 weeks, L longer or many pull requests. Risk is to the pilot academy.
"Touches" names files of another session. State: todo, doing, built, proven (with the proof), handed.

### 3.1 The catalogue and the checks on it

| Id | What exists today | Adds or changes | Home | Size | Risk | Touches | Proof of done | PR | State |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F1 Action catalogue | `tools/scripts/api-inventory.mjs` (340 lines, TypeScript compiler, `--check`, test) writes `tests/e2e/api/inventory.json`: 1,843 rows with method, path, auth, expose, fields, response schema, source line. No permission, risk, audit or tool. `services/endpoints.json`: 184 hand rows. `CONTRACT_METHODS` in `packages/academorix/api/src/generated/academorix-client.ts` | New `tools/scripts/action-catalogue.mjs` that reuses the inventory walk (the walk moves to `tools/scripts/lib/api-walk.mjs`; `inventory.json` stays byte-identical). One row per endpoint: `key` (`<service>.<endpoint>@1`), `service`, `endpoint { method, path, expose, auth }`, `permission` (literals of `requirePermission` / `can` in the handler, with `permissionSource: literal, helper, none`), `risk` (from F5), `actors`, `idempotency` (`required` or `none`), `audit` (action literals), `resource` and `invalidates` (from `endpoints.json` and `hooks.config.json` where present), `app` (ADR 0047 key, from a side table), `live`, `sensitive`, `tool { name, default: false }`, `input` and `output` (schema refs). Writes `docs/api/actions.json` and `docs/api/actions.schemas.json`. Root scripts `api:catalogue`, `api:catalogue:check`, `api:catalogue:test`. Intercom rows left out | `tools/scripts/` (no package: it reads source, like the inventory) | M | none (a script and committed files) | none | `--check` clean on a fresh checkout; test on a fixture service; `inventory.json` unchanged; a coverage report: share of exposed writes with a resolved permission and audit action | PF-02 | built, `2071bb1f8` |
| F2 API compatibility check | nothing in `tools/`, `ci/` or `.github/` | `tools/scripts/api-compat.mjs`: compares `docs/api/actions.json` at a base (a git ref, or a committed baseline file) with the working tree. Findings: removed endpoint, changed method or path, removed field, retyped field, new required request field, a response field that became optional or nullable, narrowed enum. Root scripts `api:compat`, `api:compat:test`. `docs/api/baseline/` holds the snapshot of each release | `tools/scripts/` | S | none (report-only) | none | test with fixture pairs for every finding kind; a run against the branch base prints zero differences | PF-02 | built, `2071bb1f8`: zero differences since `f2180b7ae` |
| F3 Event catalogue | 34 `events.ts`, 120 topics, 260 subscriptions; `tools/scripts/event-versions.mjs` (108 lines) checks versions; `docs/standards/backend-events.md` is a hand table; webhooks expose 5 event types from 3 topics (`services/platform/webhooks/domain.ts:13`) | `tools/scripts/event-catalogue.mjs`: every `Topic` with owner service, topic name, payload type and `version`, the subscriptions (who, file), and whether a webhook event maps to it. Writes `docs/api/events.json`; `--check`, test. Part b (wave 2, new path): a `webhook` field on a topic's row in a side table makes it a webhook event by declaration, behind the existing webhooks permission | `tools/scripts/` | S (a), M (b) | none (a); low (b) | none | `--check` clean; the count equals 120 topics and 260 subscriptions; a diff report against `backend-events.md` | PF-03 | part a built, `984b3613e` |
| F4 Add-on manifest with a check | ADR 0049 section 1 (field list); `docs/standards/addons.md`; no manifest exists; `assertPlanFeature` has 2 call sites | Manifest type and `defineAddOn()` in `@academorix/domain` (`src/addons/`): the decisions by hand (`id`, `kind`, `entitlementKey`, `minimumPlan`, `meters`, entry points, `onDowngrade`, `onErase`). `tools/scripts/addon-facts.mjs` generates the facts per add-on service (permissions used, topics in and out, tables, file purposes, cache keyspaces) into `docs/api/addons.json`; the check compares facts with what a manifest claims. First manifests: the four existing extras ADR 0049 section 5 names (payroll, live streaming, wearables, e-signatures), as data only | `packages/academorix/domain` + `tools/scripts/` | M | none (new constants, nothing reads them at run time) | none | generator test; `--check`; a test that each manifest's `minimumPlan` equals the price catalogue's | PF-03 | built, see log |
| F5 One risk scale | `ACADEMORIX_PERMISSIONS` (143 keys, `restricted` on 13) in `packages/figentra/iam/src/academorix/permissions.ts`; `AI_PERMISSIONS` with kind read, draft, act and `AI_NEVER` in `packages/academorix/domain/src/ai-permissions.ts:113,223`; `ToolRisk = low, medium, high` in `backend-kit/src/contracts/endpoint.ts:9` | `RiskLevel = L0..L4` and its meaning in `@academorix/domain` (`src/risk.ts`); a side table `packages/figentra/iam/src/academorix/permission-risk.ts` (one level per key); the join rules: read needs L0 or L1, draft up to L2, act L2 with a confirmation, L3 and L4 never a generated tool. The catalogue row carries the level. Tests: every key has a level (report-only finding for a missing one), and a tool flag that disagrees with the level fails | `@academorix/iam`, `@academorix/domain` | S to M | none (data); the policy needs the owner's yes before anything reads it at run time | none (side table) | unit tests; the catalogue shows a level on every row with a permission | PF-04 | built, `2071bb1f8`: 143 of 143 keys |
| F6 Typed public ids | `ID_PREFIX` (about 228 kinds) and the weak `Id<K>` in `packages/academorix/domain/src/ids.ts:5,462`; 3,197 `as never` and 79 `as unknown as` in services | The table stays the single source. Generator `tools/scripts/id-types.mjs` writes `packages/academorix/domain/src/generated/id-types.ts`: a strict brand `PublicId<K>`, one named alias per kind (`AthleteId`, `TenantId` ...), typed `parse` and `is` helpers. Nothing is switched to the strict brand in wave 1. Baseline file `policy/cast-baseline.json` with the counts per workspace and a check that reports a rise | `@academorix/domain` + `tools/scripts/` + `policy/` | S | none (new types, unused until wave 3) | none | generator test and `--check`; the cast check passes at the baseline and fails on a fixture with one more cast | PF-04 | built, `908d924e0` (subpath `@academorix/domain/ids`) |
| F7 Field classification | `packages/figentra/audit/src/classification.ts` (target floors and name patterns, 4 classes); 40 `erasure.ts`, 7 `member-erasure.ts`, 4 `account-export.ts`; AI allow-lists in `services/insights/assistant` | Wave 1, data and report only: a side file `field-classes.ts` per service beside `entities.ts` (entity, field, class: `public`, `internal`, `personal`, `special`, `secret`), collected by `tools/scripts/field-classes.mjs` into `docs/privacy/field-classes.json`; a report-only check lists (a) entity fields with no class, (b) a class that disagrees with today's audit masking, (c) personal fields no export covers, (d) personal fields no erasure touches, (e) a special or secret field on an AI allow-list. Wave 3: the table drives the four behaviours, each behind the owner's yes | per service + `tools/scripts/` | L (350 entities; filled service by service) | none in wave 1; high in wave 3 (privacy) | none in wave 1 | generator test, `--check`; the report with counts per service; wave 3: the isolation, erasure and export tests of each service unchanged and green | PF-04, then one per service | built, see log |
| F8 Flag owner and expiry | `FlagDefinition` and the flag table in `packages/academorix/api/src/flags.ts:270`; `MODULE_FLAGS` at `:63`; free-text `note` only | Side table `packages/academorix/api/src/flags.meta.ts`: per flag key an `owner` (a lane or role, never a person's name), `expires` (date) or `permanent: true` with a reason, and `removal` (the task row that removes it). `tools/scripts/flag-expiry.mjs` lists flags with no row and flags past their date | `@academorix/api` + `tools/scripts/` | S | none | none (side table; `flags.ts` is not edited) | unit test with a fixed clock; the check prints today's list | PF-04 | built, `908d924e0` |
| F9 One findings format | each script prints its own text (`check-package-shape`, `event-versions`, `guard-queries`, `endpoint-registry`, `ci/scripts/*`) | `tools/scripts/lib/findings.mjs`: `{ check, rule, severity: error or warn or info, path, line, message, fix, fixable, blocking: false }`, a text printer and `--format json`; `tools/scripts/repo-check.mjs` runs every registered check and prints one list (root script `repo:check`). New checks use it from the start; the existing scripts get a `--format json` adapter without changing their text output or exit codes | `tools/scripts/lib/` | S | none | none | test of the format and the runner; the existing scripts' own tests still pass | PF-02 | built, `2071bb1f8` |

### 3.2 Scaffolds and generators

| Id | What exists today | Adds or changes | Home | Size | Risk | Touches | Proof of done | PR | State |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F10 `new-service` scaffold | `tools/scripts/new-package.mjs` (132 lines) for packages only; stubs by hand in 28 to 44 services (`db`, `orm`, `cache`, `encore.service`, `audit-publish`, `support-recorder`, `demo-purge`, `erasure`) | `tools/scripts/new-service.mjs <group>/<name>`: the eight stubs, `events.ts`, `field-classes.ts`, test shells (`isolation.test.ts` with the suite of F21 once it exists, `migrations.test.ts`, `erasure.test.ts`), `AGENTS.md` with the PII table, `README.md`. `--check` compares every service's stubs with the template and reports drift | `tools/scripts/` + `tools/scripts/templates/service/` | S to M | none (used by nothing until a new service) | none | test: scaffold into a temp folder, typecheck the result, `--check` reports nothing for it; the drift report for the 44 services | PF-05 | todo |
| F11 `new-endpoint` scaffold | none | `tools/scripts/new-endpoint.mjs <service> <name> --method --path --permission ...`: the declaration (F13 form), the handler stub, a test, the catalogue row (by regenerating), the hook entry in `hooks.config.json`, i18n keys for the error codes. Before F13 lands it writes today's hand form | `tools/scripts/` | S | none | none | test on a scaffolded service; the catalogue `--check` is clean after a run | PF-05 | todo |
| F12 Boundary and shape checks, report-only | root scripts `boundaries` (`turbo boundaries`, tags in `turbo.json:12`) and `structure:check` (`check-package-shape.mjs`); no workflow runs them | `tools/scripts/boundaries.mjs`: (a) core never imports an add-on (from the manifests of F4), (b) an add-on imports only public contracts, (c) one add-on never imports another, (d) no package imports `services/` or `apps/`, (e) `packages/figentra/*` imports no product package. Findings format. Registered in `repo:check`. The CI line is written and handed to the build lane, not added by me | `tools/scripts/` | S | none | none | test with fixture trees for each rule; today's report with counts | PF-05 | built, tests pending the check lane, see log |
| F13 `defineEndpoint` finished, and `run(declaration, req)` | `packages/figentra/backend-kit/src/core/endpoint.ts` (148 lines) and `src/contracts/endpoint.ts` (54), 0 uses; `guard` in `services/lib/errors.ts`; `tenantCaller`, `requirePermission` in `authz.ts`; `idempotent` in `idempotency.ts`; `recordAudit` in `audit.ts`; `assertPlanFeature` in `plan-limits.ts` | Options added: `app`, `risk`, `actors`, `live`, `idempotency` (Stackra's word, beside the boolean), `tool { name, default: false, fields }`. `services/lib/endpoint/run.ts`: caller, tenant, permission (before idempotency), the ADR 0047 gate when `app` is named, idempotency, `withTenant`, the handler, audit and live announce staged, typed failure to `APIError`. The gate is a small server helper `assertApp(key)` beside `assertPlanFeature` that answers from the plan today and has the seams for purchase, trial and operator grant. Existing endpoints untouched | `@academorix/backend-kit`, `services/lib/endpoint/` | M | low (new path only) | none | unit tests of the order (a replay never skips the permission check; a refused app never reaches idempotency); one scaffolded sample service passes its isolation test through `run`; the Encore parser accepts it (`encore check` or the test run, when the machine allows) | PF-08 | todo |
| F14 `api.ts` generator | none | `tools/scripts/gen-service-api.mjs <service>`: reads the declarations of a service and writes the literal `api()` lines (three per endpoint) into `api.gen.ts`, with `--check` | `tools/scripts/` | S to M | low (new services only) | none | generator test; byte-identical output on a second run; the sample service's inventory rows match its declarations | PF-08 | todo |
| F15 Finish the generated hooks | `tools/scripts/hooks-generator.mjs` (1,117 lines), `packages/academorix/api/hooks.config.json` (30 domains), 189 generated and 928 hand hooks in 95 files under `src/react/` | The generator reads resource and invalidations from the catalogue; one domain per pull request: the hand file becomes a re-export with identical names, compositions stay in `react/custom/` | `@academorix/api` | L | medium-low (names stay; a wrong invalidation is wrong everywhere) | **every app session imports these hooks.** Names and signatures do not change; each domain is agreed with the build lane first | per domain: F2 shows zero wire differences, `gen:hooks:check`, typecheck and tests of console, mobile and every app that imports the domain | PF-15.x | todo |
| F16 One schema source for the contract | 77 contract part files (21,189 lines), route tables (13,516 lines), `gen-contract.mjs` (536 lines) | Contract parts, route entries and wire types generated from the catalogue plus the id table and a table of closed unions; one domain per pull request, after its hooks moved | `@academorix/api` | L | high (branded ids, 1,107 methods, many consumers) | every app session, as F15 | per domain: F2 zero differences, `gen:contract:check`, the `.fit.ts` checks, typecheck and tests of every consumer | PF-16.x | todo |
| F17 Response shapes written once | 1,102 `*Wire` types; 715 have a same-named twin in `@academorix/api` or `@academorix/domain` | First a proof on one service (facilities) that Encore's parser accepts the narrowed types from a workspace package in an endpoint signature. Only if it does: remove the twins service by service | services + `@academorix/api` | L | medium | none beyond F16 | the proof: the generated client and the inventory for facilities are identical before and after | PF-17 | todo |
| F18 Tool table from the catalogue | 28 hand tools in `services/insights/assistant/agent/tools/` (closed list in `names.ts`), `MCP_TOOLS` (5) in `mcp.ts:114`, `AI_TOOL_PERMISSION` in `ai-permissions.ts:233` | `services/insights/assistant/agent/tools/generated.ts` built from rows with `tool.default: true` (none at first): name, description, input schema from the catalogue, field allow-list for the output, hints from `toolHints` (F31), permission and risk from the row. A denylist test: no row of `care/medical`, `care/safety` safeguarding, `comms/messaging`, pickup people, or any `sensitive` row can declare a tool, and no allow-list names a special or secret field (F7). Behind a new flag `ai.tools.generated`, off everywhere. The privacy-heavy hand tools stay | assistant service + `tools/scripts/` | M to L | medium to high (privacy); none while off | none | the denylist test; the eval gate (F29) covers every generated tool; with the flag off `tools/list` is byte-identical to today | PF-11 | todo |
| F19 `defineResource` for console lists | `apps/console/src/components/dashboard/crud/` (`resource-table.tsx` 1,348 lines, 62 users; `ResourceForm` 0 users) | A typed `defineResource` fed by a catalogue row and its input schema (columns, filters, form fields), as a new helper beside the kit, used by no page until the console session picks it up | `apps/console` (new files only) or `@academorix/api/react` | M | none while unused | **console revamp session (closed for now)**: handed with the tool ready | unit tests; one sample resource rendered in a test | PF-12 | todo |
| F20 One input schema per write | `@academorix/forms` (`defineForm`, zod, 7 schemas); 1,282 hand `coded.invalidArgument` checks | For new endpoints only: the declaration (F13) takes an `input` schema from `@academorix/forms`; `run` validates with it and maps field errors to the stable codes; the form reads the same schema. `new-endpoint` writes it | `@academorix/forms`, `services/lib/endpoint/` | S (the path), ongoing | low | none | unit test: one schema refuses the same input on the server and in the form | PF-08 | todo |

### 3.3 Shared code

| Id | What exists today | Adds or changes | Home | Size | Risk | Touches | Proof of done | PR | State |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F21 Shared test kits | `services/lib/testing.ts` (3 exports); 39 `isolation.test.ts` (8,836 lines), 40 `migrations.test.ts`, 40 `erasure.test.ts` | `services/lib/testing/`: `tenantIsolationSuite`, `migrationsSuite`, `erasureSuite`. Wave 2 adds them and converts nothing; conversion is one service per pull request in wave 3, lowest risk first | `services/lib/testing/` | M | low to medium (CI stability) | none | the suites pass on one service next to its old file, same assertions counted; then the old file is removed in that service's own pull request | PF-09 | built, tests pending the check lane, see log |
| F22 Shared helpers | cursor code in 12 files; `rememberTenant` 8 copies; `type Caller` 47; `type Em` 7; the notify hand-off written out (`care/documents/api.ts:82`); 345 raw `APIError.*` | `services/lib/paging.ts`, `caller.ts` (types), `remember-tenant.ts`, `notify-handoff.ts`, each with tests; used by new code. Wave 3: the copies are replaced service by service, and the 345 `APIError.*` become `coded.*` (error text changes, so each service is its own pull request) | `services/lib/` | S, then spread | none (helpers); medium (error change) | none | unit tests; wave 3: F2 zero differences and the error-code coverage tests | PF-09, then per service | built, tests pending the check lane, see log |
| F23 One mutation helper per app | console: 198 `notify.danger` sites, 128 `try / mutateAsync` blocks; mobile: 144 `useToast()`, `Haptics` in 191 files | A pure core in `@academorix/api` (`src/react/run-mutation.ts`: turns an `ApiError` into a message, `aborted` into "reload") and two thin app helpers: `apps/console/src/lib/run-mutation.ts` (`runMutation(t, fn, { success, failure })`) and `apps/mobile/lib/run-mutation.ts` (haptic and toast). Helper and tests only | `@academorix/api`, `apps/console`, `apps/mobile` (new files) | S | none while unused | **console and mobile revamp sessions (both closed for now)**: the screens are theirs to convert | unit tests of the three files; the apps' typecheck | PF-12 | todo |
| F24 Agent actor kind | `AuthData` in `services/lib/auth-data.ts:25` (`method`, no actor kind); the audit record's actor in `packages/figentra/audit/src/event.ts`; an AI call is told apart only by the tool's audit line | `ActorKind = user, agent, service, system, job` in `@academorix/domain`; an optional `actor: { kind, onBehalfOf, tool }` on `AuthData` set only by the assistant's own server-side call path (never from a request header or body); an optional `actorKind` on the audit record and a nullable column in a new audit migration; old rows read as `user` | `services/lib`, `@academorix/audit`, `services/platform/audit` | M | **high: sign-in data, the audit record, a migration** | none | tests: a client cannot set the kind; an agent write is audited with kind `agent` and the member as `onBehalfOf`; isolation tests of audit unchanged; F2 zero differences | PF-10 | todo |
| F25 Split `@academorix/domain` by folder | 179 entries at the top of `src/` (84 source files, 24 folders); ADR 0048 section 5 | Files move into folders by script (`tools/scripts/codemods/move.mjs`); `@academorix/domain` keeps re-exporting every name; folder notes (F28) follow the files | `@academorix/domain` | M to L | medium (1,463 importers; bundles) | every session imports the package; the public names do not change | typecheck and tests of every workspace, an identical generated client, an unchanged inventory, the console bundle budget | PF-25 | todo |
| F26 Existing writes onto `run` | 732 exposed writes by hand; about 180 callbacks authorise inside `idempotent()` (`services/lib/idempotency.ts`, `tools/scripts/idem-sweep.mjs`) | Facilities first (29 endpoints) as the proof, by hand. Then a codemod (`tools/scripts/codemods/to-run.mjs`), one service per pull request; money, safety and identity last | services | L | medium to high | family billing branch (`feat/billing-day1-2026-11-14`) for commerce: agreed first | per service: F2 zero wire differences, the service's whole test folder, the isolation test, the generated client identical | PF-26.x | todo |

### 3.4 For agents and people

| Id | What exists today | Adds or changes | Home | Size | Risk | Touches | Proof of done | PR | State |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F27 One source for agent rules | `.agents/` (rules 14, agents 49, skills 121) is called the source by its README; `.claude/agents` (5 files), `.opencode/agent` (11), `.opencode/rules` (14) are kept by hand; the sync tool the README names does not exist | `tools/scripts/agents-sync.mjs` in the document format of Stackra's `skills` and `renderers` (neutral front matter `always`, `applies_to`, `manual`; a provenance line on every rendered file): renders rules and agents into `.claude`, `.opencode` and the root pointers; `--check` fails on a hand-edited projection; root scripts `agents:sync`, `agents:check`. The five agents that exist twice get one source. Idea and format only: no Stackra code is imported | `tools/scripts/` | S to M | low (agent configuration, no product code) | every session reads these files: the first sync must leave the text each agent sees unchanged, and the build lane is told before it lands | renderer tests; `--check` clean; a diff showing the rendered agents equal today's five `.claude/agents` files in content | PF-06 | built, tests pending the check lane, see log |
| F28 Agent documents | `AGENTS.md` in 44 of 44 services and the packages; apps: only `apps/operator`; `packages/academorix/domain/AGENTS.md` only at the package root; `llms.txt` only for the marketing site | `AGENTS.md` for `console`, `mobile`, `web`, `studio`, `sites`, `pitch`, `docs`, a refreshed `operator`, and the text for `oversight` handed to its session; folder notes in `@academorix/domain`; `docs/api/services.md` (the service and endpoint map, generated from the catalogue, `--check`); root `llms.txt`; root `STATE.md` in Stackra's form ("proven by a real run", "not proven", each line with its evidence), holding the four tests of Decision 5.3 for the look at Stackra on 15 Dec 2026 | apps, `@academorix/domain`, repo root, `docs/api/` | S to M | none (documents) | new `AGENTS.md` files sit in other sessions' app folders: text only, sent to each session to correct | the map's `--check`; every app has the file; each owning session, where open, has seen its text | PF-06 | built, tests pending the check lane, see log |
| F29 Eval coverage gate | 66 cases in 15 files, `evals/harness.ts`, `evals.test.ts`, `live.ts`, `pnpm evals` (`services/package.json`); cases are not tied to the tool list | `services/insights/assistant/evals/coverage.test.ts`: fails when one of the 28 agent tools, the 5 MCP tools, an `AI_NEVER` action or a UI action (`ui-actions.ts`) has no case; the missing cases are written so the gate starts green; the live run described as a nightly job with a budget (the workflow text is handed to the build lane) | assistant service | S to M | none (tests only) | none | the coverage test fails on a fixture with a tool removed from the cases and passes at head | PF-07 | todo |
| F30 Report-only measures | none | `tools/scripts/measure.mjs`: handler size and ceremony (the study's heuristics made repeatable), cast counts (shares the baseline of F6), a duplication baseline (same normalised lines in files of one kind). Writes `docs/api/measures.json`; findings format; never blocks | `tools/scripts/` | S | none | none | test on fixtures; the numbers above reproduced | PF-05 | built, `984b3613e` |
| F31 Small copies with a NOTICE line | `packages/academorix/brand/tokens.css` says it was rendered by an older `@stackra/tokens`; `toolHints` is 20 lines in `stackra/core/packages/developer/gen/src/core/functions/tool-hints.function.ts` at `93d63bb6b` | `toolHints` copied into `@academorix/backend-kit` (`src/core/tool-hints.ts`) with its test; the `tokens` rules the 13 Nov document names (the HeroUI radius role rules and the glass fallbacks) copied into `@academorix/theming`; a `NOTICE` in each receiving package naming the source path, commit and MIT licence | `@academorix/backend-kit`, `@academorix/theming` | S | none (`toolHints` unused until F18); the token rules are read by nobody until the brand package asks | the brand package belongs to the design side: the token copy adds a file and changes no token | unit tests; the NOTICE lines | PF-06 | partial, see log |
| F32 Records | ADRs 0001 to 0049; no number from 0050 is used on any local branch; `docs/standards/package.md` (stale table), `repository.md`, `backend-events.md`, `modules.md`; `README.md:141` ("Money will be a double-entry ledger") | ADRs 0050 to 0055 with the titles and "supersedes" lines of Decision 5.5; the two changes to ADR 0048 (Study 5.2) recorded in 0051; the "endpoint declaration" section in `modules.md`; the standards edits and the README sentence; `docs/adr/README.md` index. See Q4 and Q5 for two wordings that the owner's "all" changes | `docs/` | S | none (documents) | 0055 names the Intercom files: matched to the build lane's `chore/intercom-out-2026-11-16` | the six files exist, each names what it supersedes, no record deleted; format check passes | PF-01 | built, `0a942e434` |

## 4. Order

**Wave 1, changes no behaviour.** In this order, because each feeds the next:

1. PF-02: F9, F1, F2 (the findings format, the catalogue, the compatibility check).
2. PF-01: F32 (documents; written by me between the others, no machine load).
3. PF-04: F5, F6, F8, then F7's table format and report with the first services filled.
4. PF-03: F3 part a, F4.
5. PF-05: F10, F11, F12, F30.
6. PF-06: F27, F28, F31.
7. PF-07: F29.

After wave 1 no handler, no screen and no wire shape has changed. Proof for the wave: `inventory.json` and the
generated client are byte-identical to the base, and `git diff --stat` touches no `api*.ts` of a service and no
screen.

**Wave 2, new paths only.** PF-08 (F13, F14, F20), PF-09 (F21, F22 helpers), PF-10 (F24), PF-11 (F18, switched
off), PF-12 (F23, F19), and F3 part b. F10, F11 and F13 come first: Shop and Operations are to be born on them
(Q3).

**Wave 3, converting what exists.** F15, then F16, F17, F26, F7 driving behaviour, F22's error change, F25. One
domain or one service per pull request, each proven by F2 showing zero wire differences and by the typecheck and
tests of every app that uses it.

**How I work.** At most two agents at once (Sonnet 5.5, high effort), after `sysctl vm.swapusage` and
`memory_pressure`. At 16 Nov, 11:00 the Mac had 6.3 of 7.2 GB of swap in use, so wave 1 starts with one agent or
none: most of wave 1 is small scripts. No Encore server and no full test run while swap is that high; node tests
of the scripts themselves are light. Every pull-request-sized group gets a `platform-reviewer` pass before it is
handed over.

## 5. Questions I could not answer

| # | Question | For | What I do meanwhile |
| --- | --- | --- | --- |
| Q1 | F2 compares with "the previous release tag" and no release tag exists. Which commit is the build that testers have on their phones, and will releases be tagged (`release/<date>` or `v<n>`)? | build lane | The check takes `--base <ref>` or a committed baseline file; I commit the baseline of the integrate head so the first report is "zero differences since `f2180b7ae`" |
| Q2 | CI lines for the new report-only checks (`repo:check`, `api:catalogue:check`, `api:compat`, `agents:check`): I write them and do not add them | build lane | Handed as text with each group |
| Q3 | Who builds Shop and Operations, and when? F10, F11 and F13 must be ready before | build lane | PF-05 and PF-08 are ordered early |
| Q4 | ADR 0050 in Decision 5.5 says "`defineEndpoint()` and compose are withdrawn". The brief (F13) finishes `defineEndpoint` for new code, as the third study reconciles: extract for old code, declare for new. My wording: compose and the hand registry are withdrawn; the catalogue is extracted from code; `defineEndpoint` with `run` is the form for new endpoints | design lane, then owner | I write 0050 with that wording and mark the sentence |
| Q5 | ADR 0051 in Decision 5.5 says "the domain split is deferred" and replaces ADR 0048. The owner's "all" puts the split (F25) in wave 3, and the third study keeps 0048 with two changes. My wording: 0051 supersedes 0010's decisions 2, 3, 6 and amends 0048 (the EntityManager as the port; the endpoint declaration); the split is scheduled, not deferred | design lane, then owner | as Q4 |
| Q6 | Status of the new records. The decision study's complaint is that "Proposed" hides what is decided. I write "Accepted for path A (owner, 16 Nov 2026, relayed by the design lane)" and keep the built state in `STATE.md` | owner | as written, marked for his confirmation |
| Q7 | Was `tools/scripts/agents-sync.mjs` lost or never built? `.agents/README.md` describes it | build lane | I build it to that README |
| Q8 | The console and mobile revamp sessions are closed. F19 and F23 put new files in their folders, and F28 an `AGENTS.md` | build lane | New files only, listed here; their branches (`claude/console-revamp-5e9f89`, the mobile revamp branch) are not touched |
| Q9 | F24 changes `AuthData` and adds an audit migration. Is there an audit migration in flight on another branch whose number I would collide with? | build lane | I ask before writing the migration |
| Q10 | `apps/oversight` is not on the integrate branch | Oversight session | Its `AGENTS.md` text is sent to it |

## 6. The studies' open questions for the owner, with my recommended answer

"Answered" means his words of 16 Nov settle it; the others wait for him and none blocks wave 1.

### From the first study (`STACKRA-LEARNINGS`, section 9)

| # | Question | Recommended answer | State |
| --- | --- | --- | --- |
| L1 | After 30 Nov: "Stackra gen owns Encore" (the rewrite) or hand-written Encore with local generators? | Hand-written Encore with local generators (path A). Look again on 15 Dec 2026 against the four tests of Decision 5.3 | Path A is being built on his word; B and C stay his to choose |
| L2 | May tooling-only changes land during the freeze? | Yes | Answered: the freeze by pilot is gone ("all day 1"), and the build lane has "Continue, gate later" |
| L3 | AI tool policy: off by default with a field allow-list per tool? Which writes may an agent propose? Who approves the highest-risk writes? | Off by default, allow-list per tool, never for medical, safeguarding, messaging or pickup people. An agent may propose only L2 writes, each behind today's single-use confirmation. L3 and L4 never as a generated tool; if ever, a named approver: the owner role for permissions and ownership, finance for money | Open. Needed before F18 is switched on, not before it is built |
| L4 | Risk scale: Stackra's L0 to L4, or read, draft, act with our own words? | L0 to L4 on permissions (so a later move stays mechanical), joined to read, draft, act: both, one table | Open. F5 is built as data; nothing reads it at run time before his yes |
| L5 | Should the compatibility check block merges or only report? | Report only until the first release is tagged and a baseline exists, then block changes to exposed endpoints the mobile app uses | Open. The build lane decides the timing by the brief |
| L6 | `packages/figentra/*` were to move to a shared home, "Academorix last". Still the plan? | No move now. They stay local until a Stackra test of Decision 5.3 is met (record 0052) | Open |
| L7 | Intercom: when do the support chats switch to Chatwoot? | Before Oryx goes live, in the build lane's branch | Answered ("remove Intercom"); the build lane has it |
| L8 | The ADR 0047 to 0049 branch has no remote ref. Enough that it is merged into integrate? | Yes, enough | Open, small |

### From the second study (`STACKRA-DECISION`)

It has no section of questions. What it leaves to the owner:

| # | Item | Recommended answer | State |
| --- | --- | --- | --- |
| D1 | Records 0050 to 0055 supersede 0010, 0018, 0019, 0026, 0048, parts of 0047 and 0049, and decision 4 of 0007 | Accept them, with the two wordings of Q4 and Q5 | Open: written as F32, he confirms |
| D2 | The other records still "Proposed" (0002, 0009, 0011, 0012, 0015, 0020 to 0024, 0027, 0033, 0035, 0039, 0041, 0042, 0044 to 0046) | One separate sweep after launch: each marked accepted as built, superseded, or dropped | Open, not in this work |
| D3 | The four tests that would change the answer to B, on 15 Dec 2026 | Keep the date. The tests are written into `STATE.md` (F28) | Open, his to run |

### From the third study (`STACKRA-STUDY`, section 9)

| # | Question | Recommended answer | State |
| --- | --- | --- | --- |
| S1 | Is Academorix meant to move onto Stackra one day? | No decision now. We use Stackra's field names so a later move is mechanical | Open |
| S2 | ADR 0048: may a use-case take the tenant-bound EntityManager in place of repository ports? | Yes | Open: written into record 0051 |
| S3 | Use-cases in a package, or in a `modules/` folder inside the service? | Contracts and pure rules in packages. For use-cases decide after the first service on `run` (facilities, F26) shows which is simpler | Open |
| S4 | Who writes the `api.ts` generator: wait for `figentra encore compose`, or a script here? | A script here (F14). Hand it to compose if compose ships | Answered by "all gen stuff we need to do" |
| S5 | AI tools off unless an endpoint declares one, and never for medical, safeguarding or messaging? | Yes to both | Open, same as L3 |
| S6 | MCP beyond family billing (coach and owner read tools)? | Build the table (F18), keep it off. Switch on after the AI addendum is signed, read tools first, behind the persona flags | Open: the scope moved into launch ("the Assistant can do what Ops can do"), the switch stays his |
| S7 | One source for agent rules before the pilot? | Yes | Answered by "all" (F27) |
| S8 | May the report-only checks run in CI as non-blocking? | Yes | Open: the build lane decides when |

## 7. Owner items, in one place

Kept current. Each is built and proven with its switch off, then waits for him.

| # | Item | What he decides | Needs first |
| --- | --- | --- | --- |
| O1 | F18 tool table switched on (`ai.tools.generated`) | Which rows become tools, per persona | A privacy review; L3 and S5 above; the AI addendum |
| O2 | F7 field classes driving audit masking, export, erasure and the AI allow-lists | Yes or no for each of the four | A privacy review of the table, service by service |
| O3 | F5 risk policy | L4 above; who approves L3 and L4 | nothing |
| O4 | Records 0050 to 0055 | Accept, with the two wordings (Q4, Q5) and the status line (Q6) | nothing |
| O5 | When the compatibility check and the other new checks block | Report-only until he or the build lane says | a release tag (Q1) |
| O6 | Path B or C | His alone; revisit 15 Dec 2026 | the four tests in `STATE.md` |

## 8. Log

- 16 Nov, morning: brief, three studies, owner answers and the named repository files read; numbers measured again
  at `f2180b7ae`; this plan written. Nothing built yet. No agent, server, build or test was run.
- 16 Nov, evening: wave 1 base built and committed on `claude/platform-foundations-c7c5a4`:
  `2071bb1f8` F9 F1 F2 F5, `984b3613e` F3a F30, `908d924e0` F6 F8, `0a942e434` F32, `694a16cf9` the
  script registration. Local markers `pf/02-catalogue`, `pf/03-events-measures`, `pf/04-risk-ids-flags`,
  `pf/01-records`. Proof: 97 script tests pass; `pnpm repo:check` runs 11 checks, 0 blocking; the
  catalogue, events, measures, id types and cast baseline `--check` clean; `api-compat` zero
  differences since `f2180b7ae`; tsc of domain, iam, api clean; iam `permission-risk.test.ts` 5 pass.
  Two agents (Sonnet 5.5, high) built F3/F30 and F6/F8; I reviewed and wired them.
- 16 Nov, evening: the owner asked for one workflow for all waves. It runs the rest of wave 1, wave 2
  and the parts of wave 3 that need no other session's agreement or owner yes, two agents at a time,
  each item reviewed by `platform-reviewer` and committed by a single commit step. Left out and listed
  as blocked: F15 per-domain hook conversions and F16 (each domain agreed with the app sessions
  first), F25 (moves every domain file other branches edit: the build lane picks the moment), F7
  driving behaviour and F18 switched on (owner yes after a privacy review), F26 for money, care,
  identity and tenancy services (last, one per pull request).

- 16 Nov, evening: F4 add-on manifest built: `defineAddOn()` and three data-only manifests (payroll, live
  streaming, wearables; none for e-signatures, D13), `addon-facts.mjs` into `docs/api/addons.json`, report-only
  check `addon-manifest`, wearables mapped in `service-apps.json` (19 action rows now carry app "wearables").
  Proof: 18 script tests, 13 vitest, domain tsc clean, both `--check` clean. The check reports 12
  `core-imports-add-on` warnings, all wearables (core imports `../wearables/events`): build lane to fix or
  accept. Owner item: ADR 0049 open question 4 (read-only days after downgrade), three values "undecided".
- 16 Nov, evening: F7 wave 1 built: `FieldClass` and `defineFieldClasses` in the audit package, side files `field-classes.ts` for academy/facilities, academy/attendance, care/medical, comms/messaging, `field-classes.mjs` into `docs/privacy/field-classes.json`, report-only check `field-classes` (rules a to e). Proof: 13 script tests, audit 28 vitest, audit and backend tsc clean, `--check` clean; 4 of 39 services and 285 of 3883 fields classed, 87 findings (0 error, 2 warn, 85 info). Open: the audit rule `/injur\w*/` masks `injuryId` foreign keys (2 warns). Owner item O2: privacy review of the table before wave 3.
- 16 Nov, 20:21: F24 made prepare-only (type and joint proposal) because the sign-in-by-realm branch
  (`claude/signin-realms-48f164`, ADR 0057) changes the same AuthData and audit files; recommendation:
  realms lands first, F24 on top, the build lane decides. The workflow was stopped after F4 and F7 on the
  owner's hand-over request (the build lane moves to an EC2 box). Head `e7c265eeb`: 128 script tests pass,
  14 checks, 0 blocking, zero wire differences. Hand-over: `.claude/worktrees/handover/platform-foundations.md`
  (main checkout), with the workflow script beside it to start the rest of the waves on the box.
- 17 Nov, on the box: F31 partial. Part 2 built: `packages/figentra/theming/src/core/role-rules.ts` (`radiusRoleRules`, `selectionControlRules`, `structureRules`, `materialFallbacks`, `renderRoleRules`; nothing imports it) and `packages/figentra/theming/NOTICE`. Stackra's tokens source is not on the box, so the selector lists come from our own table in `docs/plans/radius-and-field-unification.md` 3.2 (HeroUI 3.2.6) and the glass hook `[data-material="glass"]` is new; the NOTICE says so. Part 1 (`toolHints` into backend-kit) not done: the Stackra source file and LICENSE are not under `/work/reference/stackra`. Commands: theming `tsc --noEmit` clean, oxfmt and oxlint clean on both TS files, `repo-check --limit=2` 0 blocking, `action-catalogue --check` up to date, `api-compat` zero wire differences. Tests written, not run (box rule): `packages/figentra/theming/test/role-rules.test.ts`, 10 cases. Open: R1-01 must check selectors against HeroUI 3.2.6 and Pro; confirm theming vitest config includes `test/*.test.ts`. Owner items: copy `tool-hints.function.ts` (commit 93d63bb6b), the Stackra LICENSE and commit hash, and optionally `render-web-css.function.ts` into `/work/reference/stackra`; the @stackra/tokens MIT licence is unconfirmed in the NOTICE.
- 17 Nov, on the box: F12 built, report-only. `tools/scripts/boundaries.mjs` reads imports with the TypeScript parser and has five rules, none blocking: core-imports-add-on (warn), add-on-reaches-in (warn), add-on-imports-add-on (warn), package-imports-app (warn), figentra-imports-product (info). Add-ons are the manifest services with `shared: false`; importing another service's `events` file is the topic route and is allowed for rule (b). Adapter `tools/scripts/checks/boundaries.mjs` registered in `repo:check` (id `boundaries`); scripts `boundaries:check` and `boundaries:check:test` added (root `boundaries` stays `turbo boundaries`). Today: 49 findings (0 error, 13 warn, 36 info), 0 blocking: (a) 12, (b) 0, (c) 0, (d) 1 (`packages/figentra/theming/test/status-contrast.test.ts` imports console status tokens), (e) 36. Commands run: `node tools/scripts/repo-check.mjs --limit=2` (647 findings, 0 blocking), `action-catalogue.mjs --check` (up to date), `api-compat.mjs` (zero wire differences). Tests written, not run (box rule): `tools/scripts/boundaries.test.mjs`, 9 cases, added to `repo:check:test`. Open points: rule (a) overlaps the regex rule in `addon-manifest`, the build lane may drop the old one; whether an `events` import of an add-on by core is a breach of ADR 0049 is the build lane's call. `docs/api/measures.json` shows stale in the report; not caused by F12. For the build lane: add a non-blocking CI step `pnpm repo:check --format json > repo-check.json` with `continue-on-error: true` and upload the file; no `--strict` until the owner agrees a rule may block. No owner items.
- 17 Nov, on the box: F27 built, tests pending the check lane. `tools/scripts/agents-sync.mjs` (sync, `--check`, `--list`, `--prune`, `--assistant=`), the repo check `tools/scripts/checks/agents-sync.mjs` (id `agents-sync`, report-only) and 21 node:test cases in `tools/scripts/agents-sync.test.mjs` (written, not run: box rule). Five agents (console-builder, mobile-builder, platform-reviewer, service-builder, test-engineer) have one source each in `.agents/agents/`; the renderer writes `.claude/agents/*.md` and `.opencode/agent/*.md` with one provenance comment line after the front matter and no other text change (`git diff --stat` on the ten files: 10 insertions, 0 deletions). A hand edit made `--check` exit 1 and restoring it made it exit 0. The old text of three agents is kept in `.agents/agents/legacy/` (delete only with the owner's word). Rule renderers for Claude Code, Kiro and Cursor are built but no `.claude/rules`, `.kiro/steering` or `.cursor/rules` exists, so no rule is projected; 9 of the 14 rules have no neutral title or description (info only). Wired: `agents:sync`, `agents:check`, `agents:sync:test` scripts, test file in `repo:check:test`, `agents-sync` in CHECKS. Commands run: `agents-sync --check` clean, `repo-check --limit=2` 0 blocking, `action-catalogue --check` up to date, `api-compat` zero wire differences, oxfmt and oxlint on the three scripts. Open: `agents:check` is not in `pnpm verify` until every lane has confirmed; the Cursor `globs:` dialect is unverified; every lane must edit `.agents/agents/<name>.md`, not the rendered files, and lanes with local edits to those ten files will conflict on the provenance line. `repo-check` reports `docs/api/measures.json` stale: caused by another item, not regenerated here. Owner items: none.
- 17 Nov, on the box: F28 built, tests pending the check lane. `AGENTS.md` added for apps/console, mobile, web, sites, docs, studio and pitch (48 to 52 lines each) and apps/operator/AGENTS.md refreshed (run and verify, root-rule pointers, ownership; one PII row added for the AI feedback screen, nothing else changed). 26 folder notes (`README.md`) in `packages/academorix/domain/src`. `tools/scripts/services-map.mjs` writes `docs/api/services.md` (44 services, 1842 endpoints) from `docs/api/actions.json` and `docs/api/events.json`, deterministic with `--check`. Root `llms.txt` and root `STATE.md` (proven by a real run, not proven, the four tests of Decision 5.3 for 15 Dec 2026 with how to check each). Wired: `api:services`, `api:services:check`, `api:services:test` scripts; test file in `repo:check:test`; no repo-check adapter, no barrel, no formatter ignore (all .md already ignored). Commands run: `services-map --check` up to date, oxfmt and oxlint on the two scripts, `repo-check --limit=2` 0 blocking, `action-catalogue --check` up to date, `api-compat` zero wire differences. Tests written, not run (box rule): `tools/scripts/services-map.test.mjs`, 4 cases. Open: `docs/api/measures.json` stale, caused by other sessions' changes under services/, not regenerated here; re-run `pnpm api:services` whenever the catalogues are regenerated. Owner items: confirm ownership lines (studio with the landing lane; docs and pitch through the build lane); the Oversight text (in the F28 report) goes to the Oversight session to place in apps/oversight/AGENTS.md; each owning lane reads its new AGENTS.md; the four tests in STATE.md are his to run.
- 17 Nov, on the box: F21+F22 built, tests pending the check lane. F21: `services/lib/testing/` (`tenantIsolationSuite`, `migrationsSuite`, `erasureSuite`, `tables.ts`, `kit.test.ts`) and, as the pilot, `services/academy/facilities/{isolation,migrations,erasure}.suite.test.ts` next to the old files (nothing converted or removed; no `index.ts`, so `../lib/testing` still resolves to `testing.ts`). F22: `services/lib/paging.ts` (keeps the `{k, id}` base64url cursor), `caller.ts`, `remember-tenant.ts`, `notify-handoff.ts`, each with a unit test. Asserted counts in source: isolation old 22 / new 24 executed (the three "A has rows" checks merge into one, fail-closed now checks each table), migrations 3 / 3, erasure 4 / 4. Commands run: `repo-check --limit=2` 0 blocking; `action-catalogue --check` clean; `api-compat` zero wire differences; `oxfmt` and `oxlint` on the 17 files clean; `tsc` of services 3522 before, 3532 after (10 new errors, all in `isolation.suite.test.ts`, from the missing `encore.gen`). Tests written, not run (box rule): 3 + 14 + 10 + 3 + 2 cases listed in the commit. No wiring needed (vitest picks up `*.test.ts`). Open: `docs/api/measures.json` is stale (`measures` check, info), but regenerating now would also count other builders' unstaged files (insights evals, `lib/testing`), so it was left for the step that commits last; if the check lane sees a resolution error for `../lib/testing`, rename the folder to `services/lib/test-kits/`. For the build lane: run the three facilities suite files next to the old ones, then wave 3 converts one service per pull request (8 `rememberTenant` copies, 47 + 11 `Caller`/`Em` types, cursor code in 12 files). Owner items: none.
