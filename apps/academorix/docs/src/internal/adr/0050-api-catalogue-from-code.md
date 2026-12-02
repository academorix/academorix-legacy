# 0050 — API catalogue from code; `defineEndpoint` with `run` for new endpoints

- Status: Accepted for path A (owner, 16 Nov 2026, relayed by the design lane). Amended 17 Nov 2026: decisions 2 and 3 and the first
  Rejected item are replaced by the section "Amendment of 17 Nov 2026" below (owner chose option B). Amended 26 Nov 2026: the manifest
  additions of row 14.22 are built into the generator ("Amendment of 26 Nov 2026"). Built state is tracked in Linear.
- Date: 2026-11-16
- Deciders: the owner (path A in full); Claude (design)
- Supersedes: ADR 0019 (`defineEndpoint()` and one registry emitted by encore-compose); ADR 0018 in part (the
  hooks generator reads the catalogue, not a hand-kept registry)
- Sources: `.claude/worktrees/STACKRA-DECISION-2026-11-15.md` section 5, `STACKRA-STUDY-2026-11-15.md` sections 4
  and 5, `STACKRA-LEARNINGS-2026-11-15.md` section 7 (local files of the main checkout)
- Plan: `cbc6fc6270:docs/plans/platform-foundations-2026-11-16.md` (items F1, F2, F13, F14)

## Context

ADR 0019 planned one declaration per endpoint (`defineEndpoint`) and a compose step that would emit the
literal `api()` calls and `services/endpoints.json`. Compose was never built. On 16 Nov 2026 `defineEndpoint`
has 0 uses, `services/endpoints.json` holds 184 hand rows for 1,843 endpoints, and every exposed write repeats
the same ceremony by hand (`guard`, `tenantCaller`, the permission check, `idempotent`, `withTenant`,
`recordAudit`, the live announce).

What is wanted from a registry (permission, risk, idempotency, audit, resource, tool, schemas, one row per
endpoint) can be read from the code that exists. Three studies of the sister framework Stackra agreed: keep the
hand-written Encore backend, depend on nothing from Stackra, and rebuild its manifest idea in our own code.

## Decision

1. **One committed catalogue, extracted from code.** `tools/scripts/action-catalogue.mjs` writes
   `apps/academorix/docs/src/internal/api/actions.json`, one row per endpoint, from `tests/e2e/api/inventory.json` (the wire facts) and the
   handlers' source (permission, audit action, idempotency, live announce, guards). Field names follow
   Stackra's manifest where they mean the same thing: `key`, `permission`, `risk`, `actors`, `idempotency`,
   `endpoint`, `tool { name, default: false }`, `input`, `output`. `--check` keeps it fresh.
2. **Compose and the hand registry are withdrawn.** No step generates Encore code from a manifest. The 184 rows
   of `services/endpoints.json` keep feeding `resource` and `invalidates` until the hooks generator reads both
   from the catalogue; then the file is retired.
3. **`defineEndpoint` with `run(declaration, req)` is the form for new endpoints** (this changes the decision
   study's wording "`defineEndpoint()` is withdrawn": the third study reconciles it as "extract for old code,
   declare for new"). A declaration names method, path, permission, risk, actors, idempotency, audit action,
   app key, live and tool; `run` applies the steps in one order: caller and tenant, permission (before the
   idempotency replay), the app gate (ADR 0053), idempotency, `withTenant`, the handler, audit, live announce,
   typed failure to `APIError`. The literal `api()` call stays in the service, generated or written next to
   the declaration, so Encore's static parser, the typed client and tracing are untouched.
4. **A compatibility check guards the wire** (`tools/scripts/api-compat.mjs`): a removed endpoint, a changed
   method or path, a removed or retyped field, a new required request field, a response field made optional or
   nullable, a narrowed request enum. It compares with `apps/academorix/docs/src/internal/api/baseline/release.json` (the last release) or
   any git ref. Every converted service is proven by zero wire differences.
5. **Report-only first.** The catalogue's findings and the compatibility check never fail a run until the
   build lane decides they block.

## Consequences

- The client, the hooks generator, the AI tool table (ADR 0054) and the permission catalogue read one file.
- A permission or audit action the reader cannot see (a computed key) shows as `permissionSource: dynamic`;
  the share is printed by `pnpm api:catalogue --report` and watched.
- Existing endpoints move onto `run` one service per pull request, money, safety and identity last.

## Rejected

- Generating Encore code from a manifest (Stackra's `gen`, our compose): the spike did not pass, and it would
  put a generator between the team and 297,907 lines that work today.
- Keeping `services/endpoints.json` by hand: 184 of 1,843 rows after a month.

## Revival trigger

The four tests of the decision study (section 5.3), looked at again on 15 Dec 2026, are tracked in Linear.

## Amendment of 17 Nov 2026: the Academorix generator (option B), chosen by the owner

Source: `cbc6fc6270:docs/plans/encore-generator-study-2026-11.md` (study and pilot), owner decision typed in the build-box session on 17 Nov
("option B is chosen; the freeze exception is granted"). This amendment replaces what it names and leaves the rest of this record as written.

- **Decision 2 is replaced.** A service declares itself once in `service.declaration.ts` (`defineService`, with `defineAction` and
  `defineQuery` entries) and `tools/scripts/gen-service.mjs` writes the literal Encore files of that service: `encore.service.ts`,
  `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`, `api.ts` and, when declared, `topics.ts`,
  `subscriptions.ts`, `cron.ts`. The files are committed, begin with a `GENERATED` header and the declaration's hash, and `--check`
  refuses a hand edit. Everything stays under the one `services/encore.app`, with the typed Encore client and `~encore/clients` unchanged.
  Why generated and not a function: Encore's parser refuses a resource whose name is not a string literal at the `new SQLDatabase(`
  call, even inside a helper (tested on 17 Nov with Encore v1.58.8).
- **Decision 3 is renamed and tightened.** `defineEndpoint` is `defineAction` (writes) and `defineQuery` (reads); it had no call site.
  The generated wrapper spells the fixed order out as literal code (caller and tenant, permission before the replay, input check, replay,
  transaction, audit only when the handler returned an audit draft) instead of hiding it in `run()`, so the catalogue reader still sees the
  permission, idempotency and audit action. A handler is a plain function `(ctx, req, prepared) => { out, audit }` and cannot choose the
  audit action word. An endpoint that cannot keep today's order (authorise inside the replay, a `dryRun` bypass, several transactions)
  stays hand-written and is listed in the declaration's `handWritten`.
- **The first Rejected item is withdrawn** ("generating Encore code from a manifest"): the spike that rejected it generated one
  `encore.app` per member; the pilot generates committed files inside the one app and was proven by a byte-identical Encore client.
- **Proof for every converted service**: the typed client and the events catalogue byte-identical; inventory and catalogue identical
  except `source`; the surface script equal; migrations, `encore.app` and the auth handler untouched; one reversible commit per service.
- **Not changed**: the catalogue, `pnpm api:compat`, the risk policy, tenant and scope rules, money, the PII table. `defineEntity` stays
  MikroORM's (no new function; the erasure class of each field stays in `field-classes.ts`).

## Amendment of 26 Nov 2026: the manifest additions of row 14.22 (ACA-201)

Source: Linear ACA-201 (row 14.22, "the manifest additions" of `cbc6fc6270:docs/plans/define-app.md`), CTO ruling of 26 Nov: we build it
ourselves, on this generator. The additions were asked of a `figentra.yaml` compose (ADR 0019); compose stays withdrawn, so each one
is built into `service.declaration.ts` and `tools/scripts/gen-service.mjs`. This amendment adds to the one of 17 Nov and replaces
nothing in it.

- **Endpoint options and `services/endpoints.json`.** The `defineEndpoint()` options are the `endpoint` of `defineAction` /
  `defineQuery` (method, path, expose, auth, tags), already written as the literal `api()` options; `gen-service.mjs --all --registry`
  emits the declared services' rows of `services/endpoints.json` (resource, invalidates, idempotent, permission, audit, specialCategory) and
  `--check` keeps them fresh. The rows of services that are not declared stay hand-written until they are.
- **Presets.** `services/app.declaration.ts` (`defineApp({ presets })`, read like a service declaration, never run) holds the service
  defaults that `defineApp({ defaults })` was meant for: middlewares (rate limits are the `retryAfterHeader` middleware), the
  idempotency store, the audit recorders, the event delivery guarantee and subscription defaults. A declaration takes one with
  `preset: "<name>"`; its own values win, and idempotency and audit are taken only by a service with a keyed or audited write. The
  preset's values are hashed with the service, so a changed preset makes its services stale. Refusal G24.
- **`workflows: true`** writes `workflow-triggers.ts`: the `<service>-workflow-tick` topic (an internal job) and its subscription, the
  `POST /internal/<service>/workflows/tick` sweeper and the `<service>-workflows` cron, with the export and resource names tenancy and
  notifications use by hand today, so a converted service keeps its Encore resources. The engine stays the service's own `workflows()`
  (ADR 0016). Refusal G23 (a trigger name taken elsewhere, a hand-written triggers file); the engine's export is G9.
- **Event version validation.** A generated topic declares `version` and, from version 2, `supersedes`; the generator applies
  `apps/academorix/docs/src/internal/standards/event-versioning.md` from the declaration and reads the payload's literal `version: N` (refusal G22).
  `tools/scripts/event-versions.mjs` stays the gate for hand-written topics and now follows a payload's relative type import, so a
  generated topics file passes it too.
- **Gateway and CORS** stay in `services/encore.app`, the one file Encore reads them from (one gateway per product). The app
  declaration refuses `global_cors`, `gateway` and the other `encore.app` keys instead of writing them.
- **Not changed**: the proof gate for a converted service, the catalogue, `pnpm api:compat`, tenant and scope rules. No service in the
  repository names a preset or `workflows: true` yet, so no generated file changes.
