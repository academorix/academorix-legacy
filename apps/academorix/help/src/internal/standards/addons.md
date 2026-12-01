# Add-on standard

Decisions: [ADR 0047](../adr/0047-apps-built-in-add-on-connection-pack.md) (what an add-on is, the gate),
[ADR 0049](../adr/0049-add-on-boundary-and-manifest.md) (boundary and manifest). An add-on is a module
first: [modules.md](modules.md) applies in full. Plan: `cbc6fc6270:docs/plans/modules-and-addons-plan.md`.

Status: the target shape. No add-on is built this way yet, add-on purchase does not exist (pricing decision
D28), and the entitlement gate is not built (2026-11-15). Shop and Operations are the first to follow this
standard, after Oryx is live.

## Before you build: is it an add-on?

- **Add-on** if only some academies need it, or it costs Academorix money per academy, or it is a business
  in itself.
- **Built in** if an academy cannot run a normal day or keep a child safe without it.
- **Never an add-on, never gated:** child safety, sign-in security, data export, Arabic.
- A link to an outside account the academy owns is a **Connection**. More of something counted is a **Pack**.

If the answer is not an add-on, stop here and follow [modules.md](modules.md) only.

## Layout

```
packages/academorix/<add-on>/         the module (modules.md), plus:
  src/manifest.ts                     the manifest, exported from "."

services/<group>/<add-on>/            its own service and its own database
  encore.service.ts  api*.ts  adapters.ts  db.ts  migrations/  events.ts  jobs.ts
  erasure.ts  isolation.test.ts  README.md  AGENTS.md

apps/academorix/console/…  apps/academorix/mobile/…         its screens, reached only through the entry points in the manifest
```

## The manifest

One constant per add-on. Every field is required; write an empty list where there is nothing.

| Field | Write |
| --- | --- |
| `id` | the app key in the Apps index |
| `kind` | `add_on` |
| `entitlementKey` | the key the gate is asked for |
| `minimumPlan` | the lowest plan it is sold on; equal to the catalogue's |
| `meters` | the meters it reports on |
| `permissions` | the permission keys it adds |
| `console`, `mobile` | routes, navigation item, settings page, Apps tile; per persona on mobile |
| `eventsIn`, `eventsOut` | topics with owner and version |
| `data` | service, database, tables, file purposes, cache keyspaces, PII class of each |
| `onDowngrade` | the billing rule and the data rule (read-only period, export, deletion) |
| `onErase` | what it does on academy erasure and on account erasure |

Price, plan inclusion and `launchState` are in the catalogue only. Do not repeat them.

## Rules

1. **The core never imports your add-on.** If a core file needs to know about it, add a registry or an event
   to the core and register from the add-on.
2. **Import only public contracts:** a core module's `.` export, `services/platform/service-kit`, a core topic from its
   owner's `events.ts`, a core internal endpoint through `~encore/clients`, `services/platform/service-kit/contracts/`.
3. **Never import another add-on.** A shared concept becomes a contract or a core module first.
4. **Your tables live in your service**, RLS ENABLE + FORCE on every tenant-owned table. Read no other
   service's database.
5. **Check the entitlement on the server at every exposed endpoint**, with the one gate. Hiding a screen is
   not a check.
6. **Skip academies that do not have the add-on** in subscriptions and cron jobs. Say in the manifest whether
   a minimal read model is kept for them.
7. **Sell through commerce.** Money a family pays goes through `services/academorix/money/commerce` (orders, invoices,
   the ledger). Never keep a balance or take a payment in the add-on.
8. **"Coming" comes from `launchState`.** While it is not `live`: endpoints answer "not available", the tile
   reads "Coming", no price is shown. Never hard-code a coming-soon list.
9. **Downgrade never deletes at once.** Read-only for the stated period, export offered, then deletion, each
   step audited.
10. **Nothing on the never-gated list depends on your add-on.** If it would, that part is core.
11. **Removing the add-on must leave the core green:** delete the service, the package and the registrations;
    the core typechecks, lints and passes its tests.

## Checklist

Everything in the [modules.md](modules.md) checklist, and:

- [ ] The add-on is in the catalogue and the Apps index with its `launchState`; the manifest's `id` and
      `minimumPlan` match (test).
- [ ] **Tenant isolation test**: `isolation.test.ts` covers every endpoint and every tenant-owned table,
      including an unwrapped query returning no rows.
- [ ] **Entitlement, server side**: a test calls each exposed endpoint as an academy without the add-on and
      gets the gate's refusal; a second test proves an academy with it succeeds.
- [ ] **"Coming" state**: with `launchState` not `live`, endpoints refuse and the console and mobile entry
      points show "Coming" or nothing, in English, Arabic and Russian.
- [ ] **PII row**: every kind of personal data it holds has a row in the service's `AGENTS.md` and in the
      root `AGENTS.md` PII table, matching the manifest's `data`.
- [ ] **Events versioned**: `events.ts` passes `pnpm academorix events versions`; `backend-events.md` lists each topic,
      and each core topic it subscribes to names it as a subscriber.
- [ ] **Audit**: every write is audited with ids and counts; special-category values never reach the audit.
- [ ] **Erasure**: academy erasure and account erasure are handled and tested (`erasure.test.ts`); files go
      through `services/platform/files`.
- [ ] **Downgrade**: a test moves an academy off the add-on and shows read-only, then deletion at the stated
      time.
- [ ] **Meters**: each meter in the manifest is reported once per unit, idempotently; nothing safety-related
      is metered to a stop.
- [ ] **Permissions**: new keys are in the permission catalogue; no persona gets them by default without a
      decision.
- [ ] **UI**: built to `apps/academorix/help/src/internal/standards/ui.md`; the Apps tile uses the catalogue's name and kind.
- [ ] **Removal**: the boundary check reports no core import of the add-on.

## Review points

- Search the core for the add-on's id, package name and service name. Any hit outside a registry or the
  catalogue is a finding.
- Is there an exposed endpoint without the gate? An internal endpoint another service could call for an
  academy that does not have the add-on?
- Does a subscription do work, or store personal data, for academies without the add-on?
- Does the manifest's `data` list match the migrations, the file purposes and the PII table, line for line?
- Does any safety, sign-in, export or Arabic path now pass through this add-on?
- Is anything the academy sees about price or availability written in the add-on instead of read from the
  catalogue?
- What does a family see on the day the academy downgrades? It must be stated and tested.
