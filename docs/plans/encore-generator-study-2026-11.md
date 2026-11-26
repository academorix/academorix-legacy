# An Encore generator for Academorix: the study (17 Nov 2026)

Status: **owner decided on 17 Nov: option B (the Academorix generator) is chosen, with a freeze exception: convert the existing services in waves, each service one reversible commit, client and catalogues byte-identical as in the pilot proof; `defineEntity` stays out; the deploy description is `runway.yaml` (deploy-units lane), not `figentra.yaml`. ADR 0050 and 0019 are amended on this branch. Nothing is pushed or merged.** **Later the same evening the lead ordered: the pilot service (`academy/structure`) and new services only; no existing service is converted before launch. The 12 services already converted stay on the branch, not landed (section 13.4).** The sections below were written before that decision; where they say "recommend" or "waits", the decision above wins. Written by the `encore-gen`
lane for the owner. Branch `feat/encore-gen-pilot-2026-11-16`, parent commit `0eb0f4854`.

The owner's words (16 Nov): "can we create same as encore app generator for academorix so we can clean up services and match same
as stackra services ... but we need to confirm first"; then "another workflow to implement encore gen or what ever the logic we will
settle later"; then, late that evening, "go ahead with the service kit first and pass it to ec2" and "now we have defined endpoint. We
need to change it to define action. Okay. And in the action, we handle everything, same as a stacker."

How to read it. **Measured** = counted on this branch. **Read** = written in a file that was opened (path given). **Not verified** = not
seen working or failing; it is a reading. The full worker notes (about 2,800 lines) are outside git, in
`.claude/worktrees/ENCORE-GEN-STUDY-NOTES/`: `inventory*.md`, `options.md`, `define-family.md`, `pilot-plan.md`.

## 1. The answer in one paragraph

Recommended: **Option B, an Academorix generator that writes the literal Encore files of a service from one declaration, under the one
`services/encore.app`, with handlers kept as plain functions.** Start it now on **one pilot service (`academy/structure`) and on new
services only**; move existing services after the pilot academy is live, wave by wave, leaf services first. Reasons: it is the only
option that removes the repeated Encore files and makes the order of permission, idempotency replay, transaction and audit hold by
construction, while keeping the single app, the typed Encore client, `~encore/clients`, the one auth handler and the tests that 1,970
endpoints and 441 importing files rest on. Be honest about size: the gain is the enforced order and one declaration feeding the
catalogue and the AI manifest, **not line count** (about 18% of one service's lines stop being hand-written, about 3% of the repository).

## 2. The two models

**Stackra** (33 services): nobody writes Encore code. A service is plain TypeScript (`Action`, `Query`, `Model` classes) plus a manifest;
`stackra gen` writes, per service, its own `encore.app`, `encore.service.ts`, `api.ts` (raw endpoints, all answered by one guarded entry
in a fixed order), `database.ts`, `events.ts`, `subscriptions.ts`, `cron.ts` and more, all git-ignored. Only its generator README is on
this box (`/work/reference/stackra/core/packages/developer/gen/README.md`); the `platform/os/services/identity` example the hand-over
promised was **not copied**, nor the pipeline source nor ADR 0091. What follows about Stackra's pipeline is from that README and from the
15 Nov studies that quote the missing files (second-hand where marked).

**Academorix** (this branch): **45 services** (the brief said 44; `platform/website` is the 45th and is missing from the catalogue and
compatibility baseline), **1,970 endpoints** (all plain top-level `api()` calls; 1,849 in the committed inventory, 1,842 in the committed
catalogue), one hand-written `services/encore.app`, 120 topics, 260 subscriptions, 87 cron jobs, 41 databases, 98 cache keyspaces.
Platform-foundations already built the catalogue (`docs/api/actions.json`), the event catalogue and `pnpm api:compat`.

**Stackra's model cannot be dropped onto Academorix without changing the wire.** Measured differences (options notes, table 1.3): every
endpoint raw instead of typed (the client of 55,072 lines changes), `auth: false` with its own bearer check instead of the one auth
handler (cookie, API key, `X-Tenant-Hint`, `X-Scope-Path`), a generic `request_refused` instead of the stable codes the apps parse
(3,115 `coded.*` uses), one Encore app per service instead of `~encore/clients` inside one app (441 files), idempotency header wiring
that Stackra's own README still calls "the next step", and class migrations instead of 371 plain SQL files. 8 of 12 rows compared change
what a client sees.

## 3. The three options

| | **A. Adopt Stackra** | **B. Academorix generator** | **C. No generator** |
|---|---|---|---|
| What is hand-written | declarations only (Model, Action, Query, Permissions, Schema classes, class migrations) | a service declaration, action/query declarations, plain handlers, entities, SQL, tests | everything, as today |
| What is generated | all Encore files, clients, SDKs, in git-ignored `.stackra/` | the literal Encore files of each service, **committed**, marked `GENERATED` with a hash, `--check` refuses hand edits | nothing |
| Order of permission, replay, transaction, audit | by construction (Stackra's pipeline) | by construction for the actions that use it; spelled out in the generated wrapper | by convention and review; the catalogue shows gaps after the fact |
| Wire change | many (8 of 12 rows) | none intended; proven per service (section 8) | none |
| Encore apps | 45 instead of 1 | 1, as today | 1, as today |
| Tests, client, hooks | rewritten; client regenerated from OpenAPI | unchanged for the pilot; client byte-identical is part of the proof | unchanged |
| Deploys | Stackra's release step (not on the box) | unchanged: generated files are in the commit Encore Cloud receives | unchanged |
| Cost | 200 to 300 person-weeks (15 Nov study's estimate) | about 400 agent-hours in all (section 9) | about 15 to 20 hours of checks |
| What it removes | most hand-written code | about 400 repeated files' worth of boilerplate, 9,000 lines of ceremony over time | nothing |
| Reversible | hard | per service: revert one commit | n/a |
| Launch risk | not acceptable under the freeze | pilot only now; existing services after launch | none |

### 3.1 The technical fact that shapes option B: a kit cannot declare resources

Encore reads resources (`new SQLDatabase`, `new Topic`, `new Subscription`, `new CronJob`, cache keyspaces, `new Service`, `api()`) from
literal top-level declarations; it does not run the code. Evidence: how all 45 services declare them; the runtime's `StringLiteral`
constraint; the parser binary's own messages ("cannot use spread for config", "service must be default export", "secrets must be defined
globally", "API endpoint must be bound to an exported variable"); and Stackra itself generates these files rather than abstract them.
**Verified on 17 Nov** with a throwaway app and Encore v1.58.8: `new SQLDatabase(name, ...)` with a non-literal name is refused (`parse app: error: expected string literal`), also when written inside a helper function; a helper with a hard-coded literal is accepted (so it cannot be shared between services). So "one call per service" (the owner's `defineService`)
can only be a **declaration the generator reads**, plus a kit of plain functions:

| Piece | A plain function can do it | Only a generator can write it (literal) |
|---|---|---|
| ORM | `serviceOrm(...)` exists | `new SQLDatabase("<svc>", { migrations: "./migrations" })` |
| Idempotency | `idempotent`, `idempotencyActor` exist | the keyspace `new StructKeyspace(...)` with pattern `<svc>/idem/:tenant/:op/:key` (39 of 45 services) |
| Audit | `makeAuditRecorders((m) => auditRecorded.publish(m))`: the `.publish` call stays in the service's own file | that file |
| Service, support recorder | none | `new Service("<svc>", { middlewares })` (14 distinct middleware lists), the 13-line recorder (30 identical) |
| Endpoint | the steps in a fixed order | `export const x = api({...}, handler)` wrappers |

Two things a generator must copy byte for byte: the keyspace pattern (a changed pattern makes a retry in the 24 hours around a deploy run a
write twice) and topic/subscription names (a rename is probably a new subscription: not verified).

### 3.2 The step order, as it is today

A typical write today: `guard` (error mapping) → `tenantCaller()` (session tenant) → `requirePermission` → input checks → `idempotent()`
(key required, key shape, replay) → `withTenant(getOrm(), ...)` → `recordAudit` (inside the replay callback, after commit) → live announce.
The fixed order the platform-foundations ADR 0050 names is the "forms order" (permission **before** the replay). Three real shapes exist:

1. authorise first, one transaction (forms, structure, the three pilot writes);
2. authorise inside the transaction because the scope comes from the row (facilities, `dryRun` skips idempotency);
3. several transactions and cross-service calls (activity, scheduling `bookSession`).

235 older `idempotent()` callbacks still authorise inside (heuristic count). So the fixed order **is a behaviour change for shapes 2 and 3**;
those need a declared exception or stay hand-written. Ten differences are listed in the worker notes (D1 to D10); none is adopted silently.

## 4. The inventory (every service)

Counts by a script that reads the code with the TypeScript parser (`inventory.mjs`, kept with the notes). Totals agree with
`docs/api/actions.json` and `events.json` at the baseline commit. Risk class: **A** special category or the money group; **B** money signals,
children's, credential or staff-pay data; **C** none named. Declared how: **every endpoint in all 45 services is a plain top-level `api()`**;
`defineEndpoint` has 0 call sites. Columns: endpoints, writes, topics, subscriptions, cron jobs, databases, keyspaces, source lines,
migrations, money signal, data class, inbound services.

| Risk | Service | Endp. | Writes | Top. | Sub. | Cron | DB | Keysp. | Src lines | Migr. | Money | Data | Inbound |
|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|---|--:|
| A | money/commerce | 197 | 131 | 13 | 16 | 11 | 1 | 1 | 36,318 | 46 | GROUP (1218) | C | 18 |
| A | care/safety | 76 | 49 | 3 | 14 | 4 | 1 | 1 | 9,566 | 8 | - (0) | S | 14 |
| A | money/finance | 43 | 27 | 1 | 5 | 2 | 1 | 1 | 5,540 | 6 | GROUP (208) | C | 3 |
| A | care/medical | 19 | 14 | 2 | 1 | 1 | 1 | 1 | 2,469 | 6 | - (0) | S | 7 |
| B | platform/tenancy | 223 | 171 | 18 | 15 | 11 | 1 | 6 | 36,291 | 45 | yes (196) | C | 41 |
| B | academy/people | 129 | 98 | 12 | 14 | 2 | 1 | 3 | 19,328 | 19 | weak (11) | C | 26 |
| B | insights/assistant | 71 | 51 | 0 | 5 | 9 | 1 | 5 | 17,973 | 13 | yes (62) | C | 5 |
| B | platform/notifications | 72 | 56 | 5 | 42 | 5 | 1 | 2 | 15,761 | 19 | yes (39) | C | 24 |
| B | platform/identity | 102 | 79 | 4 | 4 | 6 | 1 | 5 | 14,324 | 32 | - (0) | C | 22 |
| B | coaching/development | 96 | 63 | 9 | 12 | 2 | 1 | 2 | 13,907 | 20 | - (0) | C | 10 |
| B | academy/scheduling | 77 | 61 | 6 | 12 | 3 | 1 | 2 | 10,986 | 15 | yes (48) | N | 19 |
| B | comms/marketing | 68 | 41 | 3 | 14 | 3 | 1 | 8 | 10,363 | 13 | weak (7) | C | 5 |
| B | comms/community | 42 | 24 | 1 | 9 | 2 | 1 | 4 | 9,507 | 15 | weak (13) | C | 4 |
| B | coaching/video-analysis | 55 | 39 | 0 | 6 | 5 | 1 | 3 | 8,812 | 8 | - (0) | C | 2 |
| B | platform/support | 83 | 50 | 0 | 3 | 2 | 1 | 1 | 8,664 | 8 | yes (45) | C | 34 |
| B | platform/ai | 28 | 21 | 1 | 3 | 2 | 1 | 3 | 6,879 | 9 | - (0) | C | 7 |
| B | insights/reports | 42 | 27 | 3 | 16 | 2 | 1 | 2 | 5,674 | 5 | yes (169) | C | 5 |
| B | coaching/studio | 46 | 28 | 1 | 2 | 1 | 1 | 1 | 5,286 | 6 | - (0) | C | 7 |
| B | academy/competition | 35 | 27 | 2 | 6 | 0 | 1 | 1 | 5,186 | 4 | - (0) | C | 7 |
| B | academy/facilities | 37 | 25 | 3 | 1 | 0 | 1 | 1 | 5,042 | 3 | yes (71) | N | 4 |
| B | academy/front-desk (frontdesk) | 33 | 22 | 0 | 7 | 1 | 1 | 2 | 4,586 | 5 | yes (103) | C | 2 |
| B | platform/files | 35 | 33 | 3 | 3 | 2 | 1 | 2 | 4,252 | 8 | - (0) | C | 17 |
| B | comms/messaging | 29 | 24 | 2 | 6 | 1 | 1 | 4 | 4,182 | 7 | - (0) | C | 6 |
| B | academy/attendance | 24 | 18 | 8 | 2 | 0 | 1 | 2 | 3,423 | 5 | - (0) | C | 9 |
| B | coaching/wearables | 19 | 11 | 5 | 5 | 0 | 1 | 2 | 3,409 | 1 | weak (13) | C | 4 |
| B | platform/verification | 19 | 11 | 1 | 1 | 1 | 1 | 1 | 3,129 | 5 | - (0) | C | 1 |
| B | platform/settings | 21 | 17 | 1 | 1 | 0 | 1 | 1 | 2,931 | 3 | - (0) | C | 23 |
| B | academy/calendar-sync | 17 | 13 | 1 | 4 | 1 | 1 | 2 | 2,726 | 3 | - (0) | C | 2 |
| B | care/documents | 20 | 14 | 0 | 2 | 1 | 1 | 1 | 1,924 | 5 | - (0) | C | 3 |
| B | platform/activity | 19 | 15 | 0 | 1 | 0 | 1 | 1 | 1,573 | 3 | - (0) | C | 5 |
| B | platform/person-registry | 13 | 8 | 0 | 1 | 1 | 1 | 2 | 1,363 | 1 | - (0) | C | 1 |
| B | platform/ocr | 8 | 7 | 2 | 2 | 1 | 1 | 1 | 1,283 | 1 | weak (2) | C | 0 |
| B | platform/audit | 10 | 7 | 1 | 2 | 1 | 1 | 1 | 1,000 | 2 | - (0) | C | 39 |
| B | platform/presence | 1 | 0 | 1 | 2 | 0 | 0 | 4 | 785 | 0 | - (0) | C | 0 |
| B | platform/forms | 9 | 6 | 0 | 1 | 0 | 1 | 1 | 740 | 2 | - (0) | C | 1 |
| B | platform/wallet | 4 | 3 | 0 | 1 | 0 | 1 | 1 | 679 | 1 | - (0) | C | 0 |
| C | platform/website | 64 | 32 | 0 | 0 | 2 | 1 | 2 | 9,834 | 5 | weak (21) | N | 0 |
| C | platform/iam | 33 | 29 | 2 | 7 | 1 | 1 | 3 | 3,499 | 6 | - (0) | N | 24 |
| C | platform/config | 16 | 12 | 1 | 1 | 0 | 1 | 2 | 2,478 | 2 | - (0) | N | 21 |
| C | platform/webhooks | 9 | 6 | 1 | 5 | 1 | 1 | 1 | 1,268 | 1 | weak (6) | N | 0 |
| C | platform/onboarding | 13 | 9 | 1 | 2 | 0 | 1 | 1 | 1,207 | 2 | - (0) | N | 1 |
| C | academy/structure | 10 | 8 | 1 | 1 | 0 | 1 | 1 | 1,022 | 3 | - (0) | N | 2 |
| C | comms/site-sync | 1 | 0 | 1 | 1 | 0 | 0 | 3 | 746 | 0 | - (0) | N | 0 |
| C | coaching/studio-sync | 1 | 0 | 1 | 1 | 0 | 0 | 2 | 529 | 0 | - (0) | N | 0 |
| C | platform/live | 1 | 0 | 1 | 1 | 0 | 0 | 2 | 429 | 0 | - (0) | N | 15 |

Files that repeat (of 45 services): `encore.service.ts` 45, `cache.ts` 45, `db.ts` 41, `orm.ts` 41, `erasure.ts` 40, `entities.ts` 40,
`audit-publish.ts` 38, `events.ts` 34, `support-recorder.ts` 30, `demo-purge.ts` 28, `demo-data.ts` 27, `field-classes.ts` 4.
`encore.service.ts` exists 45 times and **no two are alike in the way that matters**: 14 distinct middleware lists (23 services share the
standard one with `impersonationGuard(supportRecorder)`, 6 use `humanOnly, suspendedGuard`), so a generator copies the list as data.

Findings the inventory forced:

- The committed catalogue is **already stale at this branch's HEAD** (not a defect of the catalogue tool: this branch sits on `launch/merged-2026-11-16`, 439 commits ahead of the base the catalogue was generated on, and the build lane regenerates after landing): 1,842 rows against 1,970 endpoints in source (website 64, identity 34, tenancy 19,
  facilities 8, support 2 are missing or behind); `pnpm api:catalogue:check` fails before any change of this lane. The compatibility check
  compares the committed inventory, so "zero wire differences" can be a false pass unless the inventory is regenerated first.
- The catalogue reads audit by looking for `recordAudit`; commerce and finance audit through `tx.audit()` (113 calls) and show 0 audited writes.
- "Touches money" was defined as 25 or more `*Minor` identifiers: 10 services. The special-category list is the AGENTS.md PII table, not
  detected; services marked "not verified" in the worker notes (front-desk, scheduling, calendar-sync, webhooks, onboarding,
  person-registry, verification, wallet, config) need the owner's or the DPO's read.

## 5. The define family

The owner renamed `defineEndpoint` to `defineAction`. `defineEndpoint` exists in `packages/figentra/backend-kit` (148 lines, **0 call
sites**); ADR 0050 and 0019 name the old word; platform-foundations owns them and has been told by this note (see section 12).

| Name | Replaces | Pilot? | Verdict |
|---|---|---|---|
| `defineService` | `encore.service.ts` 45, `db.ts` 41, `orm.ts` 41, `cache.ts` 45, `audit-publish.ts` 38, `support-recorder.ts` 30, the standard erasure subscription 39 | **yes** | an identity function for typing; the generator reads its argument from source and writes the literal files |
| `defineAction` | 708 exposed writes (633 idempotent, 404 with an audit action) | **yes**, 3 actions | generator input; fields follow the catalogue columns; handler returns `{ out, audit }`, the action fixes the audit word |
| `defineQuery` | 533 exposed reads | **yes**, 2 queries | **a separate name, with a reason**: different validation rules (a read may not carry idempotency or audit), a different AI ceiling (reads L1, acts L2). It accepts POST with a stated reason: some reads are POST |
| `defineEntity` | 360 calls in 43 files | no | **the name is taken**: it is MikroORM's own function. Recommend: keep it, put the erasure class of each field in the side file that exists (`field-classes.ts`), use no new function. The owner's naming decision |
| `defineEvent` + listeners | 120 topics, 260 subscriptions (about 39 are the identical erasure one) | only the erasure subscription | `events.json` is already generated from code; a rename is a new subscription: low gain, real risk; after launch |
| `defineJob` | 87 cron jobs | no | the queued-job flow is already a library; wrapping it adds a name, not a saving |
| `defineSetting`, `definePermission` (+risk), `defineFlag` (+owner, expiry) | exist as `defineSettings` (22 files), `definePermissions` (143 keys, risk side table 143 of 143), a flag table with a metadata side table (84 rows) | no | link what exists; do not rebuild |

Six findings that contradict the premises (details in the notes):

1. Four of the nine names already exist under other names (above).
2. `defineEntity` collides with MikroORM's.
3. A description beside each deploy unit **already exists**: 9 `figentra.yaml` files (section 11).
4. The catalogue's `risk` is the highest risk among the permission keys found in a handler's helpers, not the risk of what it returns:
   1,254 of 1,842 rows have none, and 95 of 533 reads show L2 or higher. A "reads up to L1" rule cannot be applied to today's values; the
   declaration must state its permission.
5. Not every write has a permission key: `scheduling.bookSession` decides at the record (`mayActFor`). It can never be a generated tool.
6. `assertApp(key)` (the add-on gate of ADR 0053) is **not built**, nor is `run()` (platform-foundations F13): step 3 of the fixed order is
   new behaviour, not a move.

**Reads and writes in `run()` vs spelled out.** The pilot does **not** build `run(declaration, req)`. The generated wrapper writes the steps
out as literal code in the fixed order (`requirePermission(a, "<literal>", ...)`, `idempotent(`, `recordAudit(... { action: "<literal>" })`),
because the catalogue reader follows calls only 4 levels deep and a hidden `run()` would make the 252 writes whose permission it cannot see
today grow. When the owner chooses `run()` later, the generator swaps the block for one call; the declaration does not change.

## 6. AI and MCP (decided by the owner on 16 Nov: "yes to the AI approach")

Kept as decided: the Assistant's hand-written tools (`services/insights/assistant/agent/tools/`, 23 files, 28 tools, 5 MCP tools) stay and
**compose actions** instead of restating them; `defineAction` becomes the one place that states what the AI layer needs; the catalogue
and an MCP manifest are generated from it for actions that opt in, never for all; reads to L1, drafts and approved acts to L2, L3 and L4
never; generated tools stay off until the privacy review.

- **Today** the booking write restates its input shape in 2 places, its description in 2, its AI permission in 2 tables and its kind in 2.
  It does not restate authorisation: the tool calls the owning endpoint as the person, so the endpoint's own checks run. That stays.
- **The `tool` block** (absent = not a tool): `expose`, `name`, `description`, `kind` (read/draft/act), `aiPermission`, `audiences`,
  an allow-list of **input** fields and one of **output** fields (the input list is an addition to ADR 0054; `BookSessionRequest` carries
  desk-only `payerUserId` and `paygCollect`), `approval`, `consent`, `eval`.
- **The guard**: `validateTool` with eleven rules (a literal permission key; risk allows the kind; kind agrees with the method; not in
  `medical`, `safety`, `messaging`, not `sensitive` or safeguarding-tagged; no `special`/`secret` output field and **fail closed where no
  field classes exist (40 of 44 services)**; consent subject declared when a person id is present; the AI permission matches; `AI_NEVER`
  verbs; allow-lists resolve; an eval case exists; state off). It runs in the generator, in a test over every declaration with negative
  fixtures, and again in the assistant when the flag is on. Whether the compile-time lock works is a design, **not tried**.
- **Size of the opt-in set**: at most 100 reads and 99 writes pass the mechanical part today (22 services); the privacy review decides.
- **The honest limit**: `bookSession` has no permission key, so it stays hand-written for good. The saving there is metadata, not logic.
- The manifest `docs/api/mcp-manifest.json` is empty today; nothing is switched on; an agent actor kind on `AuthData` (platform-foundations
  F24) is needed before a generated tool may write.

## 7. The service kit and its order (the owner's factory list)

| Step | Verdict | Why |
|---|---|---|
| 1 Service kit | **Confirm, split in two**: (a) plain functions (audit recorders, context types), (b) the resource files, which are literals and need the generator | a function cannot create a database, keyspace, topic, subscription, cron job or service |
| 2 Tenant transaction and error helper | confirm, **per service when it moves, with a codemod** | `withTenant(await getOrm()` is 1,039 lines; repo-wide it is merge conflict surface for nine other lanes |
| 3 Endpoint definition | confirm, **declare first, `run()` later** | the declaration pays the catalogue, hooks and AI manifest without changing a run-time path |
| 4 Events and jobs declared once | the erasure subscription in step 1; the rest **after launch** | small gain, rename risk |
| 5 Generator | **it is step 1b, not step 5** | the pilot cannot avoid it |

## 8. The safety net: is "zero wire differences" enough?

`pnpm api:compat` is good but not enough on its own. It compares the **committed** `inventory.json`, with the **committed** baseline
(`f2180b7ae`), and it does not diff tags, raw/stream kind detail, topic or cron settings, middleware lists, error codes, the replay
behaviour or the order of steps. Fifteen blind spots are listed in the notes; the proof for the pilot closes them as follows.

| Blind spot | Proof used by the pilot |
|---|---|
| committed inventory trusted | regenerate inventory, catalogue and events at the parent commit and at the pilot; compare those (ignoring only `source`); never commit a regenerated catalogue unless identical |
| baseline not the pilot's parent | `pnpm api:compat --base <parent> --all` |
| tags, options, topics, subscriptions, cron, middleware, keyspace patterns, database literal | a **surface script** that prints one canonical JSON of every literal Encore sees in the service, at a git ref and at the working tree; the two must be equal |
| the wire as Encore sees it | `encore gen client` output compared byte for byte (parses the whole app, starts no server); hash of `encore gen wrappers` for service-to-service types |
| order of steps | a characterization test (`order.test.ts`) **written first against the unchanged code** and required to pass after |
| migrations, `encore.app`, auth handler | byte-identical (`git diff --exit-code`) |
| everything outside the pilot untouched | a scope command that must print nothing |
| the service's tests | run once by the check lane through the testbed |

What no check here proves: that Encore's own parser builds the same app; the client comparison is the strongest indirect proof.

## 9. Cost and order

Per service, option B: `H = F + e·T + r·N` plus 25% rework; assumed F = 1 h (fixed work), e = 0.07 h per typed endpoint, r = 0.5 h per
non-standard site (235 in all). **These are judgement, not measurement; the pilot must measure e and F** and the numbers move linearly.

| Wave | Services | Typed endpoints | Agent-hours |
|---|---|---|---|
| 0 pilot | academy/structure (and later forms) | 10 | about 40 (including the tooling) |
| 1 small leaves | wallet, ocr, webhooks, person-registry, calendar-sync, onboarding, verification, activity, forms | 107 | about 34 |
| 2 mid leaves | wearables, audit, front-desk, attendance, facilities, documents, reports, competition, community | 257 | about 64 |
| 3 | marketing, assistant, video-analysis, studio, development, messaging, ai, medical | 403 | about 80 |
| 4 | scheduling, files, people, config, safety, notifications, settings, iam | 447 | about 96 |
| 5 last, one per pull request | finance, commerce, identity, tenancy, support | 588 | about 75 |
| never | live, presence, site-sync, studio-sync (one stream each), website | 0 | 0 |
| **Rollout** | 40 converted, 5 resource-only | 1,811 | **about 352**, plus about 50 for tooling = **about 400** |

On this box: two services at once per lane (lead plus two Sonnet 5.5 workers); the machine is not the limit, the Claude allowance is;
the check lane takes one request per wave (six); shared files (`docs/api/*.json`, `tests/e2e/api/inventory.json`) serialise the work, so one
branch, regenerate once per wave. Order: leaf services (called by none, then by one or two) first; money, care, identity, iam, tenancy,
settings, support and notifications last (platform-foundations F26 says the same).

## 10. The launch

The freeze of 11 Nov stands; the pilot academy waits for the console revamp; nine other lanes change files under `services/`.

| Option | Risk for the pilot academy | Verdict |
|---|---|---|
| A | a second auth path and a changed error envelope on every route | not before; not after without a separate decision |
| B on existing services before launch | a wrong middleware list (it decides read-only, suspended, impersonation), a permission checked after a replay, a changed keyspace pattern, merge conflicts with live lanes | **only the pilot, on the branch, merging nothing** |
| B after launch | the same risks, one wave at a time, with compat, the surface script and the check lane; no release tag exists yet for a baseline | yes |
| B for new services (Shop, Operations) | none old | yes, now |
| C | none | yes, now |

If the owner wants it before launch, make the exception in words and limit it to waves 0 and 1 (ten small leaf services, about 36 hours).

## 11. The deploy file beside every unit (paper only; no workflow changed)

The brief said no unit describes its own deploy. **Not true on this branch: 9 `figentra.yaml` files exist** (root, `services/`, 7 apps) with
a stated contract (v2.1: `kind`, `build`, `deploy`, `environments`, `secrets` by name, `health`). They have drifted from the 13 workflows:
only 5 units are enrolled in the root `sources:` and 5 units have none (sites, mobile, video-analysis, infra/platform,
infra/video-analysis); environment names differ (`staging-aws`, `dev`, `preview`, `prod` against `production`); no workflow deploys pitch,
studio or oversight although their files say pitch deploys automatically; paths-to-trigger live only in the workflows. There is no
`apps/build` or `apps/desktop`: the desktop build is the Tauri shell inside the console. Oversight and two CDK folders deploy too.

Recommendation at the time of writing: **reuse `figentra.yaml`** (the owner decided instead on `runway.yaml`, written by the deploy-units lane) (not `runway.yaml`, which is Stackra's and does not exist here; not a third `deploy.yaml`), add
`triggers.paths`, `environments.<env>.public`, `owner.lane`, script **names** only, and a workflow pointer. Root keeps: the workflows, `policy.yaml`,
the environment map, the single production approval (`approve-production.yml`), the runner choice. The collector is one workflow `units.yml`
(plan, matrix run through a shared workflow per kind, production approval once per environment). **First step, no behaviour change**:
add the five missing files, enrol the three omitted ones, add the fields, and a report-only `units-check` that prints today's drift.
Changing the deploy path after that is high risk (`ready-to-merge` label). I could not run the Figentra CLI: not on the box.

## 12. Coordination and a conflict to settle

- **ADR 0050 says the opposite of this study in two places**: decision 2 ("no step generates Encore code from a manifest") and its Rejected
  list ("generating Encore code from a manifest (Stackra's gen, our compose): the spike did not pass"). The owner's 16 Nov words are
  later, and the pilot generates **committed** files in the one app, which is not what that spike tried (one `encore.app` per member).
  The owner chose B on 17 Nov; ADR 0050 is amended (section "Amendment of 17 Nov 2026") and 0019 is marked superseded, on this branch.
- Platform-foundations owns `defineEndpoint`, the catalogue reader and the compat tool: this lane changes none of them. It must hear:
  the rename, that the reader must learn a declaration (and `tx.audit`), that F13/F14/F22 overlap the pilot (`gen-service.mjs` contains F14's
  job), the catalogue staleness, and the risk-per-action finding.
- `services/lib/**` changes make CI run the **full** suite (24 shards): the first time the kit lands it costs that once.
- The member-standard lane asked which service gets the kit; it was told `academy/structure` and asked to pick another for its own pilot.

## 13. The pilot and the waves (what was built, with its proof)

State as of the night of 17 Nov 2026, derived from `git log`, the generator's test output, the files in `/work/handover/reports/` and
`/work/state/checks/results/`. Anything not seen in one of those is marked "not verified". Sections 13.1 to 13.7 follow the order:
the pilot, the waves, the checks, the lead's order, the first real test runs, the P1 emergency alert, what is saved or held.
The generator and codemod are documented in `tools/scripts/README-gen-service.md`.

### 13.1 The pilot

The pilot is `academy/structure` (10 endpoints: 5 exposed, 5 internal demo endpoints left hand-written). Three commits on the branch,
each reversible: **C0** `cded20cfa` the order test, **C1** `f83c54210` the kit and the generator (no service uses them yet),
**C2** `9ef442c1f` the conversion (`git revert 9ef442c1f` undoes the service alone; reverting C1 and C0 as well removes the tools and the test;
no data, cache or client step is needed either way).

**What is generated** (eight files, same paths, header `GENERATED by tools/scripts/gen-service.mjs ... Do not edit` and a declaration hash):
`encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts`, and `api.ts` with the five exposed
endpoints' wrappers. **What is written by hand**: `service.declaration.ts` (132 lines: one `defineService` with the middleware list, database,
entities, idempotency, audit, erasure, and 3 `action` + 2 `query` entries; the five internal endpoints are listed as hand-written so a new
undeclared endpoint fails `--check`), and the handlers as plain functions: `tree.ts` (new) and `custom-attributes.ts` (the logic moved, not
rewritten; a handler returns `{ out, audit }` and cannot choose the audit action word or the key). The generated wrapper spells the order out:
`guard` → `tenantCaller` → `requirePermission` → input check → `idempotent` (key, replay) → `getOrm` → `withTenant(handler)` → `recordAudit` only
when the handler returned an audit draft → return. The kit (`services/lib/kit/`) is plain functions and types only (`makeAuditRecorders`,
`ActionContext`, `ActionResult`, the declaration types).

**Proof, run on the box on 17 Nov** (parent = `38a45420b`, services identical to `0eb0f4854`; scripts `snapshot.sh before|after`):

| Check | Result |
|---|---|
| Typed Encore client (`encore gen client`, 55,072 lines) before and after | **byte-identical** |
| `docs/api/events.json` regenerated before and after (121 topics, 260 subscriptions, 87 cron jobs) | **byte-identical** |
| `tests/e2e/api/inventory.json` (1,970 endpoints) and `docs/api/actions.json` regenerated before and after, compared without `source` | **no difference** (permission, idempotency, audit, shapes and hashes of every row equal); with `source`, only structure's rows differ (the four endpoints moved from `custom-attributes.ts` to `api.ts`) |
| `pnpm api:compat --base 38a45420b --all` | 4 warnings, all in identity and tenancy and all caused by the stale committed inventory (they appear before and after); **none in structure** |
| `encore gen wrappers` | accepted in 1.6 s; deterministic; 4 of 186 generated wrapper files differ, all structure's (import path `api.js` instead of `custom-attributes.js`) |
| Surface script (every Encore-visible literal of the service: Service and middlewares, database, keyspace pattern, topic, subscription, `api()` options, JSDoc, secrets) at `0eb0f4854` and now | **equal**, sha256 `5d33e37eca13...` |
| `migrations/`, `services/encore.app`, auth handler, `idempotency.ts`, `audit.ts`, `errors.ts`, `authz.ts`, the catalogue readers, `docs/api/`, `package.json`, lockfile | **byte-identical** to the parent |
| Scope: every changed path is in the structure folder, `services/lib/kit/`, the generator, or this study | yes |
| Generator: second run changes nothing; a hand edit of a generated file is refused by `--check` and repaired by one run; `node --test tools/scripts/gen-service.test.mjs` | yes; yes; **39 of 39** |
| `oxfmt --check`, `oxlint` on everything added | clean (one old warning in `api.test.ts`, untouched) |
| `tsc --noEmit` of `services` | 5 errors, **none in the pilot's files** (encore.dev's own types, iam `custom-roles.ts`, support `operator-console.ts`, `ops-platform.ts`: not touched, present before) |
| **Not run on the box** | `order.test.ts`, `services/lib/kit/audit.test.ts` and the service's other tests: `encore test` needs an Encore login to fetch the app's secrets and the box has none (I did not log in). They go to the check lane. |

**Size**: non-test lines of the folder 1,022 before; 1,218 after: 924 by hand (-9.6%) and 294 generated; the repository grows by about 196 lines.
The pilot does not make the repository smaller; it changes who writes eight files and who guarantees the order.
**Time**: the generator, the kit, 39 tests and the order test took one workflow of about 18 minutes of wall time (two agents at once); the conversion
itself was about two minutes of shell time after the declaration existed. That is too coarse to replace the cost model's `e` and `F`; see section 9.

**What the pilot does not prove**: topics that are published, a subscription with a custom handler, cron jobs, scope computed from grants, the
other two order shapes (section 3.2), raw and stream endpoints, error text under the real tests. The generator has writers for topics,
subscriptions and cron, tested on fixtures only. `webhooks` (topic, 5 subscriptions, cron) is the right next service for that, `forms` for the scope helper.

**For the check lane** (run once, on the committed branch): Encore tests `services/academy/structure/{order,isolation,migrations,erasure,custom-attributes,api,wiring}.test.ts`,
`services/lib/kit/audit.test.ts`, `services/lib/error-codes-coverage.test.ts` (reads structure's sources for error codes; they moved files),
`services/academy/people/custom-fields.test.ts` (calls `structure.listCustomAttributes`), `services/platform/tenancy/{demo-ops,review-run,sample}.test.ts`;
`node --test tools/scripts/gen-service.test.mjs`; `encore gen client` compared with the parent's. `order.test.ts` has never run; if it fails, read
it against the old handlers first (it was written against the unchanged code).

(That last paragraph is the state on the morning of 17 Nov; sections 13.2 to 13.5 give what ran afterwards.)

### 13.2 The waves: 12 services converted, on the branch, not landed

Twelve services are declared in `service.declaration.ts` with their files generated: the pilot and eleven more, one commit each
(`git log --grep='declared in service.declaration.ts'`). Counts below come from reading each declaration with the generator's own reader
at `4fb15f97e`; "generated" is the number of actions and queries the generator writes into `api.ts`, "by hand" the number listed in
`handWritten.endpoints`.

| Commit | Time (17 Nov, UTC) | Service | Generated (actions + queries) | By hand | Files written |
|---|---|---|--:|--:|--:|
| `9ef442c1f` | 06:20 | academy/structure (the pilot) | 3 + 2 | 5 | 8 |
| `49917b74e` | 08:03 | platform/wallet | 1 + 1 | 2 | 7 |
| `7530160a7` | 08:03 | platform/forms | 4 + 3 | 2 | 7 |
| `0f32c2679` | 08:44 | platform/onboarding (fix `06422a572`) | 5 + 3 | 5 | 7 |
| `de4abd48b` | 08:44 | platform/verification | 2 + 2 | 15 | 8 |
| `3db2c6c93` | 08:44 | platform/ocr | 2 + 1 | 5 | 7 |
| `743e49ca3` | 08:44 | platform/person-registry | 3 + 1 | 9 | 8 |
| `152576123` | 09:47 | platform/webhooks | 3 + 3 | 3 | 8 |
| `3944c0379` | 09:47 | coaching/wearables | 2 + 7 | 10 | 9 |
| `a8d99ade7` | 09:47 | academy/attendance | 0 + 0 | 24 | 7 |
| `5b7422f2f` | 09:47 | care/documents | 0 + 6 | 14 | 10 |
| `346438e14` | 09:47 | academy/front-desk | 1 + 6 | 26 | 10 |
| | | **12 services** | **26 + 35 = 61** | **120** | |

So 61 of the 181 endpoints of these twelve services are generated; 120 stay hand-written because they cannot keep today's order
(section 3.2) or need a shape the generator does not write. `attendance` generates no endpoint at all: the conversion replaced its eight
boilerplate files only (its tap-debounce keyspace moved to a hand-written `tap-debounce.ts`, same key pattern and 60 s expiry).
All twelve still use the inline `endpoints: [...]` form in `service.declaration.ts`; none has been run through the codemod with `--write`.

The generator grew with the waves, one commit per step: wallet and forms shapes `9150236ca`; audit null, finish, gates and extra
schedules `e015fd163`; tags, db-less queries `54e819d5b`; action meta (app gate, input validation, live announce) `ac3213bb3` with
`5946fbd5a` and `dbd7d5ed1` from platform-foundations; per-action files, printer and codemod `45f63d0d1` with key corrections `1c4d7d830`
(M1: the reader, printer and codemod exist and are tested on fixtures; no service uses the split form); the step G3 (a live resource
word, a body-field idempotency key, `sensitive`, a read that is a POST) `95e8faf1d`; check-3's hardening `c5b4d1c3b` (service id
validation, a `--ref` that starts with a dash, refusing to overwrite a hand-written file without `--adopt`, `process.exitCode`);
the typed fields of generated topics, subscriptions and crons `dfb335a58`. Kit: `recordSystemAudit` keeps a key a caller passes
`7eb3781ce`. The standard `docs/standards/service-declaration.md` is `8f6b9b071`; ADR 0050 amended and ADR 0019 superseded `5a451d4b4`.

### 13.3 The checks (check-3)

- **PASS `5619edd60`**, review only, tests not run (testbed not connected): the pilot service read line by line against its pre-image;
  order, tenant source and middleware list unchanged; five WARN/NOTE findings on the tooling, none blocking (id not validated, overwrite of
  hand-written files, subscription parameters only key-checked, `process.exit` cutting a large surface, missing tests).
- **PASS `2f505da11`** (36 own commits later; report `/work/state/checks/results/20261117-190353-encore-gen.md`): HIGH RISK because the range
  includes the safeguarding emergency-alert change; not to be landed without the build-box session's word. It regenerated the wire
  inventory and the event catalogue at the base `9d9d846a9` and at the sha and found zero differences in 151,067 and 1,847 facts (source
  and line stripped); `gen-service --all --check`, `api:compat --strict`, `repo:check` (0 blocking), backend typecheck and the tool tests
  (235 gen-service tests and 20 inventory and events tests) pass. Findings 1, 2, 4 and 5 are fixed in `c5b4d1c3b`; finding 3 (subscription
  parameters only key-checked) stayed open at that sha and is fixed in `dfb335a58`, after the checked sha.
- The next check request covers `dfb335a58`, `9f099dff1`, `4fb15f97e`, `314db976c` and `59425bcad` (the replay tool) `806ed7475` (new-service shapes) and `3501a36bd` (a generated topics file may not collide by case or with the action folders); none of them is checked yet. Full suite and browser tests were not run in
  either check.

### 13.4 The lead's order of 17 Nov evening

"The pilot service only (`academy/structure`) and NEW services; no existing service is converted before launch." From then no further
existing service is converted. The twelve above are **on the branch and not landed**; the lead decides what, if anything, lands before
launch. Window B (Wed 18 Nov, 08:00 Cairo) keeps out of: sign-in and sessions, money, permissions, deletion and retention, data
migrations, theme files, deploys, new dependencies, folder renames or moves. Several of the twelve are HIGH RISK for any landing even though
their conversion changes no data handling (surface equal, client byte-identical): `care/documents` (e-signatures), `coaching/wearables`,
`platform/verification`, `platform/person-registry` and `platform/ocr` (identity documents), `platform/onboarding`, `platform/wallet`
(provider secrets), `platform/webhooks` (money payloads, signing secrets).

### 13.5 The first real lane-test results (17 Nov, 17:27 to 18:32)

lane-test results: see hand-over (the table below is the first round only; later rounds are collected there, not repeated here).

These were the first runs of the lane's `order.test.ts` files and of the services' own tests (`lane-test <service>`, one service at a time,
logs in the lane's scratchpad). First round, tests failed / total:

| Service | Failed / total | Cause |
|---|--:|---|
| platform/forms | 0 / 31 (exit 1) | an unhandled rejection from the lane's order test (a refused call not awaited) |
| platform/webhooks | 0 / 45 (exit 1) | same class: two unhandled rejections after the tests |
| coaching/wearables | 0 / 41 | none |
| platform/person-registry | 0 / 31 | none |
| platform/verification | 0 / 72 (exit 1) | an error reported against its `order.test.ts` suite with all 72 tests passing (cause not read further: not verified) |
| platform/wallet | 2 / 22 | the lane's own order tests O5 and O6 |
| platform/onboarding | 4 / 38 | the lane's order tests O13 and O14, and two existing `runs.test.ts` tests (sample load, internal summary) through the subscription defect below |
| platform/ocr | 10 / 49 | a seed helper defect in the lane's order test |
| care/documents | 16 / 48 | 12 database collisions, 3 order-test text, 1 conversion defect |
| academy/attendance | 6 / 128 (1 skipped), plus one failed suite | 5 order-test text, the 6th and the suite database collisions |
| academy/front-desk | 2 / 117 (29 skipped) | both order-test text (`noKey`) |
| academy/structure | 3 / 33, plus one hook error | O1 and O2 of the lane's `order.test.ts` (`noKey`, an observation) and the existing `wiring.test.ts` "exports API endpoints": the pilot commit `9ef442c1f` rewrote its assertion to an alphabetical list while the module lists the declaration's order (test-side, no behaviour change, unfixed: carved out); the other existing tests (api, custom-attributes, erasure, isolation, migrations) pass |

What the failures were, grouped:

1. **The lane's own order-test text, not the services.** `const noKey = undefined as unknown as string` sends no `Idempotency-Key` header, and
   Encore refuses the request before any handler runs, so the permission and id checks were never reached; fixed to `""` in `d97eadbf3` for
   the eight services the lane may edit. A spy that recorded the refused attempt; a returned spy that vitest ran as a teardown; refused calls not
   awaited, which left an unhandled rejection that made vitest exit 1; an `ocr` seed helper; `onboarding` O13 and O14 now expect Encore's own decode
   error for a bad enum. Fixed in six commits, `75a67f5b7` to `b345541bc`. After them: forms 31, wallet 22, ocr 49, verification 72, webhooks 45,
   onboarding 38 (the logs read for onboarding and verification; the others from the lane's hand-over), wearables 41 and person-registry 31 unchanged.
   `structure`, `attendance`, `front-desk` and `documents` were carved out of that edit and still carry the old test text; the fix texts are written
   for the move window, nothing is edited.
2. **Database collisions between parallel runs.** Several `lane-test` runs started at the same time from one worktree, or another lane's `encore test`
   starting, dropped each other's test databases (`database "documents" does not exist ... just been dropped or renamed`, `terminating connection due to
   administrator command`, `not queryable`) for a fraction of a second, and every test in that window failed in milliseconds. Nothing in `services/`
   drops a database and `fileParallelism` is off. Twelve of documents' 16 failures vanished on a re-run with no change. Rule: one `lane-test` at a
   time per worktree, and none while `lane list` shows another start.
3. **The subscription in a generated file (a defect of the conversion).** `care/documents` moved the `documents-records` subscription into a
   generated `subscriptions.ts`. In production the generated `main.ts` imports it, but an `encore test` process does not load it, so its existing test
   `rejectDocument publishes document update` (it waits for a delivery) never gets one. This is a difference of the conversion and **blocks** the
   documents commit `5b7422f2f`; at `4fb15f97e` the declaration still has `generated.subscriptions` and the defect is not fixed (the service is
   carved out; fix text in the lane's `scratchpad/triage/care-documents.md`). The same class was found on `platform/onboarding` (its sample-load
   subscription) and fixed in `06422a572` by writing the subscription back by hand; the surface is equal and the events catalogue identical.
   Rule, now in `tools/scripts/README-gen-service.md`: a subscription whose handler is hand-written and driven by tests stays hand-written. The
   generator does not refuse it yet (a new refusal is proposed, not built), and the surface proof cannot see where a resource is declared (only the
   events catalogue's `source` changes), so the check is by hand for `front-desk` (6 generated subscriptions) and `wearables` (4); wearables' 41 tests pass,
   so no test waits for one there; `front-desk` is not verified.

None of the failures needed a service commit reverted. The one conversion defect found is the documents subscription above; a second defect of a conversion commit is test-side: the `wiring.test.ts` assertion the pilot commit rewrote (structure), unfixed because that service is carved out.

### 13.6 P1: the emergency alert hand-off (care/safety)

Raised by the lead as a go/no-go item ("Maximum call stack size exceeded" with 500 or more recipients, four failing tests in
`emergency-fanout.test.ts`). Report: `/work/handover/reports/encore-gen-p1-emergency-fanout-2026-11-17.md`.

- **Finding.** The crash was not reproduced. On the merged base the four tests fail by **timeout** (120, 150, 60 and 60 s); the 27,585-line
  log has no "Maximum call stack size exceeded", no RangeError and no error-level line other than one expected `failed_precondition`. The
  cause is latency in `platform/notifications`: `emitIntents` delivered a 500-intent chunk in 73, 82 and 77 s (smaller runs 32 to 37 s),
  one recipient after another, each `deliverIntent` doing about eight steps (cross-service reads, then one transaction with the preference, a
  device count, the channel check and the insert). The send request hands the first chunk of 500 off synchronously, so the coach's request
  answered after 75 and 82 s. At that speed 1,200 recipients need about 3 minutes and 5,000 about 12 to 20 minutes. Measured on a box loaded
  by other lanes (load average 10 to 13); an unloaded testbed is not measured.
- **Lead's decision (17 Nov evening).** Option (a) tonight: the first synchronous chunk of a new alert is 50 and the rest goes by the existing
  job; the recipient set and order are unchanged. Option (b), `deliverIntent` batched per chunk in notifications, next, as its own HIGH RISK
  change and only after (a) is checked. Option (c), raising the test timeouts, never.
- **Option (a) built** in `c0c0b70af` (`INTENTS_FIRST_CHUNK = 50` in `care/safety/core.ts`, used by `runHandOff` only when nothing was handed off yet
  and the call is bounded, so a resend and the job keep 500) with the new `emergency-fanout-sizes.test.ts` (`2f505da11`, `4fb15f97e`).
  Result of the second lane-test run (`2f505da11`, 2,388 s): **7 of 8 sizes pass** (1, 49, 50, 51, 499, 500 and 501 guardians): no duplicate
  recipient, the whole fixture reached, the request hands off `min(n, 50)`, one alert per recipient at the end, the hand-off completes, the intents
  handed off are exactly the stored recipients in user-id order with today's dedupe keys, chunk sizes 50 and then 500. Check-3 re-ran the sizes
  alone (six of the seven: 1, 49, 50, 51, 499 and 501, not 500) and saw the same.
- **Timings.** The send request: 2.4 s at 1 guardian; 13 to 23 s at 49 to 501 (22.3, 19.0, 19.9 s at 49, 50, 51; 13.4, 13.7, 15.5 s at 499, 500, 501)
  on the loaded box. The lead's target of **under 10 s is not met** at a first chunk of 50; notifications takes 0.23 to 0.4 s per recipient here,
  so a first chunk of about 20 would answer in about 6 s (arithmetic, not run). Before the change the same request took 75 to 82 s: 4 to 6 times
  faster. The time to the last recipient is not improved by (a), as predicted: a 500-recipient job chunk still takes 114 to 127 s and 5,000
  recipients about 20 minutes.
- **The 5,000 case failed on a finding, not on (a).** 6,454 emitted keys against 5,002 stored recipients: the hand-off job runs longer than the
  `safety-emergency-handoff` subscription's ack deadline (not set in `emergency-handoff.ts`, so the default), so Pub/Sub **delivers it again while
  it runs** and the repeat re-emits chunks. Notifications' dedupe key stopped these from becoming second alerts at the sizes that finished, but it
  wastes work and doubles load. Recommended, not done (a service change beyond (a)): an `ackDeadline` of at least 10 minutes on that subscription
  (as the sample-load one has), or, better, make the job short with (b). A re-run of the 5,000 case (about 40 minutes) is not done.
- `emergency-fanout.test.ts` (1,200 guardians, the job retry, closing the alert) fails 3 of 4 on `2f505da11` and 4 of 4 on the base on timeouts under
  load; it and the 500 and 5,000 sizes must run on the unloaded testbed, **one file at a time** (run together, the sizes test's spy sees the other
  file's alerts: 1,052 intents where 52 are expected). Landing is HIGH RISK (safeguarding): the build-box session's word, then the owner's.

### 13.7 Saved and held

- **ADR 0050** is amended ("Amendment of 17 Nov 2026": decision 2 replaced, decision 3 renamed and tightened, the first Rejected item withdrawn,
  proof stated) and ADR 0019 is marked superseded, both in `5a451d4b4`. The amendment does not yet record the lead's order of 17 Nov evening.
- **`platform/audit` and `insights/reports`** were converted in the worktree when the lead's order arrived. That work is **saved as a patch**
  (the lane's scratchpad `batch3b-patch/tracked.patch` and `untracked.tgz`, outside git) and removed from the worktree; nothing of it is committed.
  Not verified here: whether the patch applies to today's branch.
- **`academy/competition` and `comms/community` are held** and were never started (competition: injury flags, minors never named; community:
  moderation holds, DSL rules, consent, nine subscriptions whose handler text feeds `events.json`). Their analyses are in the lane's scratchpad.
- **Proof state of the wire.** Check-3's independent comparison of the wire inventory and event catalogue at the base and at `2f505da11` is the
  strongest evidence so far that the twelve conversions change nothing a client or Encore sees; the byte-identical `encore gen client` comparison
  was run on the box for the pilot (section 13.1); for the other eleven it is recorded in each conversion's commit and in the lane's hand-over, not
  re-run for this page (not verified here).
- **Generator tests.** `node --test tools/scripts/gen-service.test.mjs`: 239 of 239 pass at HEAD `dfb335a58` (21:03 UTC; not re-run after the new-service edits, which brought the file to 267 passing at `806ed7475`; the count at `3501a36bd`, which added tests for the topics-file collision rule, is not verified: a run on 17 Nov was interrupted while another agent was editing the generator and its test file), 22 suites, about 235 s (run for this page on
  17 Nov in the working tree, which at that moment also held uncommitted generator edits for new services; the lane's own run at `dfb335a58`
  also gave 239 of 239). Check-3 counted 235 at `2f505da11`, before the typed-field tests of `dfb335a58`. `gen-service --all --check` exits 0
  for the 12 services (96 generated files up to date).

### 13.8 The replay tool and where the numbers come from

The 12 conversions are not landed by hand. `tools/scripts/codemods/replay-conversion.mjs` (commits `314db976c`, `59425bcad`) re-makes them on any base from a committed bundle
(`tools/scripts/codemods/conversions/`: 12 patches, `_lib.patch`, `conversions.json`): `--check` is a dry run, `--write --ref <base>` applies each service with `git apply --3way`,
regenerates with `--adopt`, regenerates again (nothing may change) and runs `gen-service --all --check`. On a scratch worktree of `base-2026-11-17` with only the tooling and kit added it applied
all 12 with no hand merge, was idempotent, passed `--all --check`, and the 12 folders equal this branch byte for byte. Sources for the numbers on this page: `git log`, the generator test output,
the lane's lane-test logs and triage notes in its scratchpad (not kept in git), `/work/handover/reports/` and `/work/state/checks/results/`.

## 14. What the study could not settle

- Only the SQLDatabase case of 3.1 was put through the parser; topics, subscriptions, cron jobs and keyspaces built inside a function follow the same rule by the parser's messages but were not each tried.
- Stackra's pipeline order, `toolHints`, the emitter, ADRs 0091/0099/0136/0138/0140/0148/0360 are second-hand: not on the box. Option A
  would need them copied first (paths in the worker notes). Options B and C need nothing more.
- Whether Encore treats a renamed migration file or a renamed subscription as new.
- The cost model's constants.
- The special-category class of nine services; the money threshold.
- Whether the Figentra platform CLI can deploy this repository.
- Whether the saved `platform/audit` and `insights/reports` patch (section 13.7) still applies, and how `academy/competition` and `comms/community` convert (held).
- The subscription-in-a-generated-file defect has no refusal yet: the generator accepts `generated.subscriptions` whose handler lives in a hand-written file that tests drive (section 13.5).
- The emergency alert's time to the last recipient at 5,000 (the re-run is not done) and the unloaded-testbed timings (section 13.6).
