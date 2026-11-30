# 0049 — Add-on boundary and manifest: the core never imports an add-on

- Status: Proposed (owner direction 2026-11-15); section 1 superseded by ADR 0053. Nothing here is built; no existing extra has a manifest.
- Superseded by: ADR 0053 (section 1), 2026-11-16
- Date: 2026-11-15
- Deciders: the owner (direction); Claude (design)
- Builds on: ADR 0047 (apps and the entitlement gate), ADR 0048 (modules)
- Related: `apps/academorix/docs/src/internal/standards/addons.md`, `apps/academorix/docs/src/internal/standards/backend-events.md`,
  `apps/academorix/docs/src/internal/standards/event-versioning.md`, `cbc6fc6270:docs/plans/modules-and-addons-plan.md`

## Context

ADR 0047 says what an add-on is commercially. This record says what it is in code: where it lives, what it
may import, and what it must declare so that selling it, switching it off, downgrading and erasing all work
without the core knowing about it.

Today no feature is built as an add-on. The four extras the hand-over names for "move behind manifests
later" sit as follows (worktree, 2026-11-15):

| Extra | Where the code is | Own service and database | Module flag (`packages/academorix/api/src/flags.ts`) | In `ADD_ONS` (`pricing-catalogue.ts`) |
| --- | --- | --- | --- | --- |
| Payroll and WPS | `services/money/finance` (`pay_profiles`, `pay_runs` in migration 1; the service also holds expenses, budgets and the journal) | no: shares the finance service and its database | `payroll`, on by default in production | `payroll`: priced on Starter and Pro, included with a unit allowance on Business and Enterprise, `soon` |
| Live streaming | `services/comms/community` (`api-live.ts`, `stream.ts`, `video/`, table `live_sessions`; Cloudflare Stream, ADR 0034) | no: part of the community service | none of its own; behind `community`, off in production and staging | `live_streaming`: from Pro, included on Enterprise, `soon`, `needsDpia` |
| Wearables | `services/coaching/wearables` (own database, `isolation.test.ts`, `erasure.ts`, own topics), provider client in `packages/academorix/footbar` | yes | `wearables`, off for pilot academies | `wearables`: usage, per connected athlete, `soon`; Connection `footbar` in `integrations.ts` |
| E-signatures | `services/care/documents` (`signature_requests`, `signatures`) | part of the documents service | covered by `documents` | `e_signatures`: **included on every plan** (D13), `live` |

Two corrections to the hand-over follow from the table:

- **E-signatures are built in, not an add-on.** D13 includes them on every plan because consents and pickup
  authorisations ride on them. By ADR 0047's test they stay in the core and get no add-on manifest.
- **`services/platform/live` is not live streaming.** It is the live-table refresh hub (`record-changed`
  over a WebSocket). Live video is inside `services/comms/community`.

Things the repo already has that an add-on boundary can lean on: one database per service with RLS
ENABLE + FORCE and an `isolation.test.ts` (39 services have one), versioned topics with a written
publisher and subscriber table (`apps/academorix/docs/src/internal/standards/backend-events.md`), erasure by subscription
(`tenant-erasure-requested` and `tenant-erasure-handled` in `services/platform/tenancy/events.ts`,
`account-erased` in `services/platform/identity/events.ts`; 40 `erasure.ts` files), a contracts folder for
cross-service types (`services/lib/contracts/`), and services that already use commerce by calling it, with
no import in the other direction (front-desk sells day passes through commerce's order endpoint; scheduling
funds bookings through commerce's internal funding endpoints).

## Decision

### 1. An add-on is a module with a manifest

An add-on is: one module package (ADR 0048), one service of its own, its entry points in the console and the
mobile app, and one **manifest** that declares the rest. The manifest is a TypeScript constant exported from
the module's `.` entry (code, not JSON, for the reason ADR 0046's status notes give for the region registry:
Encore's parser, the Workers and the apps all read code).

Manifest fields:

| Field | Content |
| --- | --- |
| `id` | The app key in the Apps index (ADR 0047), for example `shop` |
| `kind` | The tile kind. `add_on` here; the field exists so a pack or a Connection can carry a manifest later |
| `entitlementKey` | The key the gate is asked for. Equal to `id` unless one add-on sells two separately gated parts |
| `minimumPlan` | The lowest plan it is sold on. Must equal the catalogue's `minimumPlan`; a test compares them |
| `meters` | The `MeterKey`s it reports usage on, and which use-case reports each |
| `permissions` | The permission keys it adds. The keys are declared in the permission catalogue (`packages/figentra/iam/src/academorix/permissions.ts`); the manifest lists which are its own |
| `console` | Entry points in the console: routes, the navigation item, its settings page, its tile in Apps |
| `mobile` | Entry points in the mobile app per persona (coach, family, athlete): routes, tabs or cards |
| `eventsIn` | Topics it subscribes to, by owner and version |
| `eventsOut` | Topics it publishes, with their version |
| `data` | What it owns: the service, the database, the tables, file purposes, cache keyspaces, and the PII class of each (the same rows as its `AGENTS.md` PII table) |
| `onDowngrade` | What happens when the academy no longer has it: the billing rule (the catalogue's `convert_to_paid`, `end_at_period_end` or `run_to_term_end`) and the data rule (read-only for how long, export offered, when it is deleted) |
| `onErase` | What it does on academy erasure and on a member's account erasure, and how it reports done |

Price, plan inclusion and `launchState` are not in the manifest. They stay in the catalogue, in one place.

### 2. The boundary

**The core** is everything that is not an add-on: the built-in modules and services, the platform packages,
`services/lib`, the catalogue and the Apps index, and the shells of the console and the mobile app.

1. **The core never imports an add-on.** No core package, service or screen imports an add-on's package, its
   service folder or its generated client member. The core does not name an add-on's id in an `if`.
2. **An add-on imports only public contracts**: a core module's `.` export, `services/lib` helpers, a core
   topic from its owner's `events.ts`, a core service's internal endpoint through `~encore/clients`, and the
   shared contract types in `services/lib/contracts/`. Never a core module's `./node`, never a core
   service's files.
3. **The direction of calls is add-on to core.** The add-on calls core endpoints and subscribes to core
   topics. The core publishes its events without knowing who listens. When the core needs something from
   add-ons (a navigation item, a tile, a search provider, an erasure report), it exposes a registry or a
   topic, and the add-on registers or answers. Precedent: front-desk sells day passes by calling commerce's
   order endpoint; commerce does not import front-desk.
4. **One add-on never imports another.** If two add-ons share a concept (Shop and Operations both need one
   stock ledger), the shared part is a contract or a core module, decided before either is built.
5. **Its tables live in its own service**, with RLS ENABLE + FORCE on every tenant-owned table and an
   `isolation.test.ts`, like any other service. No other service reads its database. It reads no other
   service's database.
6. **Entry points are registered at the composition root**, not imported by the shell: the Encore app (a
   service folder is present or it is not), the console's route and navigation registry, the mobile app's
   route registry. The manifests are collected there.

### 3. Removing an add-on from a build must not break the core

Definition: delete the add-on's service folder, its module package and its lines in the composition roots,
regenerate the API client, and then typecheck, lint and the core's tests pass, and the Encore app still
parses. Nothing in the core has to be edited by hand.

What follows from that:

- A core topic with only add-on subscribers still publishes.
- A core screen shows nothing where the add-on's entry point was; it has no dead link.
- A core migration never references an add-on's table (already true: one database per service).
- Core seed data, fixtures and demo data do not require the add-on.

Whether CI ever runs this as a drill (build once without each add-on) is left to plan stage 5.

### 4. Entitlement, "Coming", downgrade, erase

- **Entitlement is checked on the server at every exposed endpoint of the add-on** with the one gate (ADR
   0047). Hiding the entry point is presentation only (AGENTS.md rule 5).
- **Subscriptions and cron jobs skip academies that do not have the add-on.** An event for such an academy is
  acknowledged and dropped, or kept as a minimal read model if the manifest says the add-on must be correct
  from the first day it is bought. The manifest states which.
- **`launchState` other than `live`**: the endpoints answer as "not available", the tile reads "Coming", and
  no price is promised (ADR 0047 section 6). An operator grant is the only way in before launch.
- **Downgrade** never deletes at once. The add-on turns read-only for the period its manifest states, offers
  the export, then deletes, and audits each step.
- **Erase**: the add-on subscribes to tenancy's `tenant-erasure-requested` and reports on
  `tenant-erasure-handled`, and subscribes to identity's `account-erased`, as the 40 existing `erasure.ts`
  files do. Its files go through `services/platform/files` so the bucket rules apply.
- **An add-on never owns something on the never-gated list** (child safety, sign-in security, data export,
  Arabic). If a safety flow comes to depend on an add-on feature, that feature moves into the core, as
  e-signatures did (D13).

### 5. The existing extras

Manifests come first, service splits only where they pay for themselves. None of this happens before plan
stage 4.

| Extra | Decision |
| --- | --- |
| Wearables | Already has its own service, database, topics, isolation test and erasure. It is the first existing extra to get a manifest, and the reference for the standard |
| Payroll | Lives inside `finance`, sharing its database and journal. It gets a manifest and the gate first, in place. Moving its tables to a service of its own is decided when finance is next reworked; until then rule 5 of the boundary is a recorded exception for payroll |
| Live streaming | Lives inside `community`, which is itself off in production. It gets a manifest and the gate in place when community is released. Whether community as a whole is built in or an add-on is open: it is not in `ADD_ONS` |
| E-signatures | Built in (D13). No manifest, no move |

Shop and Operations (ADR 0047 section 8) are the first add-ons built to this record from their first commit.

## Consequences

- An add-on can be sold, piloted, switched off, downgraded and erased from what its manifest says, and a
  reviewer checks the manifest against the code.
- The core gains a few registries (navigation, tiles, erasure reports) in place of direct imports. Each is a
  small, permanent extension point and must be designed once.
- Existing extras stay where they are for now, so for a while "add-on" in the price list and "add-on" in the
  code are not the same set. The manifest closes that gap first; the folder move is optional.
- One Encore app still deploys every service. "Removing an add-on" is a property that keeps the core honest,
  not a per-academy deployment.

## Open

1. Is the academy community built in or an add-on?
2. Payroll is on for every academy today and priced on Starter and Pro in the catalogue. Are current
   academies grandfathered when the gate reaches it (also ADR 0047, Consequences)?
3. The shared stock ledger for Shop and Operations: a core module, or a contract owned by one of them?
4. How long does a downgraded add-on keep its data read-only? One default for all add-ons, or per manifest?

## Revival trigger

Revisit when the first partner app (a fifth tile kind) is proposed, since a partner's code cannot live in
this repository, or if Encore allows building an app from a subset of its services.
