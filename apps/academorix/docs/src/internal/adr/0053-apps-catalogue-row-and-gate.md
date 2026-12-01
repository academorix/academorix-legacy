# 0053 — Apps and add-ons: a catalogue row and one server gate

- Status: Accepted for path A (owner, 16 Nov 2026, relayed by the design lane)
- Date: 2026-11-16
- Deciders: the owner; Claude (design)
- Supersedes: ADR 0047 sections 4 to 6 (the catalogue index, the gate and its design); ADR 0049 section 1 (the
  manifest as the only source). Keeps 0047's vocabulary and never-gated list and 0049's boundary rules
- Sources: `STACKRA-STUDY-2026-11-15.md` sections 5 and 8

## Context

ADR 0047 named four kinds of app (built in, add-on, connection, pack) and planned an index and an entitlement
gate. ADR 0049 asked each add-on for a hand-written manifest listing its permissions, events, tables,
downgrade and erase rules. Neither is built. Half of a manifest is facts the code already holds, and a fact kept
by hand drifts.

## Decision

1. **Facts are generated, decisions are written.** `tools/scripts/addon-facts.mjs` reads each add-on
   service's permissions, topics in and out, tables, file purposes and cache keyspaces into
   `apps/academorix/docs/src/internal/api/addons.json`. The manifest (`defineAddOn()` in `@academorix/domain`) keeps only decisions: `id`,
   `kind`, `entitlementKey`, `minimumPlan`, `meters`, entry points, `onDowngrade`, `onErase`. A check compares
   what a manifest claims with the facts.
2. **The catalogue row carries the app key** (`app` in `apps/academorix/docs/src/internal/api/actions.json`, ADR 0050), joined from the
   service.
3. **One server gate helper**, `assertApp(key)` beside `assertPlanFeature`, answers from the plan today and
   has the seams for purchase, trial and operator grant. `run` applies it as a stage when a declaration names
   `app`, after the permission and before idempotency.
4. **First manifests are data only:** payroll, live streaming and wearables. E-signatures are built in (D13),
   so they get none.

## Consequences

- Selling, switching off, downgrading and erasing an add-on read one row and one manifest.
- Nothing reads a manifest at run time until the gate is wired into `run` for a declared endpoint.
