# 0047 — Apps: built in, add-on, connection, pack; one catalogue, one entitlement gate

- Status: Proposed; sections 4 to 6 superseded by ADR 0053. The owner decided the vocabulary, the add-on test, the never-gated list, the own-domain
  price and the two new add-ons on 2026-11-15 (sections 1 to 3, 7 and 8). The catalogue index and the gate
  (sections 4 to 6) are a design; nothing in them is built.
- Superseded by: ADR 0053 (sections 4 to 6), 2026-11-16
- Amendment accepted: 2026-12-02 (ACA-2984, accepted by the CTO), the inbound webhook standard for Connections
  and partner apps (see "Amendment: inbound webhook standard" below). Proposed 2026-12-01
- Date: 2026-11-15
- Deciders: the owner (decisions of 2026-11-13 to 2026-11-15); Claude (design)
- Builds on: pricing decisions D1 to D29 (`packages/academorix/domain/src/pricing-catalogue.ts`), row 20.40
  (plan features), spec 042 (flag catalogue and Member Config)
- Related: ADR 0048 (modules), ADR 0049 (add-on boundary and manifest), ADR 0020 (session entitlements in
  commerce, a different use of the word "entitlement"), `apps/academorix/docs/src/internal/standards/addons.md`,
  `cbc6fc6270:docs/plans/modules-and-addons-plan.md`
- Launch freeze: this record changes no code. Every change it names is work for the build lane after Oryx is
  live, unless the owner says otherwise.

## Context

The owner wants one marketplace called Apps and one answer to "does this academy have app X". Today the
facts are spread over several files that do not reference each other. Everything below was read in the
worktree on 2026-11-15.

### What `pricing-catalogue.ts` holds

`packages/academorix/domain/src/pricing-catalogue.ts` is "seed version 1" of the pricing catalogue
(`PRICING_CATALOGUE_VERSION = 1`, `PRICING_DECIDED_ON = "2026-11-15"`). It is pure data and pure functions:

- `METERS`: 21 usage meters with their unit, rounding, Stripe meter name, shared allowance and overage price.
- `ADD_ONS`: 21 add-on definitions (`AddOnId`), each with a price or inclusion per plan (`perPlan`), a
  `minimumPlan`, a billing shape, `onDowngrade` and a `launchState`.
- `PLAN_CATALOGUE` and `TRIAL_CATALOGUE`: capacity, allowances and included add-ons per plan, read from
  `ACADEMY_PLANS` (`academy-plans.ts`).
- `PACKS`: 10 prepaid packs (SMS, WhatsApp, stream minutes, storage). The AI credit and video packs are not
  here: they are `AI_TOP_UP_PACKS`, `SIDEKICK_PACKS` and `VIDEO_PACKS` in `ai-top-ups.ts`.
- The month rater (`rateMonth`, `cappedMonth`), the governance checks (`catalogueProblems`) and the Stripe
  object list (`stripeCatalogueObjects`).

Three facts about it matter here:

1. **`AddOnDefinition.kind` is not the four tile kinds.** Its values are `feature`, `capacity`, `service`,
   `one_off`, `usage` and `connection`: the commercial shape of an add-on. No entry in `ADD_ONS` uses
   `connection`. There is no `built_in` or `pack` value. The hand-over text that names
   `AddOnDefinition.kind` as the home of "built in, add-on, connection, pack" is wrong on this point.
2. **`launchState` today:** `live` on 3 entries (`basic_look`, `e_signatures`, `developer_api`), `soon` on 15,
   `after_launch` on 1 (`ads_connector`), `unlisted` on 2 (`sms_sender_ae`, `sms_sender_sa`). The code comment
   says every priced add-on is `soon` until its purchase flow ships (D28).
3. **Nothing in `services/` reads it.** The only readers outside the package are
   `apps/operator/src/screens/prices.tsx` (the Ops price list) and
   `apps/web/lib/marketing/content/docs/pricing.ts` (the landing pricing page). The file header says it is
   "the seed and pinned fallback of the catalogue `services/money/billing` will own (D28)". There is no
   `services/money/billing`: `services/money/` holds `commerce` and `finance` only.

### What `integrations.ts` holds

`packages/academorix/domain/src/integrations.ts` (also exported as `@academorix/domain/integrations`) lists
9 integrations an academy can connect: `stripe`, `unifonic`, `twilio`, `calendar`, `footbar`, `whatsapp`,
`resend`, `webhooks`, `accounting`. Each has a category, the capabilities it unlocks, a console
`configurePath` and an optional `soon: true`. The file also derives each one's state (`connected`,
`attention`, `available`) from the owning service's answer. Its only readers are three files under
`apps/console/src/components/dashboard/settings/` (the Connectors registry, its state hook and
`pay-parts.tsx`). It holds no price and no plan.

### Where the two overlap or disagree

The two files do not import each other and share no ids.

| Subject | `integrations.ts` | `pricing-catalogue.ts` | Elsewhere in the code |
| --- | --- | --- | --- |
| WhatsApp | `whatsapp`, `soon: true` | add-on `whatsapp_number` (`soon`), whose `freeSubstitute` names "the academy's own WhatsApp Business account (a free Connection, billed by Meta)"; 7 WhatsApp meters; 2 packs | `services/platform/notifications/whatsapp-send.ts` sends through Academorix's own Meta account (ADR 0003, Accepted). The managed channel has code; the academy-owned Connection does not (to confirm) |
| Email | `resend`, `soon: true` | add-on `email_sender` (`soon`); meter `email.bulk` | Resend and Amazon SES are Academorix's own providers (`ResendApiKey`, `ses-webhook.ts`), not an account the academy owns. Whether an academy-owned email provider is a Connection at all is open |
| SMS | `unifonic`, `twilio` (connectable) | `sms_sender_ae`, `sms_sender_sa` (`unlisted`), whose `freeSubstitute` names the academy's own Unifonic or Twilio account; 2 SMS meters; 4 packs | BYO credentials in `services/platform/settings` |
| Wearables | `footbar` (connectable) | add-on `wearables` (`usage`, `soon`); meter `wearables.connected_athletes` | module flag `wearables` (off for pilot academies) in `packages/academorix/api/src/flags.ts`; service `services/coaching/wearables` |
| Accounting | `accounting`, `soon: true` | nothing | no accounting provider code found (to confirm) |
| Ads | nothing | add-on `ads_connector` (`after_launch`) | `apps/academorix/docs/src/internal/standards/ui.md` names Ads and Accounting as apps with providers inside |
| Developer access | `webhooks` (connectable) | add-on `developer_api` (Business and Enterprise, `live`); meter `api.requests` | to confirm whether outbound webhooks are part of the Developer API app or free on every plan |
| Own domain | nothing | add-on `own_domain`: Starter AED 29.00, included on Pro, Business and Enterprise | plan feature `customDomains` on Pro, Business and Enterprise (`ACADEMY_PLANS[*].features`); see section 7 |
| Extra academy, extra branch | nothing | add-ons `extra_academy`, `extra_branch` | the same prices again in `ACADEMY_PLANS[*].organization.addOnMonthlyMinor` (to confirm that a test pins the two equal) |
| Packs | nothing | `PACKS` | AI and video packs in `ai-top-ups.ts`; purchases stored by tenancy (below) |

So "one catalogue" is not true today. A tile in the Apps marketplace would have to be assembled from
`ADD_ONS`, `PACKS`, `ai-top-ups.ts`, `INTEGRATIONS`, `ACADEMY_PLANS[*].features`, the flag catalogue and the
console's Connectors registry.

### How "does this academy have X" is answered today

There is no single gate. There are four partial ones:

1. **`assertPlanFeature(plan, feature)`** in `services/lib/plan-limits.ts`. `PlanFeatureKey` has two values,
   `academyBranding` and `customDomains` (`academy-plans.ts`). It has one call site:
   `services/platform/tenancy/domains.ts` (custom domains). A refusal is `failed_precondition` with the code
   `plan_feature_not_included` and a field error `{ field: "plan_feature", message: <feature> }`.
2. **The flag catalogue's `plans` list** (`FlagDefinition.plans` in `packages/academorix/api/src/flags.ts`).
   Exactly one flag sets it: `academyBranding`, from `plansWithFeature("academyBranding")`. `planModules` and
   `planCapabilities` are read by `services/platform/config/compose.ts`, which builds the Member Config the
   console and the mobile app receive, and by `services/platform/tenancy/branding.ts` and `theme.ts`. No
   module flag lists plans, so every module is on every plan.
3. **Module flags** (`MODULE_FLAGS`, same file): a default per environment, an operator override per academy,
   and the business type narrowing (`businessTypeModules`). This is a switch ("is it turned on here"), not a
   purchase. `payroll` is on by default in production; `wearables`, `community`, `marketing`, `safeguarding`,
   `raiseConcern`, `medicalRecords`, `identityDocuments` and `globalIds` are off by default in production.
4. **Limits and allowances**: `assertPlanRoom`, `assertStorageRoom` (`services/lib/plan-limits.ts`), the AI
   and video allowances (`academy-plans.ts`, `services/platform/ai`).

What is stored about what an academy pays for (`services/platform/tenancy/migrations`): `tenant_plans`,
`tenant_subscriptions`, `ai_credit_top_ups`, `video_top_ups` with `video_top_up_spends`, and
`founding_offer_grants`. `services/platform/tenancy/org-billing.ts` quotes add-on seats for extra academies
and branches as a preview. **No table records that an academy has bought add-on X, and no endpoint sells
one.** Add-on purchase (pricing decision D28) is not built. The Ops price list says so in its own copy
(`ops.prices.notOnSale`: "No academy can buy an add-on until its purchase flow ships").

Two rules of today's code that the gate must keep on purpose or change on purpose:

- `plan === null` (an academy provisioned by sales, no plan record) includes every feature and never hits a
  limit (`planHasFeature`, `assertPlanRoom`).
- A trial runs on Pro's features and limits (`TRIAL_PLAN`), with its own smaller AI and video allowances.

### The word "entitlement"

The code already uses it twice: session units a family holds (`entitlement_grants` and the `entitlements/`
folder in `services/money/commerce`, ADR 0020) and "Plan Entitlements" in the flag catalogue. This record
says **app entitlement** for "this academy has this app" and leaves the other two alone.

## Decision

### 1. The vocabulary (owner, 2026-11-15)

There is one marketplace, called **Apps**. An add-on is one kind of app, not a second place. Every tile is
exactly one of four kinds:

| Kind | Meaning | Who bills | Examples in today's code |
| --- | --- | --- | --- |
| **Built in** | Part of every plan. Never bought, never removed | nobody | `basic_look`, `e_signatures` (included on all four plans); every module the never-gated list covers |
| **Add-on** | A paid Academorix feature or service. A plan may include it | Academorix | `white_label`, `payroll`, `live_streaming`, `branded_app`, `premium_support` |
| **Connection** | A link to an outside account the academy owns. Free to connect | the provider bills the academy | `stripe`, `unifonic`, `twilio`, `calendar`, `footbar`, `webhooks` in `INTEGRATIONS` |
| **Pack** | More of something counted | Academorix, prepaid | `PACKS`, `SIDEKICK_PACKS`, `VIDEO_PACKS` |

Partner apps are a later fifth kind and are out of scope here.

The tile kind is a new field. It is not `AddOnDefinition.kind`, which stays the commercial shape of an add-on
(feature, capacity, service, one-off, usage). The unused `connection` value of `AddOnDefinition.kind` should
be removed when the catalogue is next versioned, so the word has one meaning.

### 2. The test: add-on or built in (owner, 2026-11-15)

- It is an **add-on** if only some academies need it, or it costs Academorix money per academy, or it is a
  business in itself.
- It is **built in** if an academy cannot run a normal day or keep a child safe without it.

When both seem true, built in wins. Precedent: e-signatures are included on every plan because consents and
pickup authorisations ride on them (D13, comment on `e_signatures` in `pricing-catalogue.ts`).

### 3. Never an add-on, never gated (owner, 2026-11-15)

**Child safety, sign-in security, data export and Arabic are never add-ons.** For these four:

- No plan check, no purchase check and no app-entitlement check stands in front of them. They do not ask the
  gate, so a gate failure cannot lock them.
- No meter stops them. Where a safety action has a cost, the catalogue already says it is not billed when a
  rule requires it (`freeWhenRequired` on the `checks.identity` meter, D10).
- A lapsed plan does not close them. Commerce already keeps registers open while an academy is paused
  (`services/money/commerce/AGENTS.md`: "Registers stay open then (child safety)").
- They never appear in the Apps marketplace as something to buy.

Three places in today's repo sit close to this rule. None is changed by this record; each is listed under
Open:

- The landing pricing page shows "Safeguarding case management & full access log" on Business and Enterprise
  only (`apps/web/lib/marketing/content/docs/pricing.ts`, the row at line 406). The server has no such plan
  gate: no module flag lists plans.
- The module flags `safeguarding`, `raiseConcern` and `medicalRecords` are off by default in production for
  pilot academies (owner decision P-2, 2026-11-10). That is an operator switch, not a plan gate.
- `background_checks` is a usage add-on sold at cost (D9), and optional identity checks cost AED 5.00 (D10).

### 4. One catalogue (design, not built)

`pricing-catalogue.ts` stays the source for prices, plans, meters and packs. `integrations.ts` stays the
source for Connections. A new **Apps index** in the same package lists every tile once and points at them:

- `id`: the app key, stable, lower snake case. It is also the entitlement key.
- `tile`: `built_in`, `add_on`, `connection` or `pack`.
- a reference to its definition: an `AddOnId`, an `IntegrationId` or a pack id.
- where one app has both a paid part and a free Connection (WhatsApp, SMS, wearables), one tile with the
  providers inside it, as `apps/academorix/docs/src/internal/standards/ui.md` already says ("an app is a capability priced once; providers
  connect inside it").

Rules for the index:

1. Everything an academy can have, buy or connect appears in it exactly once.
2. `ACADEMY_PLANS[*].features`, the flag catalogue's `plans` lists, the console's Connectors registry, the Ops
   price list and the landing pricing rows are derived from it or checked against it by a test. A drift is a
   test failure, in the way `catalogueProblems()` already fails on a pricing drift.
3. A published catalogue version is never edited (the existing rule in the file header). Adding an app is a
   new version.
4. The index is core. It never imports an add-on's code (ADR 0049); an add-on's manifest refers to its id.

Which service will own the stored, versioned catalogue (the comment names `services/money/billing`, which
does not exist) is open.

### 5. One gate (design, not built)

One question, asked the same way everywhere: **does this academy have app X?**

The answer, computed on the server:

```
{ has: boolean,
  source: "plan" | "purchase" | "trial" | "grandfathered" | "contract" | "operator" | null,
  until: <date or null>,
  launchState: "live" | "soon" | "after_launch" | "unlisted" }
```

Resolved in this order:

1. **Plan inclusion**: `perPlan[plan].kind === "included"` in the catalogue.
2. **Purchase**: an active purchase of the add-on on the academy's subscription. This needs the store that
   does not exist yet (D28).
3. **Trial**: a trialing academy has what the trial plan includes. Whether a trial may also try priced
   add-ons is open.
4. **Grandfathering**: an academy keeps what its pinned catalogue version gave it until it changes plan. The
   precedent is `ALLOWANCES_FROM_VERSION` in `academy-plans.ts`.
5. **Contract**: an Enterprise Order Form (`perPlan.enterprise.kind === "contract"`).
6. **Operator grant**: a Platform Operator gives one academy an app (a pilot, a goodwill grant), audited.

Rules:

- **Services**: one helper beside `assertPlanFeature` in `services/lib/` (working name `assertApp(key)`).
  The plan comes from tenancy for the tenant in AuthData, never from client input (AGENTS.md rule 10). A
  refusal is `failed_precondition` with a stable code and one field error, in the shape `plan_feature` uses
  today, so the apps can show one upgrade prompt. `assertPlanFeature` and `PlanFeatureKey` become callers of
  it and are then removed.
- **Console and mobile**: they read the answer from the Member Config (`services/platform/config`), which
  already carries the plan's modules and capabilities. They hide what the academy does not have and never
  recompute it (AGENTS.md rule 5). The server check is the one that counts.
- **Built-in apps and the never-gated list do not call the gate.**
- **A flag is not an entitlement.** A module or capability flag answers "is it switched on in this
  environment or for this academy" (rollout, pilot, kill switch). The gate answers "does the academy have
  it". Something is usable when both say yes, which is what `enabledModules` already computes.
- **If the plan cannot be read**, an add-on answers no (the Member Config already returns no modules when the
  plan read fails). The never-gated list is unaffected because it never asks.
- **`plan === null`** keeps today's meaning (everything included) until the owner decides otherwise.
- **`launchState` other than `live`** answers no, except for an operator grant.

Where the purchase and grant rows live is open: with the subscription in `services/platform/tenancy` (where
`tenant_plans` and the top-up tables are today) or in a new billing service (D28).

### 6. `launchState` drives the wording

`launchState` in the catalogue is the only source for whether something is on sale:

| `launchState` | Landing site | Ops | Academy console | Gate |
| --- | --- | --- | --- | --- |
| `live` | shown as available | on sale | can be used, or bought once purchase exists | by plan, purchase, trial |
| `soon` | "Coming soon", with no price promise | "Not on sale yet" | "Coming" (wording to confirm with design) | no |
| `after_launch` | "Coming soon", or not shown (to confirm) | "Not on sale yet" | not shown, or "Coming" (to confirm) | no |
| `unlisted` | not shown | hidden from the price list | not shown | no |

Today: the landing page prints "Coming soon" (`SOON` in `apps/web/lib/marketing/content/docs/pricing.ts`) and
Ops prints "Not on sale yet" (`ops.prices.notOnSale`) and hides `unlisted` entries. The academy console has
Settings → Connectors (the `INTEGRATIONS` directory) and no Apps marketplace screen; its existing
`console.apps.*` strings are the "Get the apps" download page, a name the marketplace must not collide with.
The rule from here on: no surface keeps its own list of what is coming.

### 7. Own domain is a priced add-on on every plan (owner, 2026-11-15)

Decided: an academy's own domain is an add-on at **AED 29.00 a month on every plan**. No plan includes it.

Today's code still includes it from Pro. The build lane changes these; this record does not:

- `ADD_ONS.own_domain.perPlan` in `pricing-catalogue.ts`: Starter is priced at 2,900 fils (SAR 2,900
  halalas, USD 900 cents); Pro, Business and Enterprise are `included`.
- `ACADEMY_PLANS` in `academy-plans.ts`: `features` holds `customDomains` on Pro, Business and Enterprise, and
  two comments say "own domain from Pro".
- `assertPlanFeature(plan, "customDomains")` in `services/platform/tenancy/domains.ts`.
- The landing pricing row "Your own domain for sign-up" (Coming soon on Starter, included on the other three).
- The tests that pin the above (`pricing-catalogue.test.ts`).

Because add-on purchase is not built, the change needs a decision on what a Pro, Business or Enterprise
academy gets between the change and the day purchase ships, and on academies that already use a domain
(Open).

### 8. Two add-ons approved for after launch (owner, 2026-11-15)

Decided, **not yet in `pricing-catalogue.ts`** (`AddOnId` has no `shop` or `operations`):

| Id | What it is | Starter and Pro | Business and Enterprise | Launch state when added |
| --- | --- | --- | --- | --- |
| `shop` | Kit and equipment shop | AED 99.00 a month | included | `after_launch` |
| `operations` | Staff tasks and checklists, duty rota, inventory and stocktake | AED 79.00 a month | included | `after_launch` |

- Shop takes **no cut of sales** beyond the plan's card fee (`payFeeBps` in `ACADEMY_PLANS`).
- SAR and USD follow the catalogue's rule (SAR uses the AED digits, D11; USD = AED ÷ 3.6725 × 1.0298, flat
  prices rounded up to the dollar, D12). By that rule Shop would be SAR 99.00 and US$28.00, Operations SAR
  79.00 and US$23.00: to confirm when the build lane adds them and re-runs the pricing calculator.
- Both are born in the shape of ADR 0048 and ADR 0049 (plan stage 2).

## Consequences

- One word list for the site, Ops, the console, the app, sales and the code. "Add-on" stops meaning "anything
  with a price".
- Until the gate exists, the honest state is: two plan features are enforced, every module is on every plan,
  and priced add-ons cannot be bought. Documents and screens must not say otherwise.
- `payroll` is the clearest gap between price list and product: the catalogue prices it on Starter and Pro,
  and the module flag has it on for every academy. Turning the gate on for it is a product change for
  existing academies and needs the grandfathering rule first.
- The Apps index adds one more file to keep true; the drift test is what makes it the single source instead
  of a fourth copy.
- The gate adds one tenancy read to add-on endpoints. Services already read the plan this way where they
  enforce limits (`tenancy.planOf`), and the Member Config already carries the plan's answer to the clients.

## Open

1. **Safeguarding on the landing page.** The pricing page lists safeguarding case management as Business and
   Enterprise; the server does not gate it by plan; the owner rule says child safety is never gated. Which is
   corrected: the page (recommended), or is "case management" a paid depth on top of a free base?
2. **P-2 and the never-gated rule.** Do `safeguarding`, `raiseConcern` and `medicalRecords` stay off by
   default for pilot academies?
3. **Paid checks.** Is an at-cost background check (D9) and an AED 5.00 optional identity check (D10)
   compatible with "child safety is never an add-on"? The catalogue's reading is yes: required checks are
   free.
4. **Own domain transition.** What do Pro, Business and Enterprise academies get until purchase ships, and
   are academies that already have a domain grandfathered?
5. **Where app entitlements live**: tenancy, or a new billing service (D28).
6. **Trials and add-ons**: may a trialing academy try a priced add-on?
7. **`plan === null`**: do sales-provisioned academies keep "everything included" once add-ons are sold?
8. **Email and WhatsApp as Connections**: is an academy-owned email provider a Connection at all, and when
   does the academy-owned WhatsApp account become one?
9. **Webhooks**: free Connection on every plan, or part of the Developer API app?

## Revival trigger

Revisit when add-on purchase (D28) is designed, when the first partner app is proposed, or when the owner
changes the never-gated list.

## Amendment: inbound webhook standard (Accepted, 2026-12-02, ACA-2984)

- Status: **Accepted** by the CTO on 2 December 2026 (proposed 1 December 2026). The verifier below exists in code;
  no Connection uses it yet (see "Later work").
- Asked by: the owner, 1 Dec 2026: "should the Apps marketplace be the answer to Footbar not signing its webhooks?"
- Builds on: ADR 0022 (outbound webhooks, Standard Webhooks signing), Footbar fixes F6 (`61ad118b0d`) and F1.

### Context

Each Connection that receives deliveries from a provider checks them its own way, and some providers (Footbar)
do not sign at all. Partner apps, the later fifth kind in section 1, will send deliveries too. There is no one
rule a sender must meet and no one place that checks it.

### Decision

1. **One inbound standard.** A signed delivery to Academorix follows [Standard Webhooks](https://www.standardwebhooks.com)
   v1, the scheme our own outbound deliveries already use (ADR 0022):
   - headers `webhook-id`, `webhook-timestamp` (Unix seconds) and `webhook-signature`;
   - `webhook-signature` is one or more space-separated `v1,<base64 HMAC-SHA256>` values;
   - the MAC is HMAC-SHA256 over `<webhook-id>.<webhook-timestamp>.<raw body>`: it covers the timestamp and the
     exact body bytes, and binds the id the receiver dedupes on.
2. **A per-academy or per-app secret.** The key is a `whsec_<base64>` secret issued to one academy's Connection or
   to one partner app, never shared across academies or apps. It is stored sealed by the owning service and is
   never returned, logged or audited after it is shown once. During a rotation the current and the previous
   secret both verify.
3. **A 5-minute replay window.** A timestamp more than 300 seconds before or after the receiver's clock is refused.
   Inside the window the receiver dedupes on `webhook-id`.
4. **Published egress IPs, optional.** A sender may publish the address ranges it sends from. When it does, the
   Connection lists them and a delivery from any other address is refused before the MAC is computed. The list is
   a second control, never a replacement for the signature.
5. **One verifier.** `verifyInboundDelivery` in `services/platform/webhooks`
   (`src/modules/webhooks/functions/inbound-verify.function.ts`) checks a delivery once, in one place: secret
   present, headers well formed, body at most 1 MiB, egress list, replay window, then the MAC in constant time.
   It answers `{ ok: true, messageId, timestampSec }` or `{ ok: false, reason }` with a value-free code
   (`no_secret`, `missing_header`, `malformed_header`, `stale_timestamp`, `body_too_large`,
   `source_not_allowed`, `bad_signature`). It is pure: reading the secret, deduping and rate limiting stay with
   the receiving endpoint.
6. **Partner apps must meet it to be listed.** A partner app that sends deliveries is listed in Apps only when it
   signs them to this standard.
7. **Connections we build against a provider's own API** meet it where the provider allows. Where the provider
   does not sign, the Connection keeps compensating controls: a secret path token, the replay window on any
   timestamp the provider sends, rate limits, and confirming every destructive event through the provider's API
   before acting on it (the F6 / F1 pattern for Footbar).

### Consequences

- No existing Connection moves onto the verifier with this amendment. Moving one (Footbar first, once it signs)
  is a separate issue per Connection.
- The Footbar email (F3) can become an invitation to list as a partner app, with signed deliveries as the
  listing requirement.
- The standard is the same one our outbound webhooks document, so an integrator who verifies ours already knows
  how to sign theirs.

### Later work

Moving Connections onto `verifyInboundDelivery` is later work, one issue per Connection, and only where the provider
signs its deliveries. A Connection whose provider does not sign keeps its compensating controls (decision 7) and
is not moved. Accepting this amendment changes no Connection by itself.
