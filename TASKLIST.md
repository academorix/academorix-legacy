# Academorix — task list

> Roll-up status, gap analysis, identity/IAM/audit decision, CI/CD and the master checklist: see `STATUS.md`.


Snapshot of everything open, as of 2026-09-28. Detailed history and agent notes live in `TASKS.md`.

Status: `[ ]` todo · `[~]` in progress · `[x]` done · `[?]` needs a decision

## Architecture decisions (confirmed 2026-09-28)

| Area                   | Decision                                                                                                                                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web apps               | **Split.** `apps/landing` (currently `apps/web`): Next.js + Sanity, SEO/OG. `apps/console`: Vite + React Router 7 + Refine + HeroUI Pro, static SPA. A separate `apps/operator` for Academorix's own staff comes later                         |
| Deploy                 | **Wrangler / Cloudflare.** Landing via OpenNext on Workers; console as Workers static assets with SPA fallback. No Worker in the API path; the backend runs on Encore                                                                          |
| Desktop                | **PWA now + Tauri v2** wrapping the console SPA (signed installers, auto-update). Electron only if Node-level hardware access becomes necessary                                                                                                |
| Auth                   | **Better Auth in our backend**: passkeys, 2FA (TOTP), social login, magic link / email OTP, organizations, API keys. Data stays in-region, no per-user cost. Mobile adds Face ID / Touch ID via `expo-local-authentication`                    |
| Access control         | identity (Better Auth) + **iam**: roles granted on a scope (org / branch / team), optionally time-boxed; typed permission catalog per feature; `check(subject, action, object)` on the server; Refine access-control provider + mobile read it |
| Audit                  | Append-only audit log (actor, action, before/after, IP/device); console audit viewer + per-record History tab                                                                                                                                  |
| Feature versioning     | Tenant feature flags + plan entitlements; PostHog flags for gradual rollouts; changelog; per-record audit history                                                                                                                              |
| Validation             | **Zod** schemas shared by web, mobile and backend input checks                                                                                                                                                                                 |
| Command palette        | HeroUI Pro `Command` (not cmdk); HeroUI `Kbd` for shortcut hints                                                                                                                                                                               |
| Motion                 | Web: `motion` (Framer Motion) with brand motion tokens. Mobile: Reanimated. Numbers never count up; respect reduced motion                                                                                                                     |
| Haptics                | `expo-haptics`, standardised: selection, success, warning, impact                                                                                                                                                                              |
| Lottie                 | Only for payment success, attendance submitted, badge earned and empty states. No animated tab icons (native tabs can't animate)                                                                                                               |
| 3D (Three.js / Spline) | **No**: no product need, heavy, off-brand                                                                                                                                                                                                      |
| Notifications          | Push via `expo-notifications`; email via **Resend** + React Email; SMS/WhatsApp provider later; templates on the backend (M10)                                                                                                                 |
| Mobile OS permissions  | A permission primer screen before asking for camera (QR, documents), notifications and NFC                                                                                                                                                     |
| SEO                    | Next metadata, dynamic OG images (`next/og`), sitemap, robots, JSON-LD, Google Search Console                                                                                                                                                  |
| CMS                    | **Sanity** for landing + academy public-site content; operational data never goes in Sanity                                                                                                                                                    |
| Analytics              | **PostHog** (events, funnels, user journeys, feature adoption, flags, session replay) on mobile + console; **GA4 + Search Console** on landing only                                                                                            |
| Tracking               | Typed event catalog + `<Trackable>` / `track()` on every button, link, banner and card (clicks + impressions + form steps); consent banner (PDPL / GDPR); no child PII in events; masked replay; replay off on medical / safeguarding screens  |

## Packaging plan (isolated, independently buildable/testable)

```text
packages/
  domain        types, rules, state machines (pure)            [exists]
  api           client contract + adapters (fixture, Encore)   [exists]
  api-react     hooks (split out of api)                        [todo]
  brand         tokens, pictograms, illustrations              [exists]
  forms         zod schemas + field definitions · web + native adapters   [done]
  analytics     event catalog, <Trackable>, providers (PostHog, GA4, console)  [done]
  auth          Better Auth client wrappers (web + native)     [todo]
  iam           permission catalog + check helpers             [todo]
  tenancy       tenant context, scope types (defineScopeTypes), tenant + scope switchers  [todo]
  notifications categories, preferences, inbox, delivery rules  [todo]
  commerce      orders, ledger/wallet, refunds, returns, disputes, payment methods  [todo]
  i18n          EN/AR messages, RTL helpers                    [done — shell adopted]
  ui-web        HeroUI Pro console kit (tables, drawers, CreateFlow)  [todo — extract from console]
  ui-native     HeroUI Native brand kit (extract from mobile)  [todo]
  config        tsconfig / lint / vitest presets               [todo]
apps/  landing · console · desktop (Tauri) · mobile · operator (later)
services/  Encore backend (Docker image per environment)
```

- [ ] Split `packages/api` → `api` + `api-react`
- [x] `packages/forms`: zod schemas per create flow + field definitions; web (HeroUI) and native (HeroUI Native) adapters — ported: console New branch, mobile pickup person; landing schemas exported (other create flows still to port)
- [x] `packages/analytics`: event catalog, `<Trackable>` for web and native, PostHog + GA4 adapters, consent state
- [x] `packages/iam`: permission catalog (`athletes.create`, `invoices.refund`, …) shared with Refine access control + mobile (agent-iam, 2026-09-28 — see TASKS.md "IAM")
- [x] `packages/i18n`: EN/AR + RTL (agent-i18n, 2026-09-28 — see the i18n section)
- [ ] Extract `ui-web` from the console and `ui-native` from mobile once both stabilise
- [ ] `packages/config`: shared tsconfig / vitest presets

## Tenancy, scopes, notifications, commerce (confirmed 2026-09-28 — "add all")

### Configurable scope tree
- A scope is `{ id: scp_…, tenantId, type, parentId, path (ltree), name, status }`. Grants attach to a path and cover everything under it.
- Scope **types** are defined in config, not hard-coded: `defineScopeTypes()` in `packages/tenancy` (the factory) and the Academorix preset in the app (the definition). Each type declares `key`, `label` / `pluralLabel` (i18n), `allowedParents`, `icon`, `optional`.
- Academorix preset: `academy (root) → organization? → region? → branch? → team`. Each tenant chooses which optional levels it uses. A single-venue academy is `academy → team`; a chain is `academy → organization → branch → team`.
- Rules:
  - `academy` is always the root and `team` is always the leaf, because sports logic, rosters and sessions hang off teams.
  - The maximum depth is 5.
  - A level with exactly one node is hidden in the UI, e.g. the default organization.
  - Renaming labels per tenant is allowed ("Campus", "Club", "Squad").
  - Scope rows exist to own and grant things. A **venue/facility is a resource, not a scope**: courts, pools and pitches are booked by sessions.
  - Region stays a billing attribute (currency, tax, locale) inherited down the tree, not a level.
  - Changing a tenant's levels after data exists runs through a migration flow (preview → move nodes → rewrite paths), not a settings toggle.
- [x] Domain: `ScopeType`, `ScopeNode.type`, `defineScopeTypes`, path helpers (`isWithin`, `ancestors`, `descendants`), validation (allowed parent, max depth) + tests (agent-scopes, 2026-09-28: `packages/domain/src/scopes.ts` — also per-tenant levels + labels, hide single-node levels, level-change migration preview, settings inheritance)
- [x] Fixtures: one tenant with branches, one without (Elite: academy → organization → branch → team; Ace Tennis Club: academy → team, "Squad" labels; both under account `acc_elite_group`)
- [x] Console: Settings → Structure builder (choose levels, rename labels), a scope tree view, and a scope picker used by every create flow (`ScopePicker` in `components/dashboard/tenancy/`; wired into every create flow through the `scope` form-field kind — branch, season, team, session, enrollment, announcement audience, order, staff)
- [x] Mobile: the scope chip in the header only when a user holds grants on more than one scope

- **Borrowed from Shopify's Organization model (decided 2026-09-28):**
  - **Account → Tenant(s) → scope tree.**
    - An *account* is the paying customer (our billing, owners, SSO).
    - It can hold several *tenants* when a group wants hard separation (different brands / franchisees, no shared data).
    - Inside a tenant, the scope tree is soft separation: shared athletes, transfers, roll-up reports, grants that cascade.
    - Shopify stores are flat, hard-walled silos. That's right for shops, wrong for one academy with branches, so that part stays ours.
  - **Business entities** are separate from structure:
    - an entity holds the legal name, country, CR / VAT / tax number, invoice issuer details and payout account (Stripe connected account);
    - each organization / branch is *assigned* an entity (inheritable);
    - this drives who issues the invoice, the VAT and ZATCA, and where money lands;
    - a Region stays commercial defaults (currency, locale, tax rate, time zone).
  - **Settings:** an "Organization" page with the account name, a business entities table (active / archived, add) and an academies (tenants) table (type, status, create academy). Tenant-level and scope-level items follow, as in the settings shell.
  - [x] Domain: `Account`, `BusinessEntity` (+ assignment + inheritance), `Tenant.accountId` + tests (`acc_`/`ent_` in `ids.ts`; invoicing entity inherits via `invoicingEntityFor` / `resolveScopeSettings`)
  - [ ] Console: Settings → Organization (entities + academies tables), entity drawer, assign entity on the branch General page

### `packages/tenancy`: tenant context + switcher
- `TenantProvider` holds the active tenant, active scope, the tenant's scope types, branding (logo, colour) and flags/entitlements.
- `useTenant()`, `useActiveScope()`, `useCan(permission, scope)` (with `packages/iam`).
- **Tenant switcher**, for anyone belonging to more than one academy (a parent with kids at two academies, a coach working at two):
  - console: a card in the sidebar header;
  - mobile: a sheet from the academy lockup.
  - Switching calls `identity.switchTenant`; the tenant never comes from the client.
- **Scope switcher** inside a tenant ("All branches" / Downtown / Riyadh) filters every list.
- [x] Package + web and native switcher components + tests; replace the hard-coded academy in the mobile header and console sidebar (`packages/tenancy`, agent-scopes 2026-09-28)

### i18n (EN / AR)
- [x] `packages/i18n` (agent-i18n, 2026-09-28; shell-level adoption in console + mobile — screens beyond the shell still to migrate):
  - ICU messages, EN + AR;
  - RTL on web (`dir`, logical CSS) and native (`I18nManager`, reload);
  - number/date/currency formatting from the scope's region locale;
  - Hijri date display option;
  - a check that no strings are hard-coded;
  - tenant label overrides go through the same catalog.

### Notification center
- **Categories:**
  - Schedule and changes;
  - RSVP reminders;
  - Attendance;
  - Progress and assessments;
  - Payments and billing;
  - Announcements;
  - Messages;
  - Safeguarding;
  - Account and security;
  - Marketing.
- **Channels:** in-app, push, email (Resend), SMS / WhatsApp (later).
- **Preferences:** a category × channel matrix, plus:
  - quiet hours (timezone-aware);
  - daily digest vs instant;
  - per-child settings for guardians.
- **Mandatory categories cannot be muted:** safeguarding, account security, failed payment.
- **Inbox:**
  - unread / read / archived, category filters;
  - deep links into the app;
  - actions inline where they're safe ("Going", "Pay").
- **Delivery log:** per message and channel (queued / sent / delivered / failed / bounced), plus retries.
- [x] Domain: `Notification`, `NotificationCategory`, `Preference`, `shouldDeliver()` rules + tests
- [x] Mobile: bell + inbox + preferences screen, push permission primer (UI + `PushAdapter`; `expo-notifications` install is a follow-up)
- [x] Console: notification bell, preferences, admin "Send announcement" with an audience picker (scope / team / persona), delivery log
- [x] Email: `packages/emails` React Email templates (announcement, session change, payment due/failed, pickup notice, digest) + preview; Resend wiring later via `secret("ResendApiKey")`

### Commerce: wallet, orders, refunds, returns, disputes, saved cards
- **Wallet / credit:**
  - a double-entry ledger per payer; the balance is derived, never stored;
  - credit sources: refund-to-credit, make-up credit for cancelled sessions, promo, manual adjustment (reason + audit, needs `wallet.adjust`);
  - credit can pay invoices, optionally with an expiry.
- **Orders:** one checkout for membership, session packs, camps, events and kit.
  - Status machine: `draft → pending_payment → paid → fulfilled → completed`, with `cancelled`, `partially_refunded`, `refunded`.
- **Refunds:** full or partial, to the original card or to wallet credit.
  - Reason codes; approval over a threshold (`invoices.refund`); idempotent; audit event.
- **Returns (kit/merch only):** request → approved → received → refunded / exchanged, with a return window per product.
- **Disputes / resolution:**
  - Stripe chargebacks (evidence upload, deadlines);
  - an internal "resolution case" for parent complaints (billing, session quality) with SLA, assignee, notes and an outcome such as credit, refund, or no action.
- **Saved cards:**
  - Stripe Customer + SetupIntent; we keep only the brand, last 4, expiry and a Stripe reference, never card data;
  - default card, autopay opt-in, re-auth (Face ID) to pay;
  - Apple Pay / Google Pay.
- [x] Domain: `Order` machine, `LedgerEntry`, `Refund`, `ReturnRequest`, `Dispute`, `ResolutionCase`, `PaymentMethod` + tests (`packages/domain/src/commerce/*`, 32 tests) · API + fixtures (`packages/api/src/commerce.ts`, `fixtures/commerce.ts`, 20 tests) — agent-commerce
- [x] Mobile: wallet balance + history, saved cards, order history, request refund / return, open a case (+ wallet/card split pay) — agent-commerce
- [x] Console: Orders, Refunds, Returns, Disputes, Resolution cases, Wallet adjustments — tables + stepped creates + bulk actions (+ Discounts, Payment plans/Dunning, Settings → Invoicing & tax, Memberships & discounts) — agent-commerce

### Also recommended
- **Billing extras:**
  - discounts, promo codes and sibling discounts;
  - instalment / payment plans;
  - autopay + dunning (retry schedule, reminders, suspend after N days);
  - membership freeze / pause;
  - pro-rating.
  - [x] Domain + API + console for all five (agent-commerce); Stripe SDK / real autopay charging is a follow-up.
- **Tax invoices** ([x] VAT per region via the scope's entity, credit notes, ZATCA data model + QR TLV — agent-commerce; PDF receipts, ZATCA signing/clearance and UAE e-invoicing open): VAT per region; **KSA ZATCA e-invoicing (Phase 2)** and UAE e-invoicing; receipts as PDF; credit notes for refunds.
- **Session packs and credits:** class packs ("10 sessions"), make-up sessions, trial sessions, waitlists with auto-promotion.
- **Check-in:** a QR on the athlete card and coach scan, with an offline queue.
- **Messaging:** coach ↔ guardian threads with safeguarding rules (no 1:1 with a minor, guardian copied, retention). [x] on fixtures — agent-care, 2026-09-29 (threads, team broadcasts with private replies, read receipts, file-slot attachments, quiet hours via intents, report → safeguarding concern, DSL oversight; mobile inbox / thread / compose for every persona; console `/messages`)
- **Documents and consents:** waivers, medical forms, photo consent, e-signature, expiry reminders. [x] on fixtures — agent-care, 2026-09-29 (file slots, verification queue with verify / **reject**, 30/14/7/0-day reminders, template library, e-signature with typed name + drawn SVG + SHA-256 fingerprint; console `/documents`, mobile Documents & forms + signing)
- **Calendar sync:** ICS feed per family / coach.
- **Reports:** revenue, arrears ageing, retention/churn, attendance by team, coach utilisation.
- **Support:** a help center (Sanity), in-app contact / feedback.
- **Data rights:** export my data, delete account (legal requirement for App Store), consent history.

## Guardian safety & compliance: the "whoa" set (confirmed 2026-09-28)

Positioning: *"The safest place your child trains."* Every item is enforced by the system, not just policy text.

- **Safe pickup:**
  - an authorised pickup list with photos;
  - a one-time pickup code / QR that the coach scans;
  - the parent is notified: "Omar was picked up by Grandpa at 17:04";
  - unknown pickup → blocked + the designated lead is alerted.
- **Live session tracker**, like a delivery tracker: Arrived → Checked in → Session running → Ended → Picked up, pushed to guardians.
- **"Who viewed my child's data":**
  - the parent sees every staff access to their child's profile, medical card and photos (from the audit log);
  - this is our strongest transparency differentiator.
- **Consent center:**
  - photo / video / medical sharing / marketing, each a toggle with history;
  - photo consent is **enforced**: children without consent are auto-blurred or excluded in team media.
- **Safeguarding by design:**
  - no 1:1 coach ↔ minor messaging (a guardian is always copied);
  - messages retained and not deletable by staff;
  - an "I'm concerned" button routed to the Designated Safeguarding Lead;
  - a case log with restricted access.
- **Verified coaches:** background-check / licence / first-aid expiry tracking, a "Verified coach" badge, and assignment blocked after expiry.
- **Ratio guard:** staff:athlete ratio per age group (e.g. 1:8 under 8s). A session below ratio is flagged and blocked from starting.
- **Medical card:**
  - allergies, conditions and emergency contacts visible only to the on-duty coach, only during the session, access-logged;
  - an incident / injury report with the parent's sign-off;
  - a concussion return-to-play checklist.
- **Emergency broadcast:** weather or lightning cancellation with a required acknowledgement, plus a roll-call of who has confirmed.
- **Graduated autonomy:**
  - under 13, a guardian-managed account;
  - 13–15, the athlete sees their own progress;
  - 16+, the athlete manages their own RSVP. Configurable per region.
- **Data protection:**
  - child data minimised;
  - in-region residency;
  - no child PII in analytics;
  - PDPL (KSA/UAE) and GDPR-style rights (export, delete).
- **Trust center page** (landing):
  - security practices, data residency, sub-processors, DPA download;
  - a roadmap to certifications;
  - never claim a certificate we don't hold.
- [ ] Domain: `PickupAuthorisation`, `PickupEvent`, `SessionTimeline`, `Consent` + history, `SafeguardingCase`, `StaffCredential` (expiry), `RatioRule`, `MedicalCard` access policy, `Incident` + tests
- [ ] Mobile family: pickup people + codes, live tracker, consent center, "who viewed", medical card, emergency ack
- [ ] Mobile coach: scan pickup, ratio banner, medical card during session, incident report, concern button
- [ ] Console: Safeguarding (cases, DSL queue), Credentials (expiry board), Ratio rules, Consent report, Access log
- [x] Landing: `/safety` (tracker, pickup, access log, consent blur, verified coaches, ratio guard, medical card, concern button, messaging rules, emergency roll-call, autonomy, data protection), home highlight, `/trust` (roadmap-only certifications, DPA request UI)

## Sport-dynamic player card & sport theming (confirmed 2026-09-28)

One `PlayerCard` driven by the sport registry: `SportConfig.card = { layout, stats, tiers }`. There is no per-sport screen code.

| Sport              | Card layout                                                  | Headline stat                         |
| ------------------ | ------------------------------------------------------------ | ------------------------------------- |
| Football           | FIFA-style rating card: PAC · SHO · PAS · DRI · DEF · PHY    | Overall rating, position              |
| Swimming           | Lane card: PBs per stroke × distance, splits, points score   | Best event time + improvement         |
| Tennis             | Ladder card: serve · return · forehand · backhand · movement | Rating + ladder rank                  |
| Basketball         | Stat line: PTS · REB · AST · FG%, skill ratings              | Overall + position                    |
| Athletics          | PB board per event                                           | Best event                            |
| Martial arts       | Belt card: belt / stripes, techniques passed, next grading   | Belt rank                             |
| Gymnastics         | Level card: apparatus skills, level                          | Level                                 |

- **Tiers:** bronze / silver / gold / elite from `ratingTier`, with an "evolved" card when a new assessment raises the tier (Lottie moment + haptic).
- **Sharing:** export the card as an image. For minors it needs guardian consent, shows the first name only, and has no school or location.
- **History:** card versions per season, so progress over time is visible.
- **Sport theming** of the family and athlete apps:
  - per-sport **surface patterns** (pitch lines, lane ropes, court lines, mat grid);
  - the sport pictogram, sport terminology (exists) and sport-specific empty states and illustrations;
  - the sport is chosen per child when a family has several.
  - Brand colours stay fixed (one volt action per view); the sport changes pattern, pictogram and wording, not the palette.
- [x] Domain: `SportConfig.card`, stat definitions per sport, swim time formatting / PB logic, belt progression + tests (`card-config.ts`, `player-card.ts`, `swim.ts`, `belts.ts`; gymnastics/athletics as `ROADMAP_SPORTS`, not `SportKey`)
- [x] Brand: sport surface patterns (SVG, 24-grid grammar) + card frames per tier (`@academorix/brand/sport-patterns`, `/card-frames`)
- [~] Mobile: `PlayerCard` (native), card history, share sheet with the consent check; sport theming across family / athlete — shares text, not an image (no view-snapshot module); history shows only the seasons the API returns
- [~] Console: card preview on the athlete profile; assessment entry per sport — components ready in `components/dashboard/player-card/` (`AthleteCardPanel`); placement in the profile drawer is agent-athletes-console's
- [x] Landing: interactive sport switcher that re-skins the card live (landing card config in `apps/web/lib/marketing/sport-cards.ts` — move to `SportConfig.card`)

## Landing site IA & content (confirmed 2026-09-28)

**Decision: Solutions by role first, plus a "by organisation" column. Industry pages are secondary, mainly for SEO.** The product is persona-shaped, so buyers self-identify fastest by role; schools and swim schools differ enough (terms, procurement, lanes) to deserve their own pages.

**Top navigation**
- **Product ▾:**
  - Scheduling & attendance;
  - Player development & cards;
  - Payments & wallet;
  - Communication & notifications;
  - Safeguarding;
  - Reports;
  - Mobile apps;
  - Console.
- **Solutions ▾:**
  - *By role:* Academy owners · Coaches · Parents · Athletes;
  - *By organisation:* Sports academies · Clubs · Schools · Swim schools · Multi-sport centres · Gyms & activity centres.
- **Sports ▾:** Football · Swimming · Tennis · Basketball · Martial arts · Gymnastics · Athletics. Each page has its live card, terminology and assessment example.
- **Pricing**
- **Resources ▾:**
  - Blog;
  - Guides & playbooks;
  - Templates (session plans, waivers, consent forms);
  - Case studies;
  - Webinars;
  - Help center;
  - Changelog;
  - System status;
  - Developers (API, webhooks), shown only once the API is public.
- **Company ▾:** About · Careers · Contact · Trust center · Legal (terms, privacy, DPA, cookies).
- **CTAs:** Book a demo (primary) · Sign in.

**Role pages** (owners, coaches, parents, athletes) each have:
- the pain → outcome;
- the top 3 jobs with product shots;
- benefits in numbers;
- a persona-specific FAQ;
- a CTA.

**Organisation pages** add:
- procurement notes (schools: terms, invoices to the school, multi-coach);
- relevant integrations.

**Visualisation & interaction ideas**
- A hero persona switcher (Owner / Coach / Parent / Athlete) that swaps the phone + console mockups.
- A live sport switcher on the player card.
- An animated "a day at the academy" timeline (registration → session → attendance → progress → payment).
- The safe-pickup tracker animation (a guardian-safety section).
- An ROI calculator: admin hours saved, arrears reduced, retention.
- An attendance heatmap and revenue / arrears charts from demo data.
- A comparison table: Academorix vs spreadsheets + WhatsApp + generic gym software.
- An integrations grid; App Store / Play badges; an EN ⇄ AR toggle demoing RTL.
- Testimonials + logos (only real ones).

**System & SEO**
- The status page (e.g. `status.` subdomain) and a public changelog.
- Sitemap, JSON-LD (SoftwareApplication, FAQ, Organization), per-page OG images.
- Sanity schemas for pages, solutions, sports, posts, case studies, FAQs, changelog.

- [x] Sanity content model for the IA above — typed page-builder model in `apps/web/lib/marketing/content/`, mirrored by `apps/studio` schemas; loader reads Sanity (`8h1qe8ww`/production) with the TS content as fallback
- [x] Build role pages (4), organisation pages (6), sport pages (7), trust center, resources hub, changelog, status link (resources/changelog/status are Coming-soon stubs)
- [x] Hero persona switcher, sport card switcher, day-timeline, pickup tracker, ROI calculator
- [x] Mega-menu nav (desktop) + sheet nav (mobile) — morphing floating panel ≥1024px, full-screen menu below
- [x] Developer docs: placeholder only until the public API exists (omitted from the nav for now)
- [~] Review round 1 (2026-09-28), sent to agent-landing:
  - the phone mockups become a scroll-snap carousel on mobile;
  - an accordion footer on mobile;
  - a pricing overhaul (annual toggle, estimator, currency, comparison table, add-ons, schools band, FAQ);
  - a full-screen mobile menu;
  - **no repeated sections across pages** (only the CTA band, footer and ≤2 shared blocks);
  - **a unique hero + `sportTheme` (heroVariant, motif, tint, motion) per sport page**.
- [~] **Mega-menu redesign (user references: eOne, dotCMS, Zimy, Stay, Stratis, Hill, Seamless):**
  - Shell: a floating panel that morphs between menus, a sliding active pill, a dimmed / blurred backdrop.
  - Zones: primary tiles | item lists with descriptions | a live preview rail, plus a footer CTA bar.
  - Live previews:
    - hovering a Solutions role previews that persona's app;
    - hovering a Sport previews its player card;
    - Product features AI "Coming soon";
    - Resources has a numbered Learn list + a What's new card;
    - Company features Trust / Guardian safety.
  - Interaction: hover intent + safe triangle, full keyboard support, reduced motion.
  - Mobile: the same model as accordions.
  - One nav content model (maps to Sanity `siteSettings.navigation`).
- [~] **Console Settings shell (Shopify-style, sent to agent-console):**
  - Layout:
    - the primary sidebar collapses to an icon rail;
    - a secondary settings sidebar with a back link, search, a tenant block (tenant-level items) and a scope block (org / branch items), plus the user;
    - a centred ≤720px content column of card sections;
    - rows open drawers;
    - a contextual "Unsaved changes" save bar;
    - below 900px, a settings index page.
  - Tenant items: profile, users & access, structure, plan, billing, domains & workspace, security, audit log, data & privacy, integrations & API.
  - Scope items: general, sports, seasons, payments, invoicing & tax, plans & discounts, notifications, safeguarding, documents & consents, locations & facilities, calendar sync, languages, website, policies.
- **Cloudflare for console workspaces (from agent-console):**
  - `*.academorix.app` is a proxied wildcard pointing at the same Workers static assets (`apps/console/dist`) with the SPA fallback.
  - The subdomain is a UI hint only.
  - Custom domains later via Cloudflare for SaaS custom hostnames (CNAME → `workspaces.academorix.app`).
  - Reserved labels: www, app, console, api, admin, auth, static, assets.
- **Console follow-ups:**
  - the ~1 MB `ui-kit` chunk: split it;
  - the single-`useBlocker` limit (a dirty settings page plus a dirty route drawer);
  - an archive API for delete / bulk delete;
  - move Schedule / Announcements to Refine hooks;
  - the still-scaffolded pages: regions, families, rosters, trials, training, matches, private sessions, attendance analytics, payments, memberships;
  - ~~`acc_` / `ent_` prefixes should move into `ids.ts`.~~ Done (agent-scopes).
- [~] Console login (sent to agent-console):
  - identifier-first email → method (password / passkey / magic link);
  - a workspace picker when the account belongs to more than one academy;
  - "Find your academy";
  - `<slug>.academorix.app` pre-brands the login, but only as a hint: the tenant always comes from the session after a membership check.
  - Cloudflare: wildcard DNS `*.academorix.app` → the same static console, custom domains later.


## Academorix AI: marketed as "Coming soon" (confirmed 2026-09-28)

Shown on landing + console with a **Coming soon** / **New** badge and a full description. No live AI until the backend exists.

**The engine: Academorix Intelligence**
- **Inputs** (only what the academy already records):
  - assessments;
  - attendance and RSVP history;
  - training load / session effort;
  - match and event stats;
  - swim times and PBs;
  - coach notes;
  - payments;
  - later, video (Vision pipeline, consented athletes only).
- **Player analysis:**
  - progress trends per sport attribute;
  - strengths and focus areas;
  - improvement velocity vs the athlete's own history;
  - anonymised age-group benchmarks;
  - load / readiness warnings;
  - drop-out risk.
  - Never a medical diagnosis.
- **Outputs:**
  - explainable insights ("because attendance fell 30% in 4 weeks");
  - development-plan suggestions;
  - digests;
  - drafts a human approves.

**Assistants**
- **Coach assistant:**
  - session plans from the curriculum + the team's weakest attributes;
  - drill suggestions;
  - voice → session notes and assessment entry;
  - a "who needs attention" digest before each session;
  - drafts of parent updates (the coach approves before sending).
- **Academy (owner) assistant:**
  - ask in plain language ("Which teams are under 70% attendance this month?");
  - churn and arrears forecasts;
  - capacity and pricing insights;
  - a weekly business report.
- **Athlete assistant:** age-appropriate personal goals, home drills, "what to work on next", motivation. Guardrails and no open chat for under-13s.
- **Parent summarizer:**
  - a weekly digest per child: attendance, progress, coach notes summarised, upcoming sessions, payments due;
  - EN ⇄ AR translation.
- **Video analysis (later):** highlights, pose / technique metrics, swim stroke rate. Only for consented athletes.

**Principles (put on the page)**
- Humans decide: no automated selection, grading or pricing decisions about children.
- Explainable: every insight shows the data it used.
- Permission-scoped: an assistant only sees what its user may see (IAM).
- Child data is never used to train third-party models; in-region processing; academy-level opt-out.

**Implementation note:** `os/ai` on Encore + AI SDK + MCP, providers swappable. No AI gateway / LangGraph / Mastra (not-built-yet list).

- [x] Landing: `/ai` page (engine diagram, 4 assistants, principles, waitlist CTA), home section, "New" badges in the nav
- [ ] Console: "AI" sidebar item with a Coming soon badge → preview page per assistant + "Notify me"
- [ ] Mobile: "Coming soon" cards (parent summary, athlete assistant) where they will live
- [ ] Later: `ai` service, insight read models, evaluation set, safety review (DPO)

## Sanity CMS for the landing (confirmed 2026-09-28)

- **Page builder:** every landing page is `{ _type, slug, seo, sections[] }` and rendered by `<SectionRenderer>`; the section `_type` maps to a React component.
- **Document types:**
  - `page` (home, pricing…), `sport`, `solution` (role / organisation), `aiAssistant`, `safetyFeature`;
  - `post`, `guide`, `template`, `caseStudy`, `webinar`, `changelogEntry`, `faq`, `testimonial`;
  - `legalPage`, `siteSettings` (nav, footer, CTAs), `author`.
- **Section objects:**
  - page structure: hero, featureGrid, playerCard, sportSwitcher, personaSwitcher;
  - safety and AI: safetyTracker, aiEngine, assistantShowcase;
  - persuasion: dayTimeline, roiCalculator, comparison, stats, testimonials, logos;
  - page basics: faq, cta, richText, mediaBlock.
- **Localisation:** EN + AR document-level localisation (`@sanity/document-internationalization`), with RTL in Studio.
- **Studio:** `apps/studio` (Sanity Studio v4, standalone workspace). Schemas are defined in TypeScript with `defineType`.
- **Queries:**
  - GROQ in `apps/web/lib/sanity/queries.ts`;
  - types generated with `sanity typegen`;
  - `next-sanity` fetch with tag-based revalidation, and a webhook calls `revalidateTag`.
- **Editing:**
  - Visual editing / Presentation tool (click-to-edit on the live preview), draft mode for previews;
  - image pipeline via `@sanity/image-url` (hotspot / crop).
- **Seed:** a script migrates the typed content from `apps/web/lib/marketing/content/*` into the dataset.
- **Boundary:** operational data (athletes, invoices…) never goes in Sanity; the academy public-site content does (later).
- **Project (created 2026-09-28):** "Academorix Web", project id `8h1qe8ww`, dataset `production`, org Figentra Technologies.
  - CORS: localhost:3333 (Studio, credentials), localhost:3100 (landing, credentials), localhost:3200 (console, read-only).
  - The old "Academorix" project (`mhsuixmx`, 66 docs, Figentra-era Studio) is left untouched; its posts / FAQs can be copied across later.
  - The project id and dataset are public config. Tokens are made by a human in sanity.io/manage and set as Worker/backend secrets; they are never written to files.
- **Was needed from you (now done):**
  - create a new Sanity project, or pick an existing one;
  - authorise the Sanity MCP (it currently needs authentication).
  - The project id and dataset are config, not secrets. The read token for drafts is a Worker secret that a human sets.
- **Sanity + Refine in the console:**
  - The console runs Refine with **two data providers**:
    - `default` is our API (operational data);
    - `sanity` edits the academy's own public-site content (news, programmes page, coach bios, gallery, FAQs, events) inside the console.
  - Academy staff never open Sanity Studio; Studio stays for our marketing team (landing content).
  - **Provider:** our own thin Refine provider over `@sanity/client` (GROQ list/filter/sort/paginate, create/patch/delete). Reads can hit the CDN; **writes go through our backend**, which holds the write token and stamps `tenantId`. No Sanity write token ever reaches the browser.
  - **Tenancy:** every tenant document carries `tenantId`, and the backend adds the filter. One dataset for all tenants; a dataset per tenant only if a customer requires it.
  - **Permissions:** Refine `accessControlProvider` gates it with `site.content.edit`.
  - The community `refine-sanity` package is only a reference, because it would put the token in the browser.
- [ ] `sanityDataProvider` in the console + backend content endpoints; console "Website" section (pages, news, programmes, coaches, gallery, FAQs) using the CRUD kit + drawers
- [x] `apps/studio` + schemas (documents + sections) + desk structure + i18n (agent-sanity, 2026-09-28)
- [x] GROQ queries + typegen + `next-sanity` client + revalidate webhook route
- [x] Swap the landing loader from the TS content to GROQ; the seed script (NDJSON written; the import is a human step — `apps/studio/README.md`)
- [x] Presentation / visual editing + draft mode (live once a human sets `SANITY_API_READ_TOKEN`)

## Scheduling agenda + calendar sync (confirmed 2026-09-28)

- **UI: HeroUI Pro `Agenda`** (in `@heroui-pro/react` beta.10). It already has day / week / month, drag to move, resize, create by drag, all-day events, time zone and a current-time line. No third-party calendar UI (FullCalendar, react-big-calendar).
- **What we build around it:**
  - **Resource view:** lanes per venue / court / pitch / lane / coach, built on Agenda's time-grid slots.
  - **List view** for mobile widths.
  - **Recurrence:**
    - the `rrule` package (RFC 5545) in `packages/domain`;
    - exceptions ("this one / this and following / all");
    - holidays and term breaks from the season.
  - **Conflict rules (domain, tested):**
    - venue double-booked, coach double-booked;
    - athlete in two teams at once;
    - ratio guard, capacity;
    - outside season / term;
    - coach unavailable (from synced free/busy).
  - Drag in the Agenda runs these rules as a preview (drop target turns red with a reason) before committing, with an idempotency key.
- **Calendar sync, in two phases:**
  1. **ICS subscription feeds** (one-way, no OAuth): one per family, athlete, coach and team. They work with Google, Apple and Outlook. The URL has a revocable secret token and carries no child PII beyond the first name.
  2. **Two-way for staff:** Google Calendar API + Microsoft Graph, called directly (no aggregator).
     - OAuth per user;
     - push (Google watch channels / Graph subscriptions) + incremental sync tokens;
     - we write our sessions into their calendar, and read **free/busy only** (never event details) for coach availability.
     - Nylas / Cronofy only if we need CalDAV / iCloud / Exchange on-prem breadth later.
     - Client secrets are application secrets (a human sets them).
- **Mobile:** schedule stays a list + day strip (native). "Add to calendar" per event via `expo-calendar`, with a permission primer.
- [x] Domain: recurrence (rrule), exceptions, conflict engine, availability + tests (`packages/domain/src/scheduling/`, 57 tests incl. DST — agent-scheduling 2026-09-28)
- [x] Console: Agenda (day / week / month + resource lanes + list), drag with conflict preview, create → stepped session flow (`apps/console/src/components/dashboard/schedule/`)
- [x] ICS feeds (fixture backend: revocable token, first names only) + "Subscribe to calendar" UI (mobile + console). Encore service + real token hashing still to build.
- [ ] Google + Microsoft two-way sync (backend service), free/busy overlay in the Agenda — **UI + model done** (simulated connection status, busy blocks, overlay toggle, Settings → Calendar sync); the OAuth/push/sync-token backend is not built.

## Coach Studio: tactics board, formations, session planner (confirmed 2026-09-28)

**Separate from the Agenda.** The Agenda answers *when / where / who*; Coach Studio answers *what happens inside* a session or match. The only link is that a session can have a Studio plan or lineup attached (`sessionPlanId`, `lineupId`), which the coach opens from the session.

**Libraries: both, each for its own job.**
- **`react-konva`** (canvas) for the board itself: free positioning, drawing arrows / zones, zoom / pan, snapping, hit-testing hundreds of shapes, keyframe animation, PNG / PDF export.
- **`@dnd-kit`** (DOM) for list / grid drag:
  - roster sidebar → board (on drop, convert the pointer to stage coordinates);
  - reorder session-plan blocks and drills;
  - lineup ↔ bench lists;
  - move athletes between teams;
  - reorder formation slots.
- **Not dnd-kit** where HeroUI Pro already drags: Agenda events and Kanban cards use the built-in drag.
- **Mobile:** Skia + Gesture Handler + Reanimated (neither Konva nor dnd-kit runs natively).

What coaching tools call it: **tactics board / session planner / drill designer**. There is no HeroUI Pro component for it, so it's built in-house on a canvas engine.

- **Engine:** `react-konva` (MIT) on web. On mobile, `@shopify/react-native-skia` + Gesture Handler + Reanimated for viewing and light editing (move players, draw arrows).
  - Not tldraw: a production licence is required.
  - Not Excalidraw: the hand-drawn look is off-brand.
- **Surfaces from the sport registry** (`SportConfig.studio`):
  - football: full / half / third pitch, 5 / 7 / 9 / 11-a-side;
  - futsal;
  - basketball: full / half court;
  - tennis court;
  - handball / volleyball courts;
  - **swimming uses a set builder, not a field** (e.g. 8×50 free on 1:00, with zones / pace);
  - martial arts: technique sequences.
- **Board model (JSON, versioned):**
  - surface, player tokens (linked to real athlete ids, or generic);
  - formation;
  - arrows typed pass / run / dribble / shot;
  - zones, equipment (cones, mannequins, goals);
  - text notes;
  - **frames** (keyframes, animated playback).
- **Features:**
  - a formation library per sport (4-3-3, 4-4-2, 3-5-2…);
  - drag the real squad onto the pitch, with RSVP / injury / eligibility shown on each token;
  - a lineup + bench for match events;
  - set pieces;
  - a drill library (own + academy + templates);
  - a **session plan builder** (warm-up → drills → game → cool-down with durations and intensity) attached to the calendar session;
  - animated playback;
  - export PNG / PDF (video later);
  - share to athletes ("your position / your role"), read-only in the athlete app;
  - undo / redo, snapping, keyboard shortcuts;
  - offline drafts on mobile.
- **Later:**
  - the AI coach assistant drafts drills / plans onto the board (coach approves);
  - match analysis overlays from Vision.
- **Also use from HeroUI Pro:**
  - `holo-card` for the FIFA-style player card;
  - `radar-chart` for attributes;
  - `kanban` for trials / registrations pipelines;
  - `map` for branches;
  - `chat-*` + `prompt-input` for the AI assistants;
  - `timeline` for the career timeline.
- [x] Domain: board schema (zod), formation library, drill + session-plan model, swim set model + tests
- [x] Console: Coach Studio (Konva) — board editor, formations, drill library, session planner, playback, export
- [x] Mobile coach: board viewer + light editor, lineup on match day — react-native-svg + Reanimated + Gesture Handler today; Skia swap is a follow-up (native module)
- [x] Mobile athlete: "my role" read-only board

## Footbar integration: football wearable data (decided 2026-09-28)

Source: `Footbar API Reference (v1).yaml`.
- **What it is:** the Footbar Meteor leg tracker; football only (their policy forbids other sports).
- **Auth:** OAuth2 authorization code + PKCE. The access token lives 8h; the refresh token is **single-use and rotates**.
- **Webhooks:** session create / update / destroy and user deauthorised. They must be acked with 200 within 2s and are retried 3×. **No signature.**
- **Data:**
  - profile and session summaries (distance, sprints, max / avg sprint speed, HSR+, shots, shot speed, passes, activity %, playing time, rating, 5-min distance splits, match type, position);
  - optional **EPTS** timelines (paid per request, up to 150 MB streams, no x/y).
- **Limits:** Discovery tier is free for ≤100 players but capped at **100 requests / week**; Starter is €2,500 / yr for ≤500 players.

**Design**
- **Package `packages/footbar`:** a typed client generated from the OpenAPI file (openapi-typescript), plus:
  - zod parsing of every response (the spec has loose types, e.g. `run_count` is a string);
  - an SI → display units helper;
  - a webhook body parser and an EPTS line-stream parser;
  - mapping to our domain.
  - It's testable with recorded fixtures and zero secrets.
- **Backend module `integrations/footbar` (with the backend):**
  - **Connect:**
    - the app opens `api.footbar.com/oauth/authorize` with PKCE + `state` (expo-web-browser / console);
    - the redirect goes to our **https backend callback**, which exchanges the code server-side (it needs the client secret), then bounces to `academorix://integrations/footbar/connected`;
    - the auth code expires in 60s, so the exchange happens immediately.
  - **Tokens:** per-connection access / refresh tokens are stored **encrypted at rest**, never sent to a client. Refresh is **single-flight per connection** (a lock), because the refresh token is one-time; a race would burn it and force re-consent. `invalid_grant` → the connection is marked "needs reconnect" and the guardian / athlete is notified.
  - **Webhooks:**
    - they are unsigned, so treat the body as a *hint only*;
    - the callback URL carries an unguessable path token;
    - ack 200 immediately, enqueue, then **re-fetch the session through the API** with the stored token (never trust the payload);
    - idempotent on `(object_id, aspect_type, event_time)`;
    - `authorized:false` → revoke and purge the tokens.
  - **Budget:**
    - webhook-driven only (no polling), one `session/detail` per new session;
    - a per-app request meter that alerts at 70% of the weekly cap;
    - handle 429 with backoff.
    - Discovery's 100 req / week won't cover real use: plan for **Starter** at launch, and pass the cost on as a paid add-on.
- **Matching and use:**
  - a Footbar session is attached to the athlete's scheduled Academorix session / match by time overlap + team; if nothing matches, it's shown as "own training";
  - metrics go to the attendance record and the player profile (charts, 5-min splits, season trends);
  - team load view for coaches (weekly distance, HSR+, sprints; acute:chronic load later in AI);
  - **suggested** PlayerCard changes (PAC from sprint speed / acceleration, SHO from shot speed / count), which the coach approves. Measured data never silently overwrites assessments.
- **EPTS (paid):** coach-triggered only, per match, with a cost confirmation. The backend streams line by line (Retry-After on 503) and stores **aggregates only** (gesture timeline summary, shot list, speed bands), not the raw stream.
- **Privacy / minors:**
  - only football athletes can connect;
  - guardian consent in our Consent center before connecting ("Share Footbar data with <academy>");
  - store the minimum profile fields (not height / weight / DOB beyond what we already hold);
  - disconnect deletes the tokens and stops sync, and the academy can keep or delete the imported stats per retention policy;
  - `AGENTS.md` PII rows get Footbar data added.
- **Secrets:**
  - `FootbarClientId` (config) and `FootbarClientSecret` are **application secrets**: `secret("FootbarClientSecret")`, value set by a human;
  - the webhook path token is also a secret.
  - The client secret is shown once by Footbar: store it straight into the vault; never in chat or files.
- **Decided 2026-09-28:**
  - one Academorix Footbar app for all academies;
  - EPTS at launch (coach-triggered per match, cost confirmation, per-session fee passed through to the academy);
  - tracker mode: `read_from_trackers` (academy fleet) recommended first, pending the user's confirmation. The reasons:
    - full squad coverage in every match / session;
    - consent is prompted automatically on first use;
    - we only ever see academy sessions, never a child's private play (data minimisation);
    - the fleet must be registered with Footbar;
    - a second `read` app for player-owned trackers comes later if families ask.
- **Original questions:**
  1. Scope `read` (players own their trackers) vs `read_from_trackers` (the academy lends its own fleet; players get a push to consent). One scope per Footbar app, so both models mean two apps.
  2. One platform Footbar app for all academies (we pay, players counted across tenants) vs each academy brings its own client id / secret.
  3. Tier at launch (Starter?), and whether EPTS is offered.
- [x] `packages/footbar`: generated types + zod + client (token refresh with a single-flight hook) + webhook / EPTS parsers + mapping + tests
- [x] Domain: `ExternalConnection` (provider, status, scopes, connectedBy), `WearableSession` + metrics, the matching rule, the suggested-attribute rule + tests
- [x] Fixtures: two connected footballers with 6 weeks of sessions
- [x] Mobile:
  - family / athlete: "Import my Footbar stats" connect card (with consent), sessions list, session detail (splits chart, sprints, shots);
  - coach: session load per player
- [ ] Console:
  - Settings → Integrations → Footbar (status, connected players, request meter);
  - athlete profile Footbar tab;
  - team load report
- [ ] Backend: OAuth callback, encrypted token store, single-flight refresh, webhook endpoint + queue, re-fetch worker, EPTS job

## Delivery & platform work

- [x] `apps/console` (agent-console): Vite + React Router 7 + Refine; move `/dashboard` out of Next; PWA manifest + service worker; `wrangler.jsonc`
- [ ] Rename `apps/web` → `apps/landing`; `NEXT_PUBLIC_CONSOLE_URL` for Sign in
- [ ] Wrangler deploy: landing (OpenNext on Workers) + console (static assets, SPA fallback); preview + production environments; custom domains (DNS on Cloudflare). Deploying needs your Cloudflare account and a go-ahead
- [ ] `apps/desktop`: Tauri v2 shell around the console build, auto-update, code signing (macOS/Windows)
- [ ] Better Auth in the backend: passkeys, 2FA, social login, magic link; mobile Face ID unlock + re-auth for payments
- [~] iam service + audit log service + console Audit log viewer + per-record History tab — `@academorix/audit` + fixture wiring + `/settings/audit` viewer + `<HistoryTab>` done (agent-audit, 2026-09-28); Encore `audit` service (append-only table, RLS FORCE, chain-head anchor) still to build
- [ ] Feature flags / entitlements per tenant
- [ ] Resend + React Email templates; `expo-notifications` push; permission primers on mobile
- [ ] Lottie moments (4) on mobile; haptics standard
- [~] PostHog (mobile + console), GA4 + Search Console + consent banner (landing), typed event catalog — code + wiring done (debug adapter until keys are set); PostHog RN needs its native SDK + a native consent sheet; Search Console verification is a human step
- [ ] SEO: dynamic OG images, sitemap, robots, JSON-LD
- [ ] Skills: check skills.sh for PostHog, Tauri and OpenNext/Cloudflare skills

## In progress

- [~] **Console (agent-console)**: moving to `apps/console` (Vite + React Router + Refine)
  - [~] Refine: data provider over `AcademorixClient`, auth provider, access-control provider (console roles/grants), resources generated from the sidebar
  - [~] Full sidebar — every module with nested items, ⌘K command palette
  - [~] CRUD kit — HeroUI Pro data grid, bulk ActionBar, create/edit forms, confirm dialogs, CSV export
  - [~] Medusa-style overlays — RouteFocusSheet, RouteDrawer (sm 400 / md 560 / lg 760 / xl 1040 / full), stacked drawers, stepped creates (stepper), unsaved-changes guard
  - [~] Convert M1 modals (e.g. "New branch") to drawers
  - [~] Responsive console for staff on phones (sidebar → top bar, tables → cards)
- [~] **M2 Athletes (agent-m2)** — status lifecycle, guardians + consents + comms prefs, documents with expiry, enrollments, transfers with approval, eligibility, career timeline, bulk CSV import (dry run), family + coach mobile screens

## Create-flow standard (decided 2026-09-28)

Every create in the console uses one `CreateFlow` component. Its tier is set per resource, in code next to the Refine resource (coded, not a runtime form engine).

| Tier     | Shell                                                                                                       | When                                                   |
| -------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `focus`  | RouteFocusSheet + stepper. URL-bound (e.g. `/dashboard/athletes/new`); full page on hard refresh            | Multi-section, dependent data, money, or notifications |
| `drawer` | RouteDrawer, single step. Also opens as a StackedDrawer inside a focus flow without losing the parent draft | About 3–8 fields, no dependencies                      |
| `inline` | Popover / inline edit                                                                                       | Rename, status toggle, tag                             |

All tiers share:

- [ ] the same field components;
- [ ] per-step validation on Continue, and Back;
- [ ] the unsaved-changes guard;
- [ ] a permission-aware footer (`useCan`);
- [ ] a **Review** step before any create that touches money or notifies people;
- [ ] a local draft per flow, resumed if closed and cleared on success.

Pattern reference: Medusa admin (MIT). `RouteFocusModal` + `ProgressTabs`, `RouteDrawer`, `StackedFocusModal` / `StackedDrawer` + `StackedModalProvider`, `RouteModalForm`, in `~/Downloads/2026/archive/medusa-develop/packages/admin/dashboard/src/components/modals/`. Rebuilt on HeroUI Pro Sheet + Stepper and Next intercepting routes.

Drawer sizes: `sm` 400 · `md` 560 · `lg` 760 · `xl` 1040 · `full`. Right-side on desktop; bottom sheet below 900px. Stack depth is capped at 3.

### Create flows per module

| Module | Create                       | Tier   | Steps                                                                                                                           |
| ------ | ---------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------- |
| M1     | Season                       | focus  | Details (org, dates, cut-off) → Registration windows → Age rules → Review                                                       |
| M1     | Branch                       | focus  | Details → Region & currency → Sports & facilities → Review                                                                      |
| M1     | Region                       | drawer | —                                                                                                                               |
| M2     | Register athlete             | focus  | Athlete → Guardians & consents → Documents → Enrollment (team, season, eligibility check) → Membership & first invoice → Review |
| M2     | Transfer                     | focus  | From → To (team/branch, effective date) → What carries over (D1 share scope) → Approval → Review                                |
| M2     | Document                     | drawer | —                                                                                                                               |
| M2     | Guardian link                | drawer | —                                                                                                                               |
| M3     | Team                         | focus  | Details (sport, age group, level) → Branch & season → Coaches → Capacity & squad rules → Review                                 |
| M3     | Trial                        | drawer | —                                                                                                                               |
| M4     | Registration (staff-entered) | focus  | Applicant → Programme & season → Trial slot → Waitlist/offer → Review                                                           |
| M4     | Offer                        | drawer | —                                                                                                                               |
| M5     | Training schedule            | focus  | Team & venue → Recurrence (RRULE, exceptions) → Invitations & reminders → Review                                                |
| M5     | Match / fixture              | focus  | Teams / opponent → Date, venue, meet time → Squad → Notify → Review                                                             |
| M5     | One-off session              | drawer | —                                                                                                                               |
| M6     | Invoice                      | focus  | Payer & athlete → Lines → Tax & discounts (preview) → Delivery & due date → Review                                              |
| M6     | Refund / credit memo         | focus  | Payment → Amount (full/partial) → Reason & approval → Review                                                                    |
| M7     | Membership plan              | drawer | —                                                                                                                               |
| M7     | Membership                   | focus  | Athlete & payer → Plan & start → Proration preview → Sibling discount → Review                                                  |
| M8     | Staff member                 | focus  | Person → Role & branches → Pay (per session / salary) → Documents & right to work → Safeguarding check → Review                 |
| M8     | Leave request                | drawer | —                                                                                                                               |
| M9 ✅  | Visitor / day pass           | drawer | —                                                                                                                               |
| M10    | Announcement                 | focus  | Message (EN/AR) → Audience (org/branch/team/role) → Channels & schedule → Preview → Review                                      |
| M11    | Competition                  | focus  | Format (league/knockout) → Teams → Fixtures generation → Scoring rules → Review                                                 |

- [~] CreateFlow component + tiers (agent-console)
- [~] M1 flows live: Season, Branch, Region (agent-console)
- [x] M2 flows live: Register athlete, Transfer, Document, Guardian link (agent-athletes-console, 2026-09-28). Waited for agent-m2's API: `validateAthleteDraft(step, draft)`, `adminEligibilityPreview`, and an atomic `createAthlete(draft)` with one idempotency key
- [ ] M3–M11 flows: typed stubs now, made live with each module

## Next (after the in-progress work)

- [x] Wire M2 into the console — athletes table, stepped "Register athlete" sheet, profile drawer, bulk actions, import flow
- [ ] Visual QA — console desktop + 375px; mobile coach & athlete personas, light mode, new tab icons
- [ ] Replace hand-drawn console charts with HeroUI Pro charts

## Modules (domain → API → mobile → console, with tests)

Each module ships in this order:

1. **Domain** types and rules, with unit tests (valid and invalid transitions).
2. **API contract and fixture**, which enforce role checks, idempotency and isolation, with tests.
3. **React hooks.**
4. **Mobile persona screens.**
5. **Console:** Refine resource, CRUD table, create flow, drawers and bulk actions.
6. **Docs:** a TASKS.md note.

Every module must pass `pnpm verify` before it counts as done.

- [x] M1 Structure & Seasons — organizations, branches, regions, season lifecycle, registration windows, age rules, rollover, sport overlay
  - [x] Domain: `seasons.ts`, `structure.ts`, 27 tests
  - [x] API: 5 reads + 8 writes, owner/admin only, 20 tests
  - [x] Console pages: structure, seasons, season detail, sports settings
  - [~] Convert to drawers + stepped create flows (agent-console)
- [~] **M2 Athletes** (blueprint §12.1, §9.1) — agent-m2
  - [~] Status lifecycle: active → suspended → reactivated / archived, with reasons
  - [~] Guardians:
    - relationship, primary guardian and ordering;
    - consents (photo, medical, transport), recording who gave them and when;
    - custody note, communication preferences (channels, language), whether they can pick up;
    - rules: a minor can't lose their last guardian, and the membership payer can't be removed.
  - [~] Documents: passport, national ID, medical form, birth certificate, photo consent. Status is derived: valid → expiring (≤30 days) → expired. Can be verified.
  - [~] Enrollments: multi-sport, one active enrollment per team, jersey number unique within the team, ending records a reason
  - [~] Transfers: team → team and branch → branch. Effective-dated and approval-gated (requested → approved/rejected → completed). Completing one closes the old enrollment and opens the new one; history is append-only.
  - [~] Eligibility: M1 age rules + required documents + medical clearance (placeholder until M11 Medical)
  - [~] Career timeline: enrollments, transfers, status changes (awards later)
  - [~] Bulk CSV import: parser, per-row errors, dry-run report, commit
  - [~] API:
    - reads: `adminAthletes` (filters: status, sport, branch, eligibility, document alerts; cursor), `adminAthlete(id)`, `athleteTimeline`, `adminEligibilityPreview`;
    - writes: create (atomic draft), update, status, bulk update, import, guardian links, consents, documents, enroll/end, transfer request/decision/completion;
    - family side: guardians can update consents and preferences and add document records for their own children.
  - [~] Tests: role checks (owner, front desk, coach, parent, athlete), state transitions, transfer enrollments, guardian/payer guards, import dry run vs commit, idempotent replays, family isolation
  - [x] Global ID links (Academorix ID, cross-academy) on fixtures — agent-facilities-globalid, 2026-09-28: `{ found }`-only lookup by ID + DOB (rate limited per caller, logged, audited), link requests, guardian / adult-athlete approval of a field subset in the app (medical + safeguarding never shareable), revoke / withdraw, audited shared reads; console `/people/links`, mobile `/academorix-id` + approval sheet
    - [ ] 🔒 needs a platform person-registry service + a data-residency decision before it can leave fixtures
  - [~] Mobile:
    - family child profile: guardians, consents, preferences, documents, eligibility, timeline;
    - coach player profile: documents and eligibility badges, timeline;
    - household list on the Family tab.
  - [x] Console: athletes table, Register athlete flow, profile drawer (tabs: profile, guardians, documents, enrollments, timeline), transfer flow, bulk actions, import flow
- [ ] **M3 Teams & Coaching** (§12.2, §12.3)
  - [ ] Roster operations: add/remove athletes and set captain, enforcing capacity and the sport's squad-size limits from the registry
  - [ ] Multi-season team history; archive a team but keep its history
  - [ ] Trials: trialist → offer → enroll
  - [ ] Coach assignments (head coach / assistant, effective-dated), coach certifications and availability slots
  - [ ] Conflict detection: no coach double-booked across branches (decision D3)
  - [ ] Safeguarding gate hook: no assignment without a verified check (enforced in M11)
  - [ ] Mobile: coach Roster tab (roster edits, captain), availability; family sees team and coaches
  - [ ] Console: teams table, Team create flow, roster drawer (xl), coach assignment drawer, trials
- [~] **M4 Enrollment & Waitlist** (§12.4, §16.8) — on fixtures (agent-enrollment-crm, 2026-09-28; see TASKS.md "M4 Enrollment & CRM")
  - [~] Registration requests from the family app and the public link (`submitRegistration` / `submitPublicRegistration`), obeying M1 windows and capacity — the public web form itself (landing) is not built yet
  - [x] Trial booking onto trial sessions (fixture-seeded until Teams → Trials schedules real ones; `world.events` of kind `trial` are picked up too)
  - [x] Waitlist per team with positions (sibling → returning → standard, then join time); a freed place is auto-offered with a 72h deadline, then passes to the next in line
  - [x] Accepting an offer creates the athlete + enrollment + membership + first invoice (the payment link)
  - [x] States: registration submitted → in review → accepted / waitlisted / declined / withdrawn; offer sent → accepted / declined / expired / withdrawn; lead new → contacted → trial booked → trial done → offer → won / lost
  - [x] Leads / CRM: sources, pipeline stages, owner, follow-ups, activities, consent-aware messaging, conversion attribution
  - [x] Mobile: families request a place, see their waitlist position, accept / decline offers (then pay the first invoice)
  - [~] Console: registrations (+ review drawer), waitlist, offers, leads pipeline (Pro kanban) — the staff-entered stepped "Registration" create flow is not built (front desk uses "Add lead" → trial, or Register athlete)
- [ ] **M5 Scheduling & Attendance** (§13.1, §13.2, §13.5)
  - [ ] Recurring training: RRULE expansion, edit this / all future, exceptions, cancel with reason and a weather flag
  - [ ] Events and invitations: whole team or individuals, RSVP (done), reminders at most 1 per 24h, iCal feed per user
  - [ ] Attendance review: draft → submitted → confirmed/rejected, with delegation to assistants and submitted-by vs confirmed-by
  - [ ] Capture methods: manual, QR, NFC wristband, self check-in. Gates/readers and credentials (§13.7) with a debounce window.
  - [x] Analytics: attendance %, streaks, no-shows, alert after consecutive absences — explainable drop-out risk list, RSVP vs actual, by team / coach / athlete / branch / sport, athlete drill-down; console `/attendance/analytics` (agent-reports, 2026-09-28)
  - [x] Facility conflict detection (M11 Facilities): sessions see facility bookings + blackouts / maintenance through `externalSlots` on the scheduling conflict context; bookings run the same `detectConflicts` (agent-facilities-globalid, 2026-09-28)
  - [ ] Mobile: coach week view and QR check-in; family and athlete calendars and reminders
  - [ ] Console: calendar, Training schedule create flow, registers, analytics
- [ ] **M6 Billing & Payments** (§16.3) — the academy's income from families
  - [ ] Invoices: line items, tax by region, due dates, PDF (later). States: DRAFT → ISSUED → PARTIALLY_PAID → PAID / OVERDUE / VOID
  - [ ] Transaction ledger: charge, capture, refund, credit, payout; entries are immutable, amounts in integer minor units
  - [ ] Payments: card, saved card, Apple/Google Pay, payment links, cash or bank transfer at the desk (the Stripe adapter comes in Stage 4)
  - [ ] Full and partial refunds, credit memos applied to future invoices
  - [ ] Dunning: multi-step reminders for due and overdue invoices
  - [ ] Session-credit ledger: buy a pack of 10, one consumed per session
  - [ ] Idempotency on every money write; optimistic locking on invoices
  - [ ] Mobile: family pays, sees receipts, credits and refunds
  - [ ] Console: invoices, payments, refunds and credit memos, Invoice and Refund create flows, bulk remind/void
- [ ] **M7 Memberships** (§16.5, decisions D4/D5)
  - [ ] Plans: monthly / termly / annual, by programme or team, with trial days
  - [ ] One membership per child, one payer (D5); other guardians see it read-only
  - [ ] Automatic recurring invoices, proration, upgrade/downgrade
  - [ ] Pause / resume / cancel at period end / reactivate, independently for each child
  - [ ] Sibling discount rule engine, re-checked when a membership starts or is cancelled
  - [ ] Dunning per membership, not one blanket suspension
  - [ ] Family view: all memberships grouped by child, next bill, credit balance (D4: one invoice per membership; the family view combines them)
  - [ ] Mobile: family memberships (partly done); console: plans, memberships, Membership create flow
- [ ] **M8 Staff & HR** (§10.18)
  - [ ] Staff profile linked to a user; employment type (salaried / hourly / per session)
  - [ ] Pay rates, bonuses, allowances, contracts
  - [ ] Legal and right-to-work documents (visa, work permit, Emirates ID, insurance) with expiry alerts
  - [ ] Certifications, leave, onboarding/offboarding. States: ONBOARDING → ACTIVE → ON_LEAVE → OFFBOARDED
  - [ ] Staff transfers: close the assignment and open a new one (§9.1)
  - [x] Payroll inputs (delivered sessions per branch, decision D2), consumed by Finance — `deliveredSessions()` in `domain/finance/payroll.ts` (agent-finance-ops)
  - [ ] Console: staff, Staff member create flow, documents, leave
- [x] **Finance ops: expenses + payroll + P&L** — agent-finance-ops, 2026-09-28, on fixtures (TASKS.md "Finance ops")
  - [x] Domain `finance/`: expenses (categories → `expense:<code>`, vendors with TRN, `FileRef` receipts, VAT split + reclaim rule, per-branch cost centre, four-eyes + threshold approval, reimbursements, recurring templates without month-end drift), payroll (salary pro-rata, per delivered session / match with assistant rate, private-session commission, allowances, adjustments / deductions, four-eyes run approval), bank CSV + WPS SIF, ledger P&L. All postings on the commerce ledger. 26 tests
  - [x] API `FinanceApi` + fixture + hooks; iam `expenses.*` / `payroll.*`; audit targets `expense` / `vendor` / `pay_profile` / `pay_run`; masked bank details. 10 tests (+3 iam)
  - [x] Console: `/finance/expenses` (+ new / detail / recurring / vendors / categories), `/finance/payroll` (+ prepare / run / profiles), `/finance/overview`
  - [x] Desk payments (`recordDeskPayment`, `payments.record_desk`, "Take payment" on the order drawer). 2 tests
  - [ ] Receipts through platform/files; WPS employer settings UI; budgets; refund-at-desk for cash sales; Encore `expenses` service
- [x] **M9 Reception & Approvals** (§10.20) — agent-front-desk, 2026-09-28, on fixtures (TASKS.md "M9 Front desk")
  - [x] Domain `front-desk/`: visitor log (minimal PII, 30-day redaction, badges, "never alone with minors" escort flag, overstay), day passes (per-venue daily capacity, single use), reception (arrival states on safety's timeline, desk stages = Arrived / Checked in only, session phases, walk-in lookup incl. last-4 phone digits), approvals read model (kinds, SLA/overdue, sort, counts, decision gate). 16 tests
  - [x] API `FrontDeskApi` + fixture + hooks: board, desk check-in / pickup through safety (`advanceSession` / `verifyPickup`), walk-in lookup, visitor log + escort + sign-out, day-pass sale as a commerce order (`createOrder`), approvals inbox aggregating refunds (M6), transfers + documents + playing-up (M2), discounts (M7), leave (M8), deciding through each owning module's API. 15 tests
  - [x] iam: `reception.use`, `reception.checkin` (head coaches via their team grant), `visitors.manage`, `approvals.view`, `leave.approve`; audit actions `visitor.*`, `day_pass.*`, `approval_request.decided`
  - [x] Console: `/front-desk` (Reception board + walk-in lookup + pickup drawer + quick actions), `/front-desk/visitors` (+ `new` visitor drawer flow, `day-pass` sale flow with review), `/front-desk/approvals` (bulk approve / decline); nav items live
  - [x] Mobile: "Front desk" quick check-in (`app/front-desk`), entry on coach Today for staff with `reception.checkin`
  - [ ] Issue and replace wristbands/cards (with M5 credentials) · live check-in monitor on a wall screen
  - [ ] Request APIs in their modules for playing-up (M2), discount requests (M7) and leave (M8) — the inbox holds interim requests until then
  - [ ] Commerce "record a desk payment" (cash / terminal) so a day-pass order can be settled at the desk
- [ ] **M10 Communication** (§16.1, §16.2, §10.11)
  - [ ] Announcements targeted by org / branch / team / role, scheduled publish, read tracking
  - [ ] Messaging: one-to-one and group threads, scoped to branch or team, read receipts, attachments
  - [ ] Notification templates per locale; channel routing (push / email / SMS / WhatsApp); per-user preferences
  - [ ] Mobile: inbox and messages; console: announcements (Announcement create flow), messages, templates
- [ ] **M11+ Waves 2–3**
  - [ ] Matches: squads, lineups with formations, publish lineup, results by scoring strategy (goals, points, sets, time, distance, belt), MOTM, recap. States: SCHEDULED → LINEUP_SET → IN_PROGRESS → COMPLETED / POSTPONED / CANCELLED
  - [ ] Progress: assessments recorded against a versioned attribute set, skill cards, coach notes (coach-only or shared), belt grading (grading events, ranks, results)
  - [x] Performance tests: batteries, results, age-band benchmarks (agent-development, 2026-09-28): batteries per sport × age in `SportConfig.performance`, bulk grid entry, norms by age / gender (P10–P90, performance percentiles), trends, PB detection → player-card suggestions the coach approves; gala times feed the same history. Console `/development/performance`, mobile athlete / family "Tests & awards".
    - [ ] Tenant-editable norm tables (today: coded reference norms v1); coach PB review on mobile; Encore `academy/development` sub-domain (tenant-scoped tables, RLS FORCE)
  - [ ] Medical: injuries, treatments, clearances with expiry, and an eligibility gate on squad selection; restricted access, encrypted
  - [ ] Safeguarding: background/DBS checks, blocking unvetted assignments, confidential incident workflow, consent register
  - [x] Competition: leagues, round-robin generation, seeded brackets, standings by scoring strategy (agent-development, 2026-09-28): league / cup / gala / tournament; `SportConfig.competition` (points rule, tie-breakers incl. head-to-head mini-table, gala placing points, knockout decider); fixtures mirrored to the schedule as match events; results (score + scorers, tennis sets, gala swims → PBs); lineups from Coach Studio. Console `/competition`, `/competition/fixtures`, `/competition/standings`; mobile fixtures & results, tables, coach result entry.
    - [ ] Individual ladders (tennis); tournament group stages → knockout; Encore `academy/competition` sub-domain; notifications on results / fixture changes
  - [ ] Drills and curriculum: drill library, session plans (coach Plans tab), multi-week curriculums
  - [x] Development pathways and scouting: stages, promotion criteria, scouting reports (agent-development, 2026-09-28): pathways with per-stage criteria (age, tenure, attendance, test percentiles, card overall, coach recommendation), promotion → team transfer; restricted scouting notes (private / coaches / panel), prospects, watch lists, trial invite → CRM lead. Console `/development/pathways`.
    - [ ] Goals (athlete Goals tab); pathway editor UI (API `savePathway` exists); scouting on mobile
  - [x] Awards and certificates: award types, certificates (agent-development, 2026-09-28): templates (player of the month, belt grading, swim level, milestone, custom), progression + once-per-period rules, shareable certificate with the minors consent rule, history on the profile. Console `/development/awards`; mobile awards + share.
    - [ ] Auto-grants from events (attendance milestones, gradings); badge wall; certificate PDF / image export (needs view-shot)
  - [x] Facilities and resource booking on fixtures (agent-facilities-globalid, 2026-09-28): facilities on scheduling resources (venue / hall / court / pitch / pool / lane), opening hours, blackout dates, maintenance windows, sub-divisions (half pitch, lane N); internal holds + hires with hourly / peak pricing → commerce order for members (external hirers billed offline); scheduling conflict engine both ways; utilisation report; console `/facilities` (Spaces · Day · Utilisation · Map) + `/schedule/bookings`; mobile "Book a court or lane" where the academy enables public booking. Per-academy switch (`publicBookingEnabled`), not a build flag.
    - [ ] Encore `academy/facilities` sub-domain (tenant-scoped tables, RLS FORCE); paid-hire cancellation → refund flow; external hirer accounts (so external hires get an order); recurring hires (block bookings); deposits; hirer-facing public booking page on the landing
  - [~] Reporting (agent-reports, 2026-09-28): owner KPI row on the Overview; `/reports` — revenue (invoiced vs collected, ledger), arrears ageing, retention / churn cohorts, coach utilisation, capacity / occupancy, enrollment funnel — each with filters, table view, CSV export (audited), print-to-PDF; saved reports + scheduled email reports (`report-digest` template). Open: sending (Resend), the Encore `academy/reporting` sub-domain + scheduler job, cross-region roll-up with FX
  - [ ] Integrations and webhooks; data lifecycle / GDPR (export, erasure, retention)
  - [ ] Digital wallet passes; public site / CMS (with Sanity)
  - [ ] AI assistant: backend-first, persona agents, tools that re-check permissions, audit (decision D6)

## Open requests from agents

- [ ] `SportConfig.programme` field (asked by 3 agents) — removes derived programme mappings in web + mobile
- [ ] `TeamSummary.attendanceByWeek` — coach weekly sparkline
- [ ] Read models for coach Plans, coach Notes, athlete Goals (arrive with later modules)
- [ ] Family-level `guardians` list (covered by M2)
- [ ] Responsive display type utilities in `apps/web/styles/globals.css`
- [ ] Wordmark SVGs: convert the name to outlines (render correctly as `<img>`)
- [ ] Mobile: fix Uniwind startup theme-transition warning
- [ ] Mobile: sweep transition between tabs
- [ ] Mobile: 2px volt underline on changed numbers
- [ ] Mobile: tenant header-band colours

## Platform & product

- [?] **Sanity** for landing + academy public-site content — needs a Sanity project (use an existing one or create one?)
- [ ] **Stage 4 — Encore backend**: implement the `AcademorixClient` contract; Better Auth; Stripe Connect; tenant isolation (RLS); domain events
- [~] Arabic / RTL — mobile + web (landing `/ar` done 2026-09-28: RTL, Arabic fonts, hreflang, AR headings; body copy pending)
- [ ] Legal pages + landing footer links
- [ ] Real document upload — virus scan, signed URLs
- [ ] Push notifications
- [ ] Offline attendance sync (Wave 4)
- [?] Should console-only staff (owner, finance, front desk) also get mobile app access?

## Housekeeping

- [?] First git commit — nothing is committed yet
- [?] "by figentra" endorsement on the landing site (currently omitted — Academorix is standalone)
- [ ] Keep disk space free — the disk filled once; build caches (Xcode DerivedData, `.next`, pnpm store) are safe to clear
