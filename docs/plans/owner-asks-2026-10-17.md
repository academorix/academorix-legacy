# Owner asks — 2026-10-17

Owner review of the live onboarding (console.academorix.com) plus four new product areas. Each answer below is the recommended design; rows at the bottom go into `REMAINING-TASKS.md` section 20. Implementation only (typecheck + lint); tests, CI and deploy run in the later fix/test phase.

## 1. Bugs seen on prod (fix first)

| What | Likely cause | Fix |
| --- | --- | --- |
| Toggles / radio cards / checkboxes need 1 or 2 clicks | press handled twice (label + control both toggle) or controlled state lagging a render | one shared fix in the console form primitives, then sweep every `Switch` / `Checkbox` / `RadioGroup` card usage; "Collect payments offline" toggle included |
| Logo upload "didn't go through" | `platform/files` signed upload on prod (bucket/CORS/signing) | trace on Encore Cloud, fix; move the field to the HeroUI Pro dropzone |
| Sample data "couldn't be loaded" | seed job error or timeout in a single request | trace; make it a background job (see 6) |
| Connect Stripe: "card payments are not configured for this environment" | Stripe secrets not set for prod in Encore | **owner:** `encore secret set --type prod` for the Stripe keys + Connect approval (row 2.2) |
| VAT field red as soon as a legal name exists | validation treats VAT as required | VAT optional: "Not VAT-registered yet / exempt" choice |
| Academorix logo turns the academy colour (purple) | brand accent applied to the product logo | product logo keeps its fixed brand colours everywhere; only academy-facing UI takes the accent |
| Two onboardings back to back (academy, then "preferences") | two separate flows | one journey (see 5) |

## 2. Analytics everywhere (landing, console, mobile, desktop)

- One event catalog in `packages/figentra/analytics` (already there): name, props allow-list, which surfaces fire it. No PII (AGENTS.md PII table).
- Landing: GA4 + Google Ads + Meta Pixel, only after consent (the screenshot shows no pixel because no keys/consent yet — rows 3.12, 4.16, 5.7 are owner keys).
- Console, mobile, desktop: PostHog after consent; funnels for sign-up → verify → onboarding step → trial → paid.
- Server-side conversions (sign-up, trial activated, subscription started/renewed/cancelled) sent from the backend (Meta Conversions API, Google Ads offline conversions, GA4 Measurement Protocol) so ads attribution survives ad-blockers. Hashed ids only.

## 3. Regional pricing

**Academorix → academies (our subscription).**
- Price books per market: e.g. `low` (EG …) and `high` (AE, SA, QA, KW, BH, OM). Authored per currency, never FX-derived.
- Landing shows prices from the visitor's country (`CF-IPCountry` from Cloudflare) — display only.
- What the academy is charged is bound to its **billing country** (onboarding country + card country / VAT registration), so a VPN can't buy Egypt prices for a Dubai academy. Mismatch → ops review flag.
- Stripe: one Product per plan, one Price per (price book × currency × interval). Existing subscribers are grandfathered; price-book changes are versioned with an effective date.
- Edited in the ops console (4).

**Academies → families (academy's own fees).** Same price-book idea inside commerce: a membership plan carries a price per region (the commercial `Region` already exists per branch, row 2.32) and currency. Academies with one region see no change.

## 4. Ops console for Academorix staff ("master console")

Recommend a separate app `apps/operator` at `ops.academorix.com` (same Vite + HeroUI Pro stack, not a second Encore app), operator auth from `AuthData.platformOperator` + mandatory 2FA/passkey, the 046 support roster. Backend: `/internal/ops/*` endpoints on the owning services, every action audited. Needs an architecture-guardian check before building.

Modules:
1. **Tenants** — list/search, status, plan, usage, health, notes; impersonation through the existing support grants (046).
2. **Subscriptions & revenue** — MRR/ARR, trials, churn, dunning, invoices, coupons, plan changes, price books (3).
3. **Payments ops** — each academy's Stripe Connect account: onboarding state, balance, payouts, disputes, application-fee ledger. Academorix never holds academy money (direct charges, owner decision), so "wallets/withdrawals" here means viewing and supporting Connect payouts, not a custody wallet.
4. **Technical ops** — service health, failed jobs / dead letters with retry, cron runs, feature flags and config (absorbs 2.9), incidents.
5. **Releases** — app versions, EAS Update channels, minimum-version / force-update, release notes.
6. **Support & audit** — tickets, grants, audit search.

Expands rows 2.9 and 2.30.

## 5. Onboarding — one journey, redesigned

**Order:** sign up → verify email → **security** (passkey or 2FA, skippable once, then required before money moments: connecting Stripe, payouts, exports) → **plan** (pre-selected from `?plan=pro`, 15-day trial, no card) → academy setup (7 steps) → finish. Language and appearance move into step 1 (detected, editable); notification preferences go to the dashboard checklist. No second wizard.

**Payment for the subscription:** no card at sign-up (keeps trial conversion high). When the academy upgrades or the trial nears its end: **Stripe Checkout** (subscription mode, Apple/Google Pay, 3-D Secure, Stripe Tax) and the **Stripe Billing customer portal** for cards/invoices — hosted by Stripe, returns to the app. Less PCI scope than building it in-app.

**Layout:** wider two-column step — form left, context panel right ("why we ask", what changes later, live preview). Info tooltips on critical questions. Illustrations take the academy accent once chosen so it feels theirs; the Academorix logo never changes.

**Branding step:** HeroUI Pro colour picker (hex / RGB / HSL input). From the primary colour generate the full palette in OKLCH (50…950 shades, a secondary, contrast-checked foregrounds, light and dark), plus font pair and radius presets, all pre-filled. The whole onboarding chrome previews the brand live. Logo via HeroUI Pro dropzone.

**Structure step:** "Describe it" mode by default — "1 branch in Jumeirah, football U8–U12, 3 coaches" → `platform/ai` returns a schema-validated structure shown as an editable tree; the user confirms before anything is created. Fallback when AI is off or fails: the current manual (advanced) mode, prefilled with whatever was parsed. Same assistant can optionally guide the whole wizard (chat left, form right; AI proposes, user confirms).

**Staff step:** Linear-style — one multi-email field (paste many), one role for the batch, optional team; no Name field (invitees set their own). Inline, not a popup.

**Fees step:** payment-method icons on the cards; working "collect offline" toggle; notes as callout/badges. **VAT:** status choice (registered / not yet / exempt); number validated per country (AE TRN 15 digits starting `100`; SA 15 digits starting and ending `3`; BH 15 digits; EG 9-digit tax id). Stripe Tax is used for our own subscription billing; academy→family invoices keep our tax engine because they include cash and bank transfers Stripe never sees.

**Finish page:** celebration, what's ready, next 3 actions (add athletes, invite families, get the app — QR), sample-data import progress if still running.

## 6. Background jobs

Long work (sample data, imports, exports, bulk messages) runs as a queued job; the request returns at once. The user sees a progress item in the existing **notification centre** (a "Running" group with progress, then a done/failed notification) — one surface, no new drawer. System crons are not shown to academy users; they appear in the ops console (4).

## 7. Subdomains

`<slug>.academorix.com` for every tenant: wildcard DNS + the console Worker route. Before sign-in the page calls a public `GET /tenancy/public/branding?host=` (name, logo, colours only) to brand the sign-in screen; unknown host → plain Academorix sign-in. The subdomain stays a **hint**; the session still decides the tenant (AGENTS.md rule 10). Custom domains later via Cloudflare for SaaS (ties to 15.22).

## 8. Short links

Yes for SMS, WhatsApp, push and QR (row 11.7, own domain `go.academorix.com`). Emails keep full branded links — shorteners hurt deliverability.

## Rows for REMAINING-TASKS.md

## 20. Owner review 2026-10-17 — onboarding, pricing, ops console, analytics

| ID | Task | Pri | Owner |
| --- | --- | --- | --- |
| 20.1 | Fix toggles/radio cards/checkboxes needing double clicks: one root-cause fix in shared form primitives + sweep every usage in console (and mobile equivalents) | P0 | Claude |
| 20.2 | Fix logo upload failure on prod (`platform/files` signed upload); onboarding + branding page use the HeroUI Pro dropzone | P0 | Claude |
| 20.3 | Fix sample-data load failure; move sample data to a background job with progress (see 20.14) | P0 | Claude |
| 20.4 | Academorix logo keeps fixed brand colours everywhere (never the academy accent) | P0 | Claude |
| 20.5 | Prod Stripe secrets for card payments + Connect (`encore secret set --type prod`) | P0 | You |
| 20.6 | VAT: registration status (registered / not yet / exempt), per-country number validation (AE, SA, BH, EG, QA, KW, OM), field no longer red by default | P1 | Claude |
| 20.7 | One onboarding journey: verify → security (passkey/2FA, required before money moments) → plan (pre-selected from `?plan=`) → academy steps → finish; fold personal preferences in; remove the second wizard | P1 | Claude |
| 20.8 | Onboarding redesign: wider two-column steps, context panel, info tooltips, brand-tinted illustrations, new finish page | P1 | Claude |
| 20.9 | Branding step: HeroUI Pro colour picker (hex/RGB/HSL), OKLCH palette generation (50–950, secondary, contrast-checked, light+dark), font pair + radius presets, live brand preview across onboarding | P1 | Claude |
| 20.10 | Structure step "Describe it" mode via `platform/ai` (schema-validated, editable preview, confirm before create) with manual mode fallback | P2 | Claude |
| 20.11 | Staff invite step Linear-style: multi-email token field, batch role, optional team, no name field | P1 | Claude |
| 20.12 | Fees step: payment-method icons, working offline toggle, callout/badge notes | P1 | Claude |
| 20.13 | Subscription checkout: Stripe Checkout (subscription, trial, Apple/Google Pay, Stripe Tax) + Billing customer portal; trial-ending reminders | P1 | Claude |
| 20.14 | Background jobs: queued jobs for sample data, imports, exports, bulk sends; "Running" group + completion notification in the notification centre | P1 | Claude |
| 20.15 | Tenant subdomains: wildcard DNS + Worker route, public branding-by-host endpoint, branded sign-in, subdomain as hint only | P1 | Claude + You (DNS) |
| 20.16 | Analytics event catalog + wiring: landing GA4/Ads/Meta Pixel after consent; PostHog console/mobile/desktop funnels; server-side conversions (Meta CAPI, Google Ads, GA4 MP) with hashed ids | P1 | Claude + You (keys) |
| 20.17 | Regional price books for Academorix plans: markets → price book, per-currency authored prices, Stripe Prices, billing-country binding, landing geo display via `CF-IPCountry`, grandfathering + versioned effective dates | P1 | Claude + You (prices) |
| 20.18 | Academy regional pricing: membership plan price per region/branch + currency in commerce | P2 | Claude |
| 20.19 | Ops console `apps/operator` (architecture-guardian first): operator auth + 2FA, Tenants, Subscriptions & revenue, Price books, Payments ops (Connect balances/payouts/disputes/app-fee ledger), Technical ops (jobs/DLQ/crons/flags/config), Releases (versions, EAS channels, force update), Support & audit. Supersedes 2.9 + 2.30 | P1 | Claude |
| 20.20 | AI-guided onboarding (optional chat beside the form; AI proposes, user confirms) | P3 | Claude |
| 20.21 | Short links + QR on `go.academorix.com` for SMS/WhatsApp/push/QR only (extends 11.7) | P2 | Claude |

## 9. Round 2 (same day) — settings, AI, sidebar, integrations

**Seen on prod, owner actions (no code):**
- Resend webhook to `staging.api.academorix.com/notifications/webhooks/resend` answers `503 {"error":"not configured"}` — the Resend signing secret is not set in staging Encore. `encore secret set --type development,preview ResendWebhookSecret` (name per the service) from the Resend webhook page. Check prod too.
- An academy API key was visible in a screenshot shared in chat. Revoke the key named "test" and create a new one.
- Stripe live account shows "3 required tasks past due — capabilities paused". Finish those tasks in the Stripe dashboard before card payments or Connect can work.
- PostHog: the account has no sign-in method; reset the password via "Forgot password" (EU region).

**AI assistant.** "The assistant couldn't answer" for every prompt: fix the provider call (trace on Encore Cloud; likely provider secret/region). Provider choice, monthly limit and on/off move out of the drawer into **Settings → AI** (owner/admin only); the drawer only chats.

**2FA / passkey in onboarding.** Enrol inline in the onboarding step (QR + code, or the passkey prompt) using the same components as Settings → Security; no redirect.

**Organisation vs academy settings.** Follow Claude's model: one Settings page, a scope switcher at the top (Organisation · Academy · Branch), and each setting declares the scopes it allows. A setting shown at a lower scope says "Inherited from <scope>" with an **Override** toggle and "Reset to inherited" (Magento-style, but one control, not a checkbox per field). The settings service already resolves values per scope; this is the UI for it. Titles and descriptions are i18n keys in the registry (`settings.<key>.title|description`), never stored per tenant; only values are scoped. Text values that families see (academy name, notices) are per-locale values.

**Sidebar.** Collapsed: clicking a group selects its first item and opens a HeroUI popover (hover or focus) listing the group's items with title + one-line description; tooltips on single items; keyboard reachable. Expanded: clicking a group header both expands it and navigates to its first item.

**Subdomains (Resend style).** Built-in: `<slug>.academorix.com` (today it shows `kouta.console.academorix.com` — shorten). Custom domain: add domain → we show the DNS records (CNAME + TXT ownership) with copy buttons and per-record status → verify button + background re-check → status timeline (Added → DNS verified → Live) → TLS issued by Cloudflare for SaaS. "Auto configure" for Cloudflare-hosted domains later. Fix the domain form rejecting `academy.figentra.com`.

**Environments (sandbox / live).** Yes, Stripe-style, but only where it matters: a **sandbox academy** per tenant (separate tenant id, Stripe test mode, notifications go only to staff, banner "Sandbox"), created on demand; "Copy settings to live" copies settings/plans/branding, never people or money data. Not a full staging copy of production data (PII).

**Outbound webhooks.** Yes: Settings → Integrations → Webhooks. Public, versioned event catalog (athlete.created, invoice.paid, attendance.recorded …, no special-category data), endpoint per event selection, signing secret shown once, retries with backoff, delivery log with replay (Resend-style screens). Built on the existing pub/sub events.

**API keys.** Create dialog: name, **scope** (organisation, an academy, or a branch — only nodes the creator holds), **permissions** per resource group (Full / Read / None for people, schedule, attendance, finance, sales …, capped by the creator's own grants), optional expiry. The key acts within that scope, never wider.

**Kbd hints.** Every primary action shows its shortcut with the HeroUI `Kbd` component (Add ⌘↵, Cancel Esc), backed by one shortcut registry so hints and handlers can't drift.

**Billing page.** Plan + price, entitlements with usage meters (athletes, branches, staff logins, storage, AI credits, SMS/WhatsApp), invoices, payment method (Stripe portal), upcoming charge. **AI credits:** monthly allowance per plan, top-ups, per-feature usage breakdown. Remove "Billing questions" from the page; a "Contact billing" link opens a support case with category Billing.

**Users & access.** Azure/Claude-style: a members table (name, email, role, scope, status, last active) with filters, an invite button, and a role-assignment drawer (role + scope + optional end date); role catalogue on its own tab with what each role can do. Same table/drawer pattern for API keys.

**Illustrated choices.** Yes for choices that are visual (theme, density, layout, sidebar behaviour) — small preview illustrations like Azure's Appearance page, tinted with the academy accent. Info/guidance callouts get a small spot illustration only on empty states and first-run, not on every hint.

**Data residency.** Store a `region` per tenant at creation (UAE, KSA, EU). Phase 1: one region (decision 6.1 / N2 pending), the field recorded and shown. Phase 2: a second Encore environment per region with its own databases and buckets; global services (identity, person registry) keep only routing data; tenants route by region. Needs the owner's 6.1 decision and an ADR first.

**Integrations as connectors.** Settings → Connectors: a searchable grid (Stripe, Footbar, Google Calendar, WhatsApp/Twilio, Unifonic, Resend BYO, Zapier/webhooks, accounting later), each card with status; a detail page with description, what it can do, connect/disconnect, its own config and an activity log. Same registry the assistant uses.

### More rows for section 20

| ID | Task | Pri | Owner |
| --- | --- | --- | --- |
| 20.22 | Set the Resend webhook signing secret in staging (and check prod); fix Stripe live "past due" tasks; reset PostHog sign-in; revoke the exposed "test" API key | P0 | You |
| 20.23 | Fix the AI assistant failing every request; move provider/limit/on-off config to Settings → AI | P0 | Claude |
| 20.24 | Inline 2FA + passkey enrolment in onboarding (no redirect) | P1 | Claude |
| 20.25 | Scoped settings UI: scope switcher (org/academy/branch), inherited badge, Override + Reset, i18n titles/descriptions from the registry | P1 | Claude |
| 20.26 | Sidebar: collapsed group click selects first item + HeroUI popover with item titles/descriptions; expanded group header navigates | P1 | Claude |
| 20.27 | Custom domains Resend-style (DNS records, verify, status timeline, Cloudflare for SaaS TLS); shorter built-in address; fix domain validation | P1 | Claude + You (Cloudflare for SaaS) |
| 20.28 | Sandbox academy per tenant (test mode, staff-only notifications, banner) + copy settings to live | P2 | Claude |
| 20.29 | Outbound webhooks: event catalog, endpoints, signing, retries, delivery log + replay | P2 | Claude |
| 20.30 | API keys with scope (org/academy/branch) + per-resource permissions capped by the creator's grants, expiry | P1 | Claude |
| 20.31 | Shortcut registry + HeroUI `Kbd` hints on primary actions across the console | P2 | Claude |
| 20.32 | Billing page: entitlements + usage meters, AI credits (allowance, top-ups, usage), Stripe portal; billing questions become support cases | P1 | Claude |
| 20.33 | Users & access + API keys as members table + assignment drawer + roles tab (Azure/Claude style) | P1 | Claude |
| 20.34 | Illustrated choice cards for appearance/layout settings; spot illustrations on empty states | P2 | Claude |
| 20.35 | Data residency: tenant `region` field now; ADR for per-region environments after decision 6.1 | P2 | You (6.1) + Claude |
| 20.36 | Integrations as connectors: grid, detail page, per-connector config + activity log | P1 | Claude |
