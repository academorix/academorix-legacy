# 0066 — Oversight, regional cells and the Apps catalogue: a product of its own, in its academies' cell

- Status: Proposed
- Date: 2026-11-16
- Deciders: owner (16 Nov: "Demo at launch, backend follows"; data stays in the UAE, AI processing abroad
  allowed by the exception of 12 Nov 2026; the `services/oversight` go is still pending); Claude (design)
- Amends (proposed): ADR 0046 (regional cells), ADR 0010 decision 1 (the service groups)
- Builds on: ADR 0030, ADR 0047 (apps), ADR 0049 (add-on boundary), ADR 0007 (AI engine)
- Related: ADR 0056 and 0057 (realm hosts and the authority principal, branch `claude/signin-realms-48f164`),
  ADR 0060 to 0065, `apps/academorix/docs/src/internal/policies/dpia-oversight.md`

## Context

Oversight's customer is an authority, not an academy. It holds no academy's database; it reads what academies
report as suppressed figures and what an academy shares for an approved request (ADR 0061), from its own store
(spec rule 8: no live query into an academy). Three questions were open in the audit of 16 Nov: which cell it
runs in, whether it is an app in the Apps catalogue (ADR 0047), and how `services/oversight` gets built. Today:

- The demo is a static-assets Worker (`apps/oversight/wrangler.jsonc`, `academorix-oversight-demo` on
  `oversight-demo.academorix.com`) with `compliance: { pii: none }` in its manifest.
- ADR 0046's registry has `uae` (live, AWS `me-central-1`), `ksa` (coming) and `bhr` (planned); it has no
  European region. The contract types an authority's `dataRegion` as that registry's id. Both sample
  authorities are in `uae`; the second (CRYSO, country PT) is a labelled sample, because the registry has no
  region for it (`fixture/authorities.ts`).
- The Apps catalogue answers "does this academy have app X" per tenant (ADR 0047 section 5). An authority has
  no tenant (ADR 0057).

## Decision

1. **Where Oversight runs.** An authority and every academy that reports to it live in one regional cell: the
   authority's store, audit log, files, exports, map tiles and telephony are in that cell. The first cell is the
   UAE (`me-central-1`); the first authority (the sample NYSA) is there. CRYSO stays a labelled sample in
   `uae`; whether an authority outside the Gulf can be served, and from where, is open (DPIA question 6).
2. **Data residency and the AI exception.** Storage stays in the cell. The Assistant is the one exception:
   processing in the EU or the US is allowed (owner, 12 Nov 2026), only when the authority has agreed in
   writing where (`assistant.enabled`, `assistant.processedIn`), through `platform/ai` (ADR 0007: kill switch,
   redaction, credits), on reach-cut, suppressed figures, with nothing stored. Until a written zero-retention
   agreement exists the wording is "not used to train models", never "zero retention".
3. **Proposed amendments to ADR 0046.**
   - An authority has a region, a registry id, fixed at creation, like an academy (section 2).
   - Authority hosts (ADR 0056 realm hosts) are directory entries mapping host to region (section 3).
   - An official's account lives in the authority's cell only (section 5); no account is shared across cells.
   - Linking an academy to an authority in another cell is refused at onboarding with a stable code. The peer
     API (section 7: counts and ids on allow-listed shapes) could later carry suppressed figures between cells,
     but a named record is served from the academy's own cell, so cross-cell linking needs its own design.
   - Processor policy per region (section 8) covers the authority's map tiles, telephony, scan bucket and AI.
     The demo's public CARTO tiles send officials' viewport and IP to a US provider and are not allowed for real
     use; tiles move into the cell first.
4. **A product, not an Apps tile.** Oversight is not in the Apps catalogue, has no entitlement key and is not
   behind the gate of ADR 0047. Reasons: the buyer is an authority with no tenant, so the question "does this
   academy have it" has no subject; ADR 0049's boundary (an add-on has its own service, RLS and entitlement
   per academy) does not describe a service whose isolation dimension is the authority; and an academy's duty
   to report to its licensing authority must not sit behind a purchase (the spirit of ADR 0047 section 3). An
   academy's side of Oversight (the portal, sharing a record) is part of the core and never gated. How an
   authority is billed (`apps/oversight/src/screens/settings-plan.tsx` quotes fees outside Stripe) and who pays
   for its AI use (ADR 0038 credits are per member of an academy) are open.
5. **Demo at launch, then the backend** (owner, 16 Nov). The beta demo ships behind one switch on sample data,
   labelled "Beta preview · sample data" on every screen; the backend brief is the spec and ADR 0060 to 0065.
   No real official or figure is used before the DPIA is signed (row 21.12).
6. **The `services/oversight` plan.** One new directory, no edit of an existing service.
   1. Skeletons generated from `OVERSIGHT_ROUTES` (ADR 0062), imports of `@academorix/oversight-api/privacy`.
   2. The service first answers all 307 routes it owns (the contract has 353 calls; 44 are identity's and 2 tenancy's) from the fixture world kept in Postgres, in a beta environment
      only, starting from the mock server that already runs the fixture behind the wire protocol; the app flips
      to `VITE_OVERSIGHT_DATA=http` and the parity suite runs against the real server (row 21.2).
   3. Modules are then replaced one at a time with real implementations (the authority's profile first; officials
      and members are **identity's** and never copied: `/authority/members` and `/authority/invitations` are read
      through identity and the caller comes from `AuthData.authority`; then
      the figures store fed by each academy's versioned events, requests, cases, audit, files, exports, the
      Assistant), each ending in its isolation test (authority B cannot read A; reach by office and area; an
      authority principal sees no tenant table and a tenant member no authority table).
   4. The sample world is removed from a production build (`check-no-fixtures --dist`).
   It needs from other lanes: the authority principal (ADR 0057), the second RLS dimension in
   `@academorix/db`, the registered error codes (ADR 0063), CORS additions, audit-chain generalisation
   (ADR 0065) and the figures job. The owner's go for it is pending (row 21.7).
7. **Placement.** The seven groups of ADR 0010 do not fit an authority service. Recommended: an eighth group
   `services/oversight/` (matching `packages/academorix/oversight-api`), recorded as an amendment to ADR 0010
   decision 1 (and to ADR 0051 if the platform-foundations session proposes one).

## Consequences

- Oversight cannot serve an authority whose academies live in several cells until the cross-cell design exists.
- Two principal types and two RLS dimensions live in the platform; every service must refuse the other
  (ADR 0057's central guard).
- Billing, the Assistant's credits and tiles are decisions outside the code, each blocking real use.
- "Fixture on the server" gives early proof of the wire but is sample data and must never reach a production
  cell with a real authority.

## Alternatives considered

- **An add-on in the Apps catalogue.** Rejected (point 4).
- **A global Oversight cell serving all regions.** Rejected: residency; an authority's figures come from its
  academies' cell.
- **Pull figures live from each academy.** Rejected (spec rule 8): availability, residency and the
  cross-tenant risk of ADR 0030.
- **Build the real modules first and skip the fixture-on-server step.** Possible; it is slower to prove the
  wire and keeps the demo and the backend apart longer.

## Revival trigger

A European or Saudi authority; the platform's peer API gains figures shapes; the owner chooses to sell
Oversight through the console.

## Open questions for the owner

1. The go for `services/oversight` (row 21.7) and its placement (an eighth group, recommended).
2. Can an authority outside the Gulf be served at launch, and from which cell?
3. How is an authority billed, and who pays for its Assistant use?
4. Refuse an academy in another cell at onboarding (recommended), or design the peer API for it?
