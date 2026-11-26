# 0070 — Ops website control: one door, global tables, a versioned price catalogue behind a flag

- Status: Proposed. Renumbered on 2026-11-18 from 0053 (a duplicate of the path A ADR 0053, apps catalogue row and gate) by owner decision; the landing set is now 0067 to 0070.
- Date: 2026-11-16
- Deciders: the owner (15 Nov 2026: "control all things from ops, no hard coding or code level content access"; 16 Nov 2026: the catalogue flag goes on before Oryx, staging first; four add-ons say Live; the language job is deferred); Claude (design)
- Builds on: ADR 0015 (Ops console), ADR 0017 (provider fakes), ADR 0067 (landing architecture)
- Amends: ADR 0015 decision 4 (API surface) for the website service only
- Related: `services/platform/website/README.md` and `AGENTS.md`, `docs/runbooks/website-control.md`, `apps/operator/AGENTS.md`, `.claude/worktrees/OPS-WEBSITE-CONTROL-PLAN.md`

## Context

What a visitor reads on academorix.com (words, menus, prices, status chips, promotions, providers, redirects) was fixed
in code or edited in the Sanity Studio by people with no approval trail, and the price book was code only. The owner
wants one place, Ops, with approvals, and no content change that needs a deploy. Sanity remains the best engine for
page documents, drafts and translations.

ADR 0015 says operator routes live in `support` under `/support/operator/*` over owners' internal endpoints. Two
services already deviate with self-gated routes (`verification/review.ts`, the settings platform scope).

## Decision

1. **Ops is the one door; Sanity stays the engine behind it.** Pages, structure and redirects are read and published
   from Ops through a content bridge in `services/platform/website` (`content-*.ts`) that calls Sanity over HTTP with an
   Editor token held as the Encore secret `SanityOpsToken` (read only through `readAppSecret`; unset means those screens
   answer `website_content_unavailable`, the public site is unaffected). Authors still draft in Sanity; the owner signs
   in to Ops only. Promotions, status chips, providers and the price catalogue are records in the service.
2. **Global, code-enforced tables.** All `website_*` tables (promotions, status chips, providers, catalogue versions,
   changes, redirects, content counts, page schedules) are global: they describe Academorix's own site and have no
   tenant, so there is no RLS and no `tenant_id`, like `founding_offer_grants` and the support roster.
   Access is enforced in code (`authority.ts`): the operator flag, a second factor on this sign-in, a live operator
   session, never impersonation. The tenant-isolation test does not apply; `isolation.test.ts` proves an owner or
   admin gets `not_found` and the public holds no tenant.
3. **Capability and write rules.** Every operator may read; `canEdit` tells the screen whether the operator holds the roster
   capability `website`. A write needs `website` (without it `not_found`, no existence leak), an `Idempotency-Key` and,
   for changes that alter what visitors see or are charged, a fresh second factor (step-up, asked after the capability
   check). A typed reason (10 to 500 characters) is required on approve, reject, pause, resume, end, schedule, cancel,
   status and provider edits, and page restore; page publish, schedule, structure publish and redirects need step-up
   with an optional reason. Approving a promotion or a catalogue version must come from a different operator than the
   submitter (`website_second_operator_needed`). A scheduled page publish runs as its scheduler only while they still
   hold `website`, else the schedule is dropped and recorded. Every write adds an append-only `website_changes` row and an
   operator-trail line; both hold ids, states and field names, never wording or amounts.
4. **The price catalogue is a versioned record behind one flag.** Versions are imported from the code price book by an
   operator, edited as drafts, pass six checks (complete, governance, charged-equals-billing, Stripe dry run, effective
   date on the first of a month at 00:00 Dubai time at least 30 days away, second operator) and are scheduled.
   `billing.catalogue.fromRecord`: off means the code price book, on means the approved version in force
   (`catalogueInForce` is the one resolver; billing reads the same stored versions, ACA-1543). Existing subscribers keep their quote.
5. **Public endpoints are cached reads with a code fallback.** `GET /website/public/{catalogue,promotions,status,providers,redirects}`
   need no sign-in, return visitor-safe fields only, are rate limited per visitor and answer `Cache-Control: public,
   max-age=60`. The landing reads them through `lib/website` (60 s Next cache, 4 s timeout); when the backend does not
   answer it draws the code price book (and a page document's own founding words for the announcement bar) and reports the fallback (`POST /website/public/fallback-report`),
   which Ops lists. The two counting beacons do not yet require the edge proof (`BEACON_NEEDS_EDGE_PROOF`), so their
   counts are indicative. A status chip tied to an add-on that is not on sale can only be Coming, except the owner's
   explicit `OWNER_LIVE_OVERRIDES` (own domain, payroll and WPS, Shop, Operations: Live, 16 Nov), deleted as the price
   book catches up.
6. **Ops screens call `/website/operator/*` directly** through the `@academorix/api/react` hooks (`"website"` is in the
   `services` list of `apps/operator/src/lib/backend.ts`), not through `/support/operator/*`. `apps/operator/AGENTS.md`
   records the exception. Strings of the Website section live in typed per-screen bundles in English and Arabic
   (`lib/website/i18n.ts`, `*-strings.ts`), with Russian reading English; the sidebar labels stay in the shared catalogue.
   They move into `packages/figentra/i18n` (and gain Russian) with the deferred language job; no other Ops screen
   starts this pattern.

## Consequences

- An approval trail and a second pair of eyes exist for prices and promotions; content edits need no deploy.
- The site keeps working when the backend is down (cached page, then the code price book), at the cost of possibly
  stale prices for the cache time plus the outage, which Ops can see in Fallbacks.
- The site and the invoice can disagree if the flag is turned on before billing reads the catalogue; the runbook and
  the README forbid it. Since ACA-1543 (19 Nov) billing reads the stored catalogue and `BILLING_READS_RESOLVER` is
  true; the flag is on in staging and production, with the code as seed and fallback (README, "Billing reads the
  stored catalogue"). Amendment, 19 Nov: a stored version that changes a plan price becomes a new price-book version
  numbered 100 + its catalogue version, so pins and grandfathering are untouched.
- One more owner step set (a Sanity Editor token via Infisical, roster capabilities, the first catalogue import).
- Reviewers get an Ops exception that is written down. The Website section's string bundles are a known divergence
  from ui.md 5g.9 ("every string in the shared catalogues, en, ar, ru") until the language job; if the owner prefers,
  `.claude/worktrees/LANDING-UI-STANDARD-PROPOSALS.md` has the optional clause.
- Content-engine access is a standing credential in the service: rotate it by creating a new token, updating
  Infisical, syncing and revoking the old one.

## Alternatives considered

- **Route through `support` (`/support/operator/*`) as ADR 0015 says.** Would need an internal endpoint set mirrored per
  operation and no gain: the website service already authenticates the same operator facts. Taken as a precedented exception.
- **Per-tenant tables with RLS.** The data is Academorix's own site, not an academy's; a tenant column would be a lie.
- **Leave the price book in code until after the pilot.** Superseded by the owner's instruction that the editable,
  versioned catalogue is built before Oryx, behind a flag.
- **Replace Sanity with records in the service.** Loses the editor, drafts, translation and presentation tooling for no benefit.
- **Make every change two-operator.** Page, structure and redirect edits are reversible single-operator changes behind
  checks (no broken link, required fields, no price typed into words); prices and promotions go live for everyone at once.

## Update 17 Nov 2026

What changed on the second branch. Facts only; the decision above stands and the status line is unchanged.

- **The beacons require the edge proof.** `BEACON_NEEDS_EDGE_PROOF` is now `true` in `services/platform/website/limit-rule.ts`: `POST /website/public/fallback-report` and `POST /website/public/redirect-hit` answer `not_found` (`website_not_found`) without the header `x-academorix-edge-proof` (the value of `EdgeWorkerSharedSecret`, checked constant-time as in marketing's website-leads; an unset or placeholder secret never proves anything). The landing sends it from the server on `fallback-report` (`apps/web/lib/edge-headers.ts` `edgeProofHeader()`, `lib/website/client.ts`); the Worker needs the `EDGE_WORKER_SHARED_SECRET` binding, and without it the counts stay empty and nothing breaks. The landing does not send `redirect-hit` yet. Counts are therefore no longer "indicative" once the binding is set. `limit-rule.test.ts` covers the refusal; under `encore test` a call has no headers, so the proof is not asked there. Not yet run: `encore test` for the service.
- **The website service and the Ops pages board cover all fifteen site languages** for page-level status (`services/platform/website/locales.ts`, `LOCALES` in `content-rule.ts`, `apps/operator/src/lib/website/site-languages.ts`): the Pages list and filters, page detail, publish and schedule `locales`, structure (one `navigation-<language>` document each), activity, fallback counters and `missingByLocale`. The beacon `locale` accepts any of the fifteen ids. **Wording an editor writes in Ops stays English, Arabic and Russian**; every other language reads the English words (`asLocale`). Parity tests keep the service, `WEBSITE_LOCALES`, the landing and the Ops list equal.
- **Add-on and status chips.** Migration 5 seeds every add-on page chip Live (sixteen pages, Workforce replacing Operations at `/pricing/add-ons/workforce`), the topic chips that stand for an add-on, `/product/shop` and `/status`; `OWNER_LIVE_OVERRIDES` in `status-rule.ts` now covers the add-ons the price book still lacks or marks "soon" (video analysis, Showcase, Shop, Workforce, and the others listed there) and is deleted when the build lane flips the price book.
- **The certificate check is not part of this service.** The landing's public `/check`, `/check/<number>` and `/c/<token>` read the recognition service's public endpoints through a typed client (`apps/web/lib/recognition/client.ts`, contract `.claude/worktrees/PUBLIC-CERTIFICATE-CHECK-CONTRACT.md`); the generated `@academorix/api` client has no such functions yet. Paths carrying a number or token are masked in analytics and error reports (`lib/recognition/private-path.ts`).
- The catalogue flag `billing.catalogue.fromRecord` was off in every environment until ACA-1543; it is now on in staging and production (`flags.test.ts` follows).
