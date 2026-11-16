# website

Ops > Website backend: promotions, status chips, providers and the versioned price catalogue, plus the
public read endpoints the marketing site uses. See `AGENTS.md` for the rules and `migrations/` for the tables.

## Operator endpoints (auth: operator, second factor; read = any operator, write = capability `website`)

| Method + path | Purpose | Step-up | Reason |
| --- | --- | --- | --- |
| GET `/website/operator/promotions` | list (`state`, `kind`, `path`, `q`), clash info | | |
| GET `/website/operator/promotions/:id` | one | | |
| GET `/website/operator/promotions/:id/history` | change history | | |
| GET `/website/operator/placeholders` | live values of `{price}` `{months}` `{placesLeft}` … for the editor preview | | |
| POST `/website/operator/promotions` | create a draft (`key` + fields) | | |
| PUT `/website/operator/promotions/:id` | edit a draft; editing a live one makes a new draft revision | | |
| POST `.../:id/submit` | draft -> submitted | | |
| POST `.../:id/approve` | submitted -> approved (a different operator) | yes | yes |
| POST `.../:id/reject` | submitted -> rejected | | yes |
| POST `.../:id/pause`, `/resume`, `/end` | approved <-> paused, end | yes | yes |
| GET `/website/operator/status`, `/status/history` | chips, history | | |
| PUT `/website/operator/status` | set a chip | yes | yes |
| GET `/website/operator/providers`, `/providers-history` | providers with locked product status, owner gaps | | |
| PUT `/website/operator/providers/:key` | edit site fields | yes | yes |
| GET `/website/operator/catalogue` | overview: flag, in force, versions | | |
| POST `/website/operator/catalogue/import` | version 1 from the code book, as a draft | | |
| POST `/website/operator/catalogue/versions` | new draft from the current version (`basedOn`, `note`) | | |
| GET/PUT `/website/operator/catalogue/versions/:version` | read (with problems) / edit a draft (`set` by dotted key, or `content`) | | |
| GET `.../versions/:version/diff`, `/checks`, `/validate`, `/stripe-dry-run` | changed keys, the six publish checks, blocking problems, Stripe report | | |
| POST `.../versions/:version/submit`, `/approve`, `/reject`, `/schedule`, `/cancel` | the state machine | approve, schedule, cancel | approve, reject, schedule, cancel |
| GET `/website/operator/catalogue/history` | change history | | |

## The six publish checks (price catalogue)

1. complete: every plan, add-on, pack, meter, trial and founding offer is present, in whole minor units.
2. governance: the code's own rules (`catalogueProblems`: G2 / G3 / G4, plan prices vs `ACADEMY_PLANS`, add-on seats).
3. charged: plan prices, founding terms and trial equal what billing charges (until billing reads the record).
4. stripe: the Stripe dry run is clean (unique lookup keys, whole positive amounts). A failed dry run blocks.
5. effective_date: the 1st of a month at 00:00 Dubai time, at least 30 days away.
6. second_operator: approved by a different operator than the submitter.

Submit and approve enforce 1-4; schedule enforces all six. Prices change at midnight Dubai time (UTC+4).

## Public endpoints (no sign-in, `Cache-Control: public, max-age=60`, rate limited per visitor)

`GET /website/public/promotions?path=&locale=&currency=`, `GET /website/public/catalogue`,
`GET /website/public/status`, `GET /website/public/providers`.

## Owner steps

1. Put an operator on the roster with `website` (Ops > Roster; the roster capability list now has it).
2. The seeded promotion `founding_announcement` is a DRAFT with no start date. To show it: an operator with
   `website` edits it (add a start; add Arabic and Russian words), submits it, and a DIFFERENT operator approves.
3. Version 1 of the price catalogue: an operator runs `POST .../catalogue/import`, then submit, a second
   operator approves, schedule. Nothing reads the record until step 4.
4. The flag `billing.catalogue.fromRecord` stays OFF until "Before the flag" is done. Turning it on today
   only changes the public site and the promotions' placeholders, not what billing charges.
5. Provider site fields (Unifonic and Twilio are subprocessors because the code sends through Academorix's managed accounts; Intercom is locked to "never"; both are shown locked in Ops): seeds mark Anthropic, Amazon Bedrock, Expo, Resend and AWS as subprocessors. Resend
   has no processing location yet. Owner answers of 2026-11-16 (migration 5): Stripe and Cloudflare are
   subprocessors (yes) but where they process is NOT known, so their locations stay empty and they stay in the
   Ops "owner gaps" report until the owner fills them (never guess one). Resend is our own email provider
   (Live, a subprocessor); "connect your own Resend" is the separate `resend_byo` entry (Coming). WhatsApp is
   Coming, Google Calendar is Live, Intercom is a Coming support desk (never a provider or subprocessor of
   ours). Fill the locations from Ops.
6. Add-ons that say Live (migration 5): chips `/pricing/add-ons/{own-domain,payroll-wps,shop,operations}` are
   seeded Live (and `/product/shop`). The landing reads them over the price book (the price book is the build
   lane's; when it says `live` for them the two agree). The founding bar never shows on the page its link
   leads to (`/founding`): the seed excludes it and `public.ts` drops a bar whose link equals the page.

## Before the flag (billing is NOT rewired)

Billing charges plan prices from `PRICE_BOOK_VERSIONS` (`@academorix/domain` price-books), the founding
offer and its lock from `FOUNDING_OFFERS`, and the trial from `TRIAL_DAYS`. Before the flag is turned on in
production, each reader below must take the catalogue from `catalogueInForce` (and the price-book version
numbering pinned on subscriptions must be reconciled with catalogue versions), then `BILLING_READS_RESOLVER`
in `catalogue-rule.ts` becomes true. Readers are listed in the build report (file:line).

Existing subscribers keep their price: a subscription pins its quote (book, version, currency) and
`priceQuote` honours the pin while that version exists; a founding academy keeps its offer for `lockMonths`
from the grant (`offerActive`, `offerLockedUntil`); a re-quote (`tenancy/ops.ts`, `country-guard.ts`) moves
a subscription to the target book at its founding price inside the lock. A new catalogue version creates
new Stripe prices (lookup keys carry version and amount); it never edits one.

Stripe sync (not built): `stripeCatalogueObjects(book, version)` builds the objects; `catalogueStripeDryRun`
reports what would be created. The real sync would create them through the billing provider
(`tenancy/billing-provider.ts`, next to `price()`), on approval or at the effective date.
