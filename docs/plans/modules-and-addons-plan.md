# Plan: modules and add-ons

Status: plan only. Nothing here is built. Decisions: ADR 0047 (apps and the entitlement gate), ADR 0048
(modules), ADR 0049 (add-on boundary and manifest). Standards: `docs/standards/modules.md`,
`docs/standards/addons.md`. Written 2026-11-15 from the owner's direction of the same day.

The launch freeze of 2026-11-11 holds. Stage 1 is the only stage that happens before Oryx is live. Every
later stage starts with the owner's yes.

## Where the code is today (worktree, 2026-11-15)

- 44 Encore services in one app; none split into `api/`, `domain/`, `data/` or a `module.ts`.
- `@academorix/domain`: one package, 434 files in `src` (282 source, 149 tests, 3 fixtures), 24 folders
  plus 155 top-level files, imported by 1,463 source files.
- Gates: `assertPlanFeature` with two feature keys and one call site; one flag with a `plans` list; module
  flags per environment and per academy. No app-entitlement store, no add-on purchase (D28 not built).
- `shop` and `operations` are not in `pricing-catalogue.ts`.
- Boundary tooling: `turbo boundaries` tags (`pnpm boundaries`), `tools/scripts/check-package-shape.mjs`
  (`pnpm structure:check`), oxlint `import/no-cycle`. The first two are not called by any workflow, the
  pre-push script or `lefthook.yml`.

## Stage 1: documents only (now)

Done by this change: ADR 0047, 0048, 0049, the two standards, this plan, the ADR index.

Not part of stage 1, and waiting for the owner or the build lane:

- The answers to the open questions (end of this plan).
- Adding `shop` and `operations` to `pricing-catalogue.ts` and re-running the pricing calculator. The
  hand-over asks for it now; it is a code change, so it follows the freeze rule the owner sets for it.
- Changing own domain to a priced add-on on every plan (ADR 0047 section 7).
- Correcting the landing pricing row that shows safeguarding case management on Business and Enterprise
  only, once the owner confirms (ADR 0047, Open 1).

Exit: the documents are merged and every session is told that `modules.md` and `addons.md` exist.

## Stage 2: Shop and Operations, born in the new shape (right after Oryx)

Two add-ons built to ADR 0048 and ADR 0049 from the first commit. They prove the shape on new code, where
nothing has to move.

Before either starts:

1. **The entitlement gate, smallest useful version** (ADR 0047 section 5): the server helper, plan inclusion
   and operator grant as sources, the answer in the Member Config. Purchase is added when D28 is built;
   until then Shop and Operations are `after_launch` and reach an academy by plan inclusion (Business,
   Enterprise) or an operator grant.
2. **The Apps index** (ADR 0047 section 4) with its drift test.
3. **One pilot module resolved by Encore** (ADR 0048, risk 1): the naming and the `services/tsconfig.json`
   pattern, proven with `encore run --browser=never` and one Encore Cloud preview build.
4. **The registries the core needs** (ADR 0049 section 2): console navigation and routes, mobile routes, the
   Apps tile.
5. **The stock ledger decision**: Shop and Operations (inventory and stocktake) share one stock ledger. One
   add-on may not import the other, so the ledger is a core module or a contract (ADR 0049, Open 3).

### Shop builds on `services/money/commerce`

What commerce already has (from its code, `README.md` and `AGENTS.md`):

- **Products**: table `products` (migration 1, RLS ENABLE + FORCE) with `kind` (`membership`,
  `session_pack`, `camp`, `event`, `kit`), name, description, price in minor units, `variants text[]`
  ("sizes etc."), `return_window_days` for kit, `active`. Staff endpoints `GET` and `POST
  /commerce/admin/products`.
- **Orders**: one checkout for everything a family buys, with lines that carry a variant, an athlete, a
  quantity, a discount and tax. Status flow `draft → pending_payment → paid → fulfilled → completed`, with
  `cancelled`, `partially_refunded` and `refunded` (`ORDER_TRANSITIONS` in
  `packages/academorix/domain/src/commerce/orders.ts`). Staff create and quote orders (`POST
  /commerce/admin/orders`, `/orders/quote`), move them (`/orders/transition`) and take a desk payment
  (`/orders/:id/desk-payment`). A family lists and reads its orders (`GET /commerce/orders`) and pays
  (`POST /commerce/pay`).
- **Returns**: table `returns` with `resolution` (`refund` or `exchange`), `exchange_variant` and
  `window_ends_on`; rule `returnWindowEnd` and "Only kit and merchandise can be returned" in
  `commerce/refunds.ts`; a family requests one (`POST /commerce/returns`), staff advance it.
- **Discounts**: `discounts` and `discount_redemptions` (promo codes, the sibling rule), with staff
  endpoints.
- **Everything money**: tax invoices by business entity, the double-entry ledger, wallet credit, refunds
  with four-eyes approval, Academorix Pay direct charges on the academy's Stripe account, desk payments,
  ZATCA.

What commerce does not have, and Shop adds in its own service:

- Catalogue management beyond one row per product: photos, collections, a member price.
- **Stock**: no stock or inventory table exists in any service.
- A storefront in the app and on the academy's website, and a basket.
- **Checkout started by a family**: no family endpoint creates an order today; orders are created by staff or
  by other services.
- Fulfilment detail: `fulfilled` is one state; "ready", "handed over", pick-up at the academy or at training
  are not modelled.
- Kit order windows (collect orders until a date, one supplier order).

The line between them: **Shop owns the catalogue, stock, basket, fulfilment and order windows. Commerce keeps
orders, invoices, payments, refunds, returns and the ledger.** Shop creates an order by calling commerce, as
front-desk does for day passes, and listens for the order's payment. Shop never takes a payment or keeps a
balance (`services/money/commerce/AGENTS.md`). Whether the kit rows in `products` stay in commerce (Shop
refers to a product id) or the Shop catalogue becomes the source and commerce keeps a price snapshot on the
order line is the first design question for the build lane. Guardians and adult athletes buy; a child never
does (owner, 2026-11-15). The nearest existing rule is commerce's payer check for bookings (`checkPayer`:
the child's guardian, or the athlete's own login); whether it refuses an under-18 athlete's own login is to
confirm before Shop relies on it.

### Operations

Staff tasks and checklists, the duty rota, inventory and stocktake. No table for any of them exists today
(the only rota is safety's `dsl_rota`, which is child safety and stays in the core). It is a new service and
module with no existing code to build on. Its duty rota must not become the source for who is on duty for a
child: on-duty rules for medical access and pickup stay in `services/care/safety`.

Exit of stage 2: both add-ons pass the `addons.md` checklist, and the boundary check (below) reports no core
import of either.

## Stage 3: split `@academorix/domain` by folder

ADR 0048 section 5. Pure rules only; no service changes.

1. Inventory: assign the 155 top-level files; list folder-to-folder imports; settle cycles.
2. Correct `docs/standards/package.md` (the `domain-<group>` rows) in the same change that creates the first
   package.
3. Move `core` first, then folders by fewest inbound imports. One package per PR, scripted
   (`tools/scripts/codemods/move.mjs`).
4. `@academorix/domain` re-exports everything. No importer changes.
5. Measure after the first three packages: typecheck and build time, the console bundle against its budget,
   the mobile bundle. Stop and review if any is worse.

Exit: every folder is a package, `@academorix/domain` is re-exports only, the figures are recorded here.

## Stage 4: move service logic into modules, one service at a time

Only when a service is next touched for product reasons, never as a campaign. Lowest risk first:

| Order | Service | Why here |
| --- | --- | --- |
| 1 | `services/coaching/wearables` | Already its own service, database, topics, erasure and isolation test; already an add-on in the catalogue. Gets the first manifest |
| 2 | A small core service with few tables (to choose: `academy/calendar-sync` or `insights/reports` were the Wave C pilots in row 14.23) | Proves the thin shell on core code |
| 3 | Payroll, in place inside `services/money/finance` | Manifest and gate first; a service split only if finance is reworked (ADR 0049 section 5). Needs the grandfathering answer first |
| 4 | Live streaming, in place inside `services/comms/community` | With community's release |
| last | `services/money/commerce`, `services/care/safety`, `services/care/medical`, `services/platform/identity`, `services/platform/tenancy` | Money, child safety and sign-in. Highest risk, most rules already in the domain package, least gain from moving soon |

E-signatures are built in (D13) and are not on this list as an add-on.

Each conversion: use-cases move behind ports, the service keeps its declarations, the generated client and
the API inventory are unchanged, `isolation.test.ts` still passes through the endpoints.

Exit: none. This stage has no end date; a service that is never touched is never converted.

## Stage 5: the boundary check goes from report to fail

When stages 2 and 3 are done and the report has been at zero findings for the rules below for two weeks.

## The boundary check (proposal, not installed)

**Nothing in this section is added to CI or to any config by this plan.**

What the repo already uses, and what each can and cannot do:

| Tool | Level | Fit |
| --- | --- | --- |
| `turbo boundaries` (`turbo.jsonc` tags `app`, `lib`, `service`) | workspace package | Good for package-to-package rules. Blind inside `services/`, which is one workspace, and blind to subpaths (`.` against `./node`). Its current result is unverified: it is not run in CI, and the `lib` rule's `dependents.allow` lists `app` and `lib` but not `service` (to confirm) |
| `tools/scripts/check-package-shape.mjs` | file imports, by regex over sources | Already has report-only rule ids (`REPORT_ONLY`), `--strict` and `--json`, and already reports one boundary (the figentra family never imports the academorix family) |
| oxlint `no-restricted-imports`, `import/no-cycle` | file | Good for in-editor feedback on fixed patterns; cannot express "core" against "add-on" without a list |

Proposal: **extend the repo's own script, in the same report-first way it already works**, and use turbo
tags as a second, coarser net.

1. A sibling script `tools/scripts/check-boundaries.mjs`, sharing the source walker of
   `check-package-shape.mjs`, reading the add-on list from the manifests (ADR 0049). Rule ids:
   - `module-deep-import`: an import of another module's path other than its `.` export.
   - `client-imports-node`: anything under `apps/` importing a module's `./node`.
   - `module-imports-encore`: a module importing `encore.dev`, `~encore/*`, `services/` or `apps/`.
   - `core-imports-addon`: a core package, service or app shell importing an add-on's package, its service
     folder or its `~encore/clients` member.
   - `addon-imports-internal`: an add-on importing a core module's `./node`, a core service's files, or
     another add-on.
   - `service-imports-service`: a service importing another service's files other than a `Topic` from its
     `events.ts` (the existing rule in `docs/standards/backend-events.md`).
2. **Report-only first**: exit code 0, a findings table on the pull request and `--json` for a count over
   time. A root script `pnpm boundaries:check` when it is installed; it would run next to `structure:check`.
3. Turbo tags `core`, `module` and `addon` added to the new packages' `turbo.jsonc`, with `addon` denied as a
   dependency of `core` and `module`. This catches a `package.json` dependency in the wrong direction before
   any import exists.
4. **Stage 5 switch**: move the rule ids out of the report-only set one at a time, starting with
   `core-imports-addon` and `client-imports-node`, and run with `--strict` in CI's verify job. An oxlint
   `no-restricted-imports` pattern for `./node` in `apps/**` is added at the same time for editor feedback.
5. Optional, later: a removal drill for one add-on (ADR 0049 section 3) as a scheduled job, not on every
   pull request.

One known finding the report would start with: `check-package-shape.mjs` already reports family-direction
findings, and 28 files under `packages/figentra` import `@academorix/domain` today. They are outside this
plan (row 14.10) but will be in the first report.

## Risks carried by the plan

See ADR 0048 "Risks" (Encore's parser, tenant context, the test cluster, bundle size, build time, cycles).
Two more belong to the plan itself:

- **Stage 2 depends on a gate that depends on D28.** Without purchase, the new add-ons can only reach
  academies by plan inclusion or operator grant. That is enough to build and pilot, not to sell on Starter
  and Pro.
- **Stage 4 never finishing is acceptable**, but the mixed state must stay visible: the module standard's
  status line and this plan record which services are converted.

## Open questions for the owner

1. Does Oryx sell kit on day 1? If yes, Shop (or a first slice of it) moves before the launch, as a freeze
   exception.
2. May `shop` and `operations` be added to `pricing-catalogue.ts` now (data only, `after_launch`), or after
   Oryx with the rest?
3. Safeguarding case management on the landing pricing page: Business and Enterprise only (the page today)
   or every plan (the rule, and the server today)?
4. Own domain at AED 29.00 on every plan: what do current Pro, Business and Enterprise academies keep, and
   from when?
5. Payroll is on for every academy and priced on Starter and Pro in the catalogue: grandfather current
   academies when the gate reaches it?
6. Is the academy community built in or an add-on?
7. Where do app entitlements and purchases live: tenancy, or a new billing service (D28)?
8. May a trialing academy try a priced add-on?
9. Do sales-provisioned academies (no plan record) keep "everything included" once add-ons are sold?
10. Is an at-cost background check and an AED 5.00 optional identity check compatible with "child safety is
    never an add-on"? (The catalogue's reading: yes, required checks are free.)
