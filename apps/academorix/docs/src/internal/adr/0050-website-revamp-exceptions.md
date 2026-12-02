# 0050 — The website revamp: what it changes in ADR 0014, 0015, 0017, 0021, 0030 and the add-on standard

- Status: Accepted (owner decisions of 15 and 16 Nov 2026, "everything on day 1"; written after the standards audit of the revamp)
- Date: 2026-11-16
- Deciders: owner (day-1 scope, Beta languages, own domain as an add-on); Claude (record)
- Amends: ADR 0021 (sections 4, 7, and the domain purposes), ADR 0014 (section 7), ADR 0015 (section 4),
  ADR 0030 (section 2); notes on ADR 0017, 0046 and 0047 to 0049

## Context

The sites revamp (`apps/sites`, the Website editor, widgets, the organisation hub, connect plugins) changed
a few decisions that earlier records still state the other way. The audit of 16 Nov asked that the records
match the code. Each item below is narrow, tested, and names the file that holds it.

## Decisions

### 1. ADR 0021 section 7: the flags are on everywhere from day 1

`sites.builder`, `sites.renderer`, `sites.coedit` and `sites.widgets` are `true` in development, staging and
production (`packages/academorix/api/src/flags.ts`; owner, 15 Nov: "everything enabled on day 1"). Every
check still runs on the server (`requireBuilder`). An academy with no published v2 site keeps the old
behaviour, because the renderer reads the document's schema, not the flag alone.

### 2. ADR 0021 section 4: three narrow exceptions to the page policy

- **Cloudflare Turnstile on form paths.** A public site never loads a third-party script, except
  `https://challenges.cloudflare.com` on the paths that draw a form with the visitor check (the trial and
  registration steps, the contact page, the form widget frames). On those paths only, the policy adds that
  origin to `script-src` and a `frame-src` for it; `connect-src` stays `'self'`. Every other path keeps
  the policy of section 4. Residual risk: while that script runs on a host under the sites apex, a
  compromised script could set a cookie for the whole apex (cookie tossing against the console). The Worker
  still drops `Cookie` and `Authorization` before the app and `Set-Cookie` on the way out, and the console
  refuses a site origin everywhere. A nonce policy and the separate site domain remove it later.
- **Residency.** Turnstile sees the visitor's address and browser signals in Cloudflare's network, and
  marketing sends the address and the token to `siteverify`. That is personal data leaving the UAE, the one
  exception to "all personal data stays in the UAE" for the public site: only for a visitor who opens a
  form, no form content (AGENTS.md row "Website booking forms"). The owner confirms the exception; Turnstile
  is added to the processor lists of the DPIAs under `apps/academorix/docs/src/internal/policies` and to ADR 0046's processor notes.
- **Widget frames and the editor's preview.** `/~embed/<widget>` answers with `frame-ancestors` for one
  origin instead of `'none'`: the embedding page's origin only when the widget key's allowed sites list it
  (read by the Worker from `GET /sites/widget-access`, sent with the visitor's address and the Worker's
  proof), the console origin, or `SITES_EMBED_FRAMING`; the preview for the token's console origin,
  `no-store`. No cookie and no `Authorization` either way.

Also: `Permissions-Policy` (camera, microphone, geolocation, payment, usb off) and
`Cross-Origin-Opener-Policy: same-origin` on every answer.

### 3. ADR 0021 and ADR 0014 section 7: a third domain purpose and new re-check rules

`custom_domains.purpose` is `console | website | hub` (an organisation hub page on its own domain, with one
main address per hub). Own domains are an **add-on** (AED 29 a month, on every plan; no plan includes it):
the server checks `tenant_add_ons.own_domain` for both a website domain and a hub domain, with the plan
feature as the fallback until every plan prices it (`domains.ts`, `org-site-hub-domains.ts`).

ADR 0014 section 7's re-check changes from "every 10 minutes for 72 hours" to: **every 5 minutes for 14
days** (`CHECK_EVERY_MINUTES`, `WATCH_DAYS`), then paused until the owner presses "Check now"; a **daily
health check** of a live domain; a **7-day grace** (`GRACE_DAYS`) before a domain with a problem stops
serving, with one "live" and one "needs attention" mail per change. The mails go to the member's own address
read at send time (never stored); the name of the member who added a domain is kept as it was then and
cleared when the account is erased (`domain-erasure.ts`).

### 4. ADR 0014 section 2: one address namespace for academies and hubs

A hub's address (`<slug>.<sites apex>`) shares the workspace namespace and is checked both ways: sign-up,
provisioning, an address change and the hub save all ask `slugHeld`. An academy's current slug **and** an old
slug inside its 90-day redirect window refuse a hub; a hub's saved or published address (any
organisation's, hidden by RLS) refuses an academy, through the read-only lookup policy
`org_site_hubs_slug_lookup` (migration 61; `app.hub_slug_lookup`, set only inside `slugHeld`). Academies are
checked against hubs both ways. An organisation's own realm address (`<slug>.<realm apex>`, `realms.ts`) lives under a
different apex from a hub (`<slug>.<sites apex>`), so the two never make the same host: a check made for an
organisation (`ignoreOrganizations`) leaves hubs out on purpose, and the hub save asks only academies. A region id
(`uae`, `ksa`, `bhr`) is `reserved` before the length rule (ADR 0046), so a short label is never read as an
old academy's slug.

### 5. ADR 0015 section 4: the website operator routes live in the owning service

The Ops website content routes (`/marketing/ops/*`: the words catalogue, starter templates, policy
templates, language reads) are exposed by **marketing**, not proxied through `/support/operator/*`. Why:
they are global platform content owned by marketing (no tenant context to open, no internal read to
combine), they change often with the content model, and a proxy per route would only forward the call. The
guard is the same: `websiteOperator()` (`site-ops-auth.ts`) calls `support.operatorCapabilities` for the
`website_content` roster capability (listed in `services/platform/support/AGENTS.md` and `authority.ts`),
refuses everyone else with `not_found`, logs every operator read and audits every write with the operator
id; making words live needs a fresh second factor. Rule for the next ones: a route that reads or writes
**tenant** data across academies stays under `/support/operator/*` over the owner's `/internal/ops/*`
(ADR 0015); a route for **global content a service owns** may be `/<service>/ops/*` with a capability check.

### 6. ADR 0030 section 2: account-owned hub rows

`org_site_hubs` is account-owned like `business_entities`: one row per organisation, visible from every
academy of the organisation (policy `org_site_hubs_account_isolation`, through the academy's account), a
write only from an academy of that organisation. It is a deliberate exception to "no organisation-level
policy inside an academy", with the same precedent. Two read-only lookups exist and nothing else crosses
organisations: the published hub by address (`app.hub_lookup`, enabled rows only) and the address question
above. The code comment in `org-site-hub.ts` says so.

### 7. The emailed step-up code (new, no earlier record)

A member with **no** authenticator app and **no** passkey can confirm a destructive action with a code
emailed to their own address (`POST /identity/me/step-up/code`; board EditorStepUp): 10 minutes, one use, 5
tries, 3 sends per 15 minutes, never logged. A member who **has** an enrolled factor is refused the emailed
code at both ends (send and confirm), because a stolen session plus the mailbox must never beat the enrolled
factor; an operator never confirms by email. It stamps `secondFactor = email_code`, which is not an
enrolled factor (`requireEnrolledSecondFactor`). Closing an academy accepts it under the same rule
(`apps/academorix/docs/src/internal/policies/tenant-erasure.md`). The public connect handshake for the WordPress plugin and the Shopify
route (`integrations/CONNECT-CONTRACT.md`) is the other new mechanism: a request code plus a poll value, the
admin's yes in the console makes a publishable key with the shop's address, the admin's name is shown to the
requester only after the yes.

### 8. ADR 0017 and 0046: Turnstile has its provider port

The visitor check sits behind `ChallengeProvider` (`services/comms/marketing/challenge-provider.ts`): the
real Turnstile when `TurnstileSecretKey` is set, a recording fake with `overrideChallengeProvider` /
`restoreChallengeProviders` in tests, and a fake that passes every visitor in previews.

### 9. ADR 0047 to 0049: where the website add-ons sit today

The base now keeps add-on manifests (`packages/academorix/domain/src/addons`, ADR 0053: a catalogue row and one
server gate); no website add-on has one yet. Recorded so the move is a small one: `tenant_add_ons` (tenancy
migration 48) is the core entitlement record for every add-on id of the catalogue
(`@academorix/domain` `ADD_ONS`), and stays in the core as the entitlement gate ADR 0047 describes; the
branded app's catalogue id `branded_app` is read by marketing (`site-app.ts`, through tenancy's
`academyAddOnsInternal`) and its store listing is kept in `site_branded_apps` (migration 27): the site promotes
the academy's own app only while the add-on runs and the listing is live. When the manifest standard is built, the
website's own pieces (widget keys, forms, hub) declare their service, RLS, entitlement, downgrade and erase
there; nothing in this record blocks it.

## Consequences

- The ADRs and the code state the same thing; the next audit has one record to check against.
- Two owner confirmations stay open: the Turnstile residency exception and its DPIA entry.
- A second region (ADR 0046 Phase 1) needs the region tag in the connect request code and the widget key
  prefix; recorded in the connect contract by its owner.

## Revival trigger

Revisit section 5 if a website operator route ever needs another service's tenant data (then it moves under
`/support/operator/*`), and section 2 if the visitor check moves to a first-party challenge.
