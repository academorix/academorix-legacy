# Academorix: status, gap analysis and master checklist

As of 2026-09-28. This file is the roll-up. `TASKLIST.md` holds the per-module detail, and `TASKS.md` holds each agent's delivery log.

Legend: ✅ done and verified · 🟡 built on fixtures / partially verified · ⬜ not started · 🔒 needs a human (account, secret, decision).

---

## 1. Where every surface stands

| Surface                        | Stack                                                                  | State   | Honest summary                                                                                                                                                                                                                                                                                                                       |
| ------------------------------ | ---------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Mobile** (`apps/mobile`)     | Expo SDK 57, HeroUI Native (+Pro), Uniwind Pro, Expo Router NativeTabs | 🟡      | Feature-rich on **fixtures**. Three role-aware personas, about 90 screens. It runs on the iPhone 17 Pro simulator dev build. Not yet built:<br>• a real backend and real auth;<br>• the native modules camera, push, calendar, Stripe, Skia and view-shot;<br>• EAS builds and store listings;<br>• Arabic/RTL;<br>• offline sync.   |
| **Console** (`apps/console`)   | Vite + React Router 7 + Refine + HeroUI Pro, PWA                       | 🟡      | About 145 components. Refine runs on our fixture data provider. It has:<br>• the drawer system and stepped create flows;<br>• Shopify-style settings;<br>• every module's pages.<br><br>It's partly clicked through as owner and front desk. The ~1 MB UI chunk needs splitting. There's no real auth, no deploy and no Tauri shell. |
| **Landing** (`apps/web`)       | Next 16 + Sanity (next-sanity 11), OG/JSON-LD                          | 🟡      | Its 71 pages build and read **live Sanity content** (42 docs published), with a local fallback. Not yet done:<br>• the Arabic routes;<br>• real forms (waitlist, demo, DPA are client-only);<br>• analytics and consent;<br>• the revalidate webhook;<br>• the deploy;<br>• the rename to `apps/landing`.                            |
| **Studio** (`apps/studio`)     | Sanity Studio **v4.22** (maintenance line; v6 is current)              | 🟡      | It has 7 document types and 62 section types, EN/AR, Presentation and typegen, and it runs locally. It is **not deployed**, because `sanity deploy` hasn't been run. The Sanity v6 upgrade is still to decide.                                                                                                                       |
| **Domain** (`packages/domain`) | TypeScript, zod, rrule                                                 | ✅      | 328 tests. It holds the rules for every module: athletes, scopes, scheduling, safety, notifications, commerce ledger, player cards, studio, wearables.                                                                                                                                                                               |
| **API** (`packages/api`)       | Client contract + **fixture adapter** + React Query hooks              | 🟡      | 170 tests. The contract is complete for the fixture world. There is **no real transport**: no Encore client, HTTP adapter or auth headers.                                                                                                                                                                                           |
| **Other packages**             | `brand`, `tenancy`, `footbar`, `emails`                                | ✅ / 🟡 | The tenancy package (10 tests), Footbar client (33) and React Email (9) are done. `iam`, `identity`, `audit`, `forms`, `analytics` and `i18n` **don't exist yet**.                                                                                                                                                                   |
| **Backend**                    | none                                                                   | ⬜      | Everything above runs on fixtures. This is the biggest remaining block.                                                                                                                                                                                                                                                              |
| **Repo hygiene**               | pnpm + Turbo                                                           | ⬜      | Missing:<br>• **Git commits:** there are none at all.<br>• **Lint/format:** no oxlint, oxfmt, lefthook or changesets.<br>• **CI:** none.<br>• **Remote:** none.<br><br>`verify` is typecheck + test only.                                                                                                                            |

---

## 2. Identity, IAM and audit: the decision

### Recommendation: **Better Auth, in our backend. No Clerk, no Clerk Organizations.** Tenancy, IAM and audit are our own TypeScript.

| Question                                                                    | Clerk (+ Organizations)                                                                                             | Better Auth (self-hosted, TS)                                     |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Child and family data residency (UAE/KSA PDPL)                              | Hosted by Clerk (US/EU). User PII leaves the region.                                                                | In **our** Postgres, in-region                                    |
| Tenant model                                                                | Flat orgs + roles. It can't express our **scope tree** (academy → org → region → branch → team) or grants on a path | We keep our scope tree and grants. Better Auth only authenticates |
| Families: one parent, many children, several academies                      | Awkward: each child is a user or metadata; per-MAU billing counts every family member                               | Persons + guardian links are ours; users are just credentials     |
| Passkeys, 2FA, social, magic link, email OTP                                | ✅                                                                                                                  | ✅ (plugins)                                                      |
| Mobile (Expo)                                                               | ✅ SDK                                                                                                              | ✅ `@better-auth/expo` + bearer/JWT (JWKS)                        |
| SSO/SAML for large academy groups                                           | ✅ (paid)                                                                                                           | ✅ SSO plugin                                                     |
| Cost at scale (parents + athletes)                                          | Per-MAU, grows with every family                                                                                    | Infra only                                                        |
| Lock-in                                                                     | High (user store, org model, UI)                                                                                    | None (our DB, MIT)                                                |
| Speed to first login                                                        | Faster                                                                                                              | A few days more                                                   |
| Consistency with the Basalt architecture (ADR-0153, identity = Better Auth) | Diverges                                                                                                            | Matches                                                           |

We use Better Auth for **authentication only**: users, sessions, credentials, passkeys, 2FA, OAuth, magic link, JWT/JWKS, API keys. We do **not** use its `organization` plugin, because tenancy and IAM are ours. `packages/tenancy` is already built on that assumption.

### Packages to create

| Package                                       | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Runs on     |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `packages/identity` (`@academorix/identity`)  | Better Auth **client** factories (web + Expo) and session types. It also covers:<br>• the sign-in flows (identifier-first, passkey, magic link, 2FA challenge);<br>• the mobile secure-store session plus Face ID unlock / payment re-auth (`expo-local-authentication`);<br>• the account-switch hook and the rule that a console-only staff account is refused on mobile.                                                                               | web, native |
| `packages/iam` (`@academorix/iam`)            | The typed **permission catalog** (`athletes.create`, `invoices.refund`, `wallet.adjust`, …), `defineRole()`, and **grants on scope paths**. It also has:<br>• a Zanzibar-shaped `check(subject, relation, object)` pure evaluator;<br>• `resolvePermissions(grants, scopePath)`;<br>• the Refine `accessControlProvider` adapter and `useCan`.<br><br>It replaces the hand-written `refine/access-control.ts` and the role constants spread across `api`. | shared      |
| `packages/audit` (`@academorix/audit`)        | The audit event schema (actor, on-behalf-of, tenant, scope, action, target, before/after diff, reason, request id, IP/UA hash) and **PII redaction rules**. It also has:<br>• a hash chain for tamper evidence;<br>• the query model;<br>• the console `AuditLogViewer` + per-record `HistoryTab`;<br>• the "who viewed my child's data" projection (safety already has the shape).                                                                       | shared      |
| Backend `identity` / `iam` / `audit` services | Better Auth server and a single auth handler that turns a request into `AuthData`, alongside:<br>• the grants store + cache;<br>• an append-only audit table (RLS, `FORCE`), fed by an event from every write.<br><br>Secrets: `BetterAuthSecret`, `GoogleClientSecret`, `AppleClientSecret`, `MicrosoftClientSecret`, `ResendApiKey`. Values are set by a human.                                                                                         | backend     |

---

## 3. Remaining work: mobile (technical)

- **Backend wiring** 🔒⬜
  - Swap `createFixtureClient` for the HTTP client.
  - Auth via `@academorix/identity`.
  - Bearer/JWT on requests; token refresh.
  - Idempotency keys already exist.
  - Error mapping.
- **Native modules: one dev-build rebuild** ⬜
  - `expo-camera`: pickup QR scan.
  - `expo-image-picker` + upload: pickup photos, documents.
  - `expo-notifications`: the real `PushAdapter`.
  - `expo-calendar`: "Add to calendar".
  - `react-native-view-shot`: share the player card as an image.
  - `@stripe/stripe-react-native`: card sheet, Apple/Google Pay.
  - `@shopify/react-native-skia`: board renderer.
  - `expo-local-authentication`: Face ID.
  - `expo-web-browser`: Footbar OAuth.
- **Arabic / RTL** ⬜: `packages/i18n`, `I18nManager` + reload, logical styles, Hijri option, Arabic fonts.
- **Offline** ⬜: attendance + RSVP mutation queue with idempotency keys and a conflict inbox (no sync engine).
- **Analytics** ⬜: PostHog RN, typed event catalog, `<Trackable>`, consent, masked replay (off on medical and safeguarding screens).
- **Forms** ⬜: `packages/forms` (zod + native field adapter) replacing ad-hoc forms; a native date/time picker.
- **Quality** ⬜:
  - device QA on all personas and light mode;
  - accessibility (VoiceOver, dynamic type);
  - Maestro E2E smoke;
  - performance (list virtualisation, image caching).
- **Release** 🔒⬜:
  - `eas.json` profiles (development / preview / production);
  - bundle ids, icons, splash;
  - App Store Connect and Play Console apps;
  - privacy nutrition labels (child data!);
  - EAS Update channels;
  - in-app account deletion (Apple rule).
- **Product gaps** ⬜:
  - M3–M11 remainders from TASKLIST;
  - messaging (coach ↔ guardian with safeguarding rules);
  - documents upload;
  - AI "coming soon" cards;
  - card history needs past-season enrollments;
  - tennis / basketball stat sources.

## 4. Remaining work: console (technical)

- **Backend wiring** 🔒⬜:
  - a Refine data provider over the HTTP client;
  - `authProvider` on Better Auth (cookie session);
  - `accessControlProvider` from `@academorix/iam`;
  - audit log + History tabs from `@academorix/audit`.
- **Integration fixes** ⬜:
  - merge the duplicate business-entity stores (console `fixture-settings.ts` vs API fixture);
  - remove the duplicate Finance "Refunds";
  - delete the dead `flows/stubs.ts` entries (M2, M10 announcement) and the unreachable safeguarding spec;
  - wire safety `RatioRule` into scheduling's `RatioGuard`;
  - make the Agenda "now" line use academy time;
  - wire `ScopePicker` into every create flow;
  - make the `archive` API real (delete/bulk delete).
- **Performance** ⬜: split the ~1 MB `ui-kit` chunk and audit route-level lazy loading.
- **Known limitation** ⬜: only one `useBlocker` can be active at a time (a dirty settings page plus a dirty drawer).
- **Click-through QA** ⬜:
  - DSL case queue (reem@);
  - EPTS fetch;
  - send announcement;
  - register commit;
  - transfer flow;
  - bulk actions;
  - commerce forms;
  - 375px on every page.
- **Analytics** ⬜: PostHog web + `<Trackable>` + consent.
- **i18n** ⬜: Arabic/RTL for the console.
- **Desktop** ⬜: Tauri v2 shell, auto-update, code signing 🔒.
- **Deploy** 🔒⬜:
  - Workers static assets with the SPA fallback;
  - `*.academorix.app` wildcard;
  - PWA verified in production.

## 5. Remaining work: landing and Studio

- **Landing:**
  - Arabic routes (`/ar`), wired to the EN/AR documents;
  - form endpoints (waitlist, demo, DPA) → backend + Resend;
  - GA4 + Search Console + consent banner;
  - revalidate webhook 🔒 (`SANITY_REVALIDATE_SECRET`);
  - draft mode 🔒 (`SANITY_API_READ_TOKEN`);
  - move `/features` and `/demo` onto the page builder;
  - delete the unused `audiences.tsx` / `testimonials.tsx`;
  - rename `apps/web` → `apps/landing`;
  - legal texts (lawyer) 🔒;
  - confirm pricing (36 TODO markers) 🔒;
  - real testimonials and logos 🔒.
- **Studio:**
  - `npx sanity deploy` 🔒;
  - decide the **v4 → v6 upgrade** (studio, next-sanity, doc-i18n move together);
  - roles for the marketing team;
  - the academy public-site content model (Refine `sanityDataProvider` via the backend; write token stays server-side).

## 6. CI/CD and hosting

| Target                   | How                                                                              | Notes                                                                                                                                                                                                        |
| ------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Landing** (Next 16)    | **Cloudflare Workers via OpenNext** (`@opennextjs/cloudflare`) + Wrangler        | Not Pages: Cloudflare now steers Next to Workers. Preview per PR, production on `main`.                                                                                                                      |
| **Console** (static SPA) | **Workers static assets** (`wrangler.jsonc` exists) with SPA fallback            | `*.academorix.app` wildcard; custom hostnames later via Cloudflare for SaaS.                                                                                                                                 |
| **Studio**               | `sanity deploy` (Sanity-hosted) _or_ Workers static assets                       | Sanity-hosted is simplest.                                                                                                                                                                                   |
| **Mobile**               | **EAS Build → EAS Submit** (TestFlight / Play internal) + **EAS Update** for OTA | **Not Cloudflare.** A native app can't be hosted on Pages. We don't ship an Expo web build (the decision was a responsive console, not mobile web). EAS Hosting exists only if we ever need Expo API routes. |
| **Backend**              | Encore Cloud (or self-host Docker)                                               | Per-environment secrets set by a human.                                                                                                                                                                      |
| **Emails**               | Resend                                                                           | `ResendApiKey`, set by a human.                                                                                                                                                                              |

**Pipeline** (GitHub Actions or GitLab CI; pick one 🔒):

1. **verify** on every PR: install (frozen lockfile) → oxfmt check → oxlint → typecheck → vitest → build (affected only, via Turbo + remote cache).
2. **preview**: landing + console preview Workers per PR, with a comment carrying the URLs; EAS Update to a `preview` channel for mobile.
3. **release** on `main`: changesets version → deploy landing + console to production → EAS Build production (manual approval) → EAS Submit.
4. **Secrets:** CI reads the Cloudflare API token, `EXPO_TOKEN` and the Sanity deploy token from the vault via OIDC. They are never stored as plain CI variables, and a human sets each value.
5. **Guards:**
   - `pnpm audit`;
   - a licence check;
   - a bundle-size budget for the console;
   - Lighthouse / Core Web Vitals on the landing;
   - an `expo-doctor` check on mobile.

---

## 7. Master checklist (merged with everything pending)

### 🔒 Needs you

- [ ] **First git commit** (the repo has none) + choose a remote (GitHub/GitLab)
- [ ] Revoke the two Sanity tokens printed at project creation; create a read token + revalidate secret and set them on the landing deployment
- [ ] `npx sanity deploy` (Studio), and decide Sanity v4 → v6
- [ ] Cloudflare account + go-ahead for the first deploys; the `academorix.app` domain
- [ ] Apple Developer + Google Play accounts; the Expo (EAS) account
- [ ] Footbar developer app (scope `read_from_trackers`); store the client secret in the vault; register the academy fleet; choose the tier (Starter)
- [ ] Stripe account (Connect), with country support for UAE/KSA confirmed; the Saudi entity's VAT number for ZATCA
- [ ] Resend domain; PostHog + GA4 projects
- [ ] Confirm: pricing numbers, the landing default theme (dark), present-tense safety copy, Western vs Arabic digits, gymnastics/athletics roadmap pages
- [ ] Confirm: owner/admin may enter assessments (currently allowed)
- [ ] Legal texts, DPA, sub-processor list; child-data DPIA

### Platform

- [ ] Repo tooling: oxlint + oxfmt + lefthook + changesets; `verify` = fmt + lint + typecheck + test + build
- [ ] CI pipeline (§6) + Turbo remote cache
- [ ] `packages/identity`, `packages/iam`, `packages/audit` (§2)
- [ ] `packages/forms`, `packages/analytics`, `packages/i18n`, `packages/api-react` split, `packages/config`
- [ ] Backend (Stage 4): identity, iam, audit, tenancy, academy (all modules), payments ledger, notifications (Resend/push), footbar integration (OAuth callback, encrypted token store, webhook), calendar sync, files/object storage. Two-layer tenant isolation (app + RLS FORCE) with isolation tests.
- [ ] HTTP API client + swap the fixture adapter on mobile and console
- [ ] Feature flags + plan entitlements per tenant
- [ ] Observability (tracing, error reporting)

### Mobile

- [ ] One native rebuild with all native modules (§3)
- [ ] Real auth + Face ID; push; Stripe; QR pickup; photo upload; calendar; card image share; Skia boards
- [ ] Arabic/RTL; offline attendance queue; PostHog; forms package
- [ ] Device QA (every persona, light mode, accessibility); E2E smoke
- [ ] EAS profiles, store listings, privacy labels, account deletion, OTA channels

### Console

- [ ] Integration fixes (§4), `ScopePicker` everywhere, archive API
- [ ] Real auth / IAM / audit providers; History tabs
- [ ] Chunk split, performance budget
- [ ] Full click-through QA (owner, front desk, coach, DSL) at desktop + 375px
- [ ] Arabic/RTL; PostHog; Tauri desktop; deploy + wildcard subdomains

### Landing + Studio

- [ ] `/ar` routes; form endpoints; GA4/consent; revalidate webhook; draft mode
- [ ] `/features` + `/demo` onto the page builder; delete unused components; rename to `apps/landing`
- [ ] Studio deploy; marketing roles; academy public-site model + console "Website" section

### Modules still open (detail in TASKLIST.md)

- [ ] M3–M11 remainders (attendance analytics, rosters, trials, training, matches, private sessions, reports, messaging, documents, medical)
- [ ] AI: `ai` service, evaluation set, safety review; mobile "coming soon" cards
- [ ] Reports: revenue, arrears ageing, retention, utilisation
