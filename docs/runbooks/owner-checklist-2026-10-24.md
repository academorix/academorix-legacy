# Owner checklist (2026-10-24)

Every owner step still open in Linear (states **Owner Backlog** and **Owner In Progress**) after
the launch-day sweep on 2026-10-24. Each line gives the issue, the one action, where to do it and
a time estimate. Secrets appear by **name** only. Set values with
`encore secret set --type <development|production> <Name>` or in the provider's dashboard, and
never paste a value into a file, a chat or Linear.

Issues the board-clear workflow owns are not listed here. Neither are the issues closed in this
sweep: ACA-485, 492, 487, 277, 86, 240 and 287 are Done, ACA-491, 499 and 502 are Canceled, and
ACA-70 is a Duplicate of ACA-495.

**Checked on 2026-10-24 (read-only):**

- Production runs `64301afa`, Encore rollout `roll_229a60cb0mg11fm0khog`. Staging runs
  `f165367d`, rollout `roll_2299vecb0mg11fm0hie0`. Both `/health` return 200.
- The host smoke in `docs/releases/v1.0.0.md` passes.
- The prod deploy log says `VITE_POSTHOG_KEY` and `NEXT_PUBLIC_POSTHOG_KEY` are missing in
  Infisical `prod:/ci`.
- EAS production has `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (live) but no
  `EXPO_PUBLIC_POSTHOG_KEY` and no `SENTRY_AUTH_TOKEN`.
- EAS preview has no `MAESTRO_*` variables.
- Encore still holds the 2026-10-23 placeholders for `WebPushVapidPrivateKey`,
  `DiditKybWorkflowId`, `Ga4MeasurementProtocolSecret` and `MetaConversionsApiToken`.
- `IntercomToken` and `GA4MeasurementApiSecret` are no longer declared in code.
- `academorix.dev` is not registered.
- `_dmarc` is still `p=none`.

## Today (blocks store review / payments)

| Issue | Action | Where | Time |
| --- | --- | --- | --- |
| ACA-501 | Capture and upload the store screenshots: en + ar, phone, 7" and 10" tablets, iPhone and iPad sizes. Staging now runs the seed fixes (#741); if the demo world is not complete, run `bash tools/scripts/seed-env.sh staging --reset` first (it must end `coverage: N/N`). | `apps/mobile/scripts/store-screenshots-all.sh`, then App Store Connect → 1.0.0 → Screenshots and Play Console → Main store listing | 2 h |
| ACA-467 | Create the prod review academy: `POST https://api.academorix.com/ops/seed-demo` with body `{"mode":"review"}` and header `X-Seed-Key` (secret `SeedKey`, prod), once. Then type the `DemoAccountPassword` value into the App Store Connect sign-in and the Play app-access sign-in. | Your shell; App Store Connect → App Review; Play Console → App content → App access | 20 min |
| ACA-278 | On a device, delete a throwaway account through Me → Settings → Delete account. The review note is already in `store.config.json`. | iPhone with build 26 | 15 min |
| ACA-284 | App information: category Sports / Education, content rights No, age-rating answers, and App Privacy from `apps/mobile/store/APP-PRIVACY.md` → **Publish**. | App Store Connect → App Information, App Privacy | 30 min |
| ACA-285 | Price Free, availability UAE first (then KSA, QA, KW, BH, OM), pre-orders off. | App Store Connect → Pricing and Availability | 10 min |
| ACA-282 / ACA-279 | Either fill `apple.review.phone` in `apps/mobile/store.config.json` and run `npx eas-cli@latest metadata:lint && npx eas-cli@latest metadata:push` from `apps/mobile`, or enter the listing text by hand. | `apps/mobile`, App Store Connect | 20 min |
| ACA-496 | Play store listing: upload the screenshots (ACA-501), then save the listing. | Play Console → Grow → Main store listing | 15 min |
| ACA-288 | Submit for review: iOS build 26 → Add for Review → Submit. Android: promote the Internal-testing build to Production after a test install. | App Store Connect; Play Console → Testing → Internal | 30 min |
| ACA-321 | Confirm the prod Stripe secrets are **live-mode** values (`StripeSecretKey`, `StripeWebhookSecret`, `StripeConnectWebhookSecret`, `StripeBillingWebhookSecret`) and that the live webhook endpoints exist for `https://api.academorix.com/webhooks/stripe` and `/webhooks/stripe/connect`. The event lists are in ACA-266. Re-set any value that came from test mode. | dashboard.stripe.com (live) → Developers → Webhooks; `encore secret set --type production` | 30 min |
| ACA-466 | Activate Stripe Tax: origin address, registrations for the launch countries, default product tax code. | dashboard.stripe.com → Tax | 30 min |
| ACA-338 | Clear Stripe live "past due" account tasks; revoke the exposed "test" API key; reset the PostHog sign-in. (The Resend webhook secret names exist for staging and prod; check their values in ACA-267.) | Stripe Dashboard → Settings → Account; Developers → API keys; PostHog | 30 min |
| ACA-356 | Sign the go / no-go list, run the prod smoke, then `git tag -a v1.0.0 64301afa -F docs/releases/v1.0.0.md && git push origin v1.0.0`. Fill "Backup / PITR confirmed" in the release record. | `docs/standards/release-smoke-checklist.md`, `docs/releases/v1.0.0.md` | 45 min |

## This week

| Issue | Action | Where | Time |
| --- | --- | --- | --- |
| ACA-13 / ACA-268 | Virus scanning (P0: prod uploads stay "checking" until this works). Confirm the `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey` names (prod and staging) hold the real scanner-user keys, and that buckets `academorix-scan-prod` / `-staging` have GuardDuty Malware Protection with object tagging. Then tell Claude "scan buckets ready" for the EICAR check on staging. | AWS eu-west-1 (S3, GuardDuty, IAM); steps in ACA-268 | 1 h |
| ACA-269 | Rotate the exposed key 5N7FA2XD53 together with `AppleClientSecret` (steps 1–6 in the issue; revoke last). | developer.apple.com → Keys; App Store Connect → Integrations; `npx eas-cli credentials -p ios` | 1 h |
| ACA-495 | Get the Admin role on team X9L33G82W3, or have the Account Holder create the App Store Connect API key (App Manager), so `eas submit -p ios` stops returning 403. | appstoreconnect.apple.com → Users and Access | 15 min + Apple |
| ACA-71 | Create the Play service account with Release manager and add its JSON key to EAS (Android → Google Service Account). | Play Console → Setup → API access; `npx eas-cli credentials -p android` | 30 min |
| ACA-5 | Add testers to the TestFlight group "Academorix Internal" for build 26. | App Store Connect → TestFlight | 10 min |
| ACA-270 | Firebase access + FCM V1 key for Android push (steps 1–4). | console.firebase.google.com (project academorix); `npx eas-cli credentials -p android` | 30 min |
| ACA-202 | Families-policy SDK check (PostHog, Sentry) before you answer the Play target-audience question; keep 13+ if any SDK is not Families-certified. | Play Console → App content → Target audience | 30 min |
| ACA-48 / ACA-90 / ACA-79 | PostHog project key: set `VITE_POSTHOG_KEY` and `NEXT_PUBLIC_POSTHOG_KEY` in Infisical `prod:/ci` (and staging), and `EXPO_PUBLIC_POSTHOG_KEY` in EAS production. Then redeploy the frontends (`frontends` workflow, env prod). | app.posthog.com (EU); Infisical; `eas env:create` | 30 min |
| ACA-493 | Set `SENTRY_AUTH_TOKEN` (sensitive) in EAS production so mobile source maps upload. | expo.dev → project → Environment variables | 10 min |
| ACA-504 | Replace the 4 placeholders (`WebPushVapidPrivateKey`, `DiditKybWorkflowId`, `Ga4MeasurementProtocolSecret`, `MetaConversionsApiToken`) for `--type development` and `--type production`, then redeploy. | `encore secret set` | 30 min |
| ACA-395 | Secrets hygiene: delete the undeclared `IntercomToken`, and `GA4MeasurementApiSecret` once its value is in `Ga4MeasurementProtocolSecret`. Confirm the 2026-10-13 bulk values are real, add calendar reminders (`AppleClientSecret` 2027-03-15, Microsoft secrets 24 months), and run `node tools/scripts/secrets-doctor.mjs` for prod (names only). | Encore Cloud → Secrets | 45 min |
| ACA-14 / ACA-266 | Production provider ids: Google Calendar prod OAuth client and verification, Microsoft sign-in and calendar apps, Footbar prod app. Paste the public ids to Claude for the `services/lib/env-config.ts` PR; set the paired secrets. | Steps in ACA-266 | 2 h + Google review |
| ACA-15 / ACA-267 | Resend: confirm academorix.com shows Verified, that the prod key is sending-only, and the webhook endpoint (`ResendWebhookSecret`); after 2 clean weeks set `_dmarc` to `p=quarantine`. | resend.com → Domains, API Keys, Webhooks; Cloudflare DNS | 30 min |
| ACA-142 | One-click List-Unsubscribe is in code. Add a DMARC report mailbox you read, and register academorix.com in Google Postmaster Tools. BIMI is under Nice to have. | Cloudflare DNS; postmaster.google.com | 30 min |
| ACA-8 | Better Stack status page and API / Console / Website monitors are live. Left: alert policy (2 failures from 2 regions; prod by phone), on-call rota, and a rollback rehearsal on staging (`rollback-frontends.sh staging all`). | betterstack.com | 1 h |
| ACA-87 / ACA-275 | Read token and revalidate secret are set on both web Workers. Left: revoke the two old Sanity tokens, add the library types to the revalidate webhook filter, and upload the template files. | sanity.io/manage → API → Tokens, Webhooks; `npx sanity exec scripts/upload-templates.ts` | 30 min |
| ACA-174 | Upgrade Twilio out of trial; register the UAE alphanumeric sender. KSA goes through Unifonic. | console.twilio.com | 30 min + carrier |
| ACA-308 | Pay go-live checks: Stripe UAE rates for the academy copy; KSA / Bahrain connected-account support; mada / Benefit. | Stripe docs / support | 1 h |
| ACA-12 | Get the pilot agreement (`docs/legal/pilot-agreement.md`) reviewed and use it for the first academies. | Counsel | 1 h + counsel |
| ACA-122 | Design partners, field reps, tournaments, the posting rhythm and the KPI tracker. | Sales | ongoing |
| ACA-119 | Business facts for the brand kit (legal name, CR, VAT, address, phone, socials). | `docs/legal/company-facts.md` | 30 min |

## Before scaling (legal, DPIA, pen test)

| Issue | Action | Where | Time |
| --- | --- | --- | --- |
| ACA-11 / ACA-271 | Counsel answers the open placeholders in `apps/web/lib/marketing/content/docs/legal.ts`: effective date, fee on refunds, liability cap and DPA cap, forum, analytics retention, breach-notice hours. Also needed: the sub-processor regions marked "To be confirmed" in `content/docs/safety.ts`. The region text (Encore Cloud, Ireland) and the cookie names are already filled. Claude edits EN, AR and RU from the answers. | UAE counsel | counsel |
| ACA-105 | Child-data DPIA, UAE/KSA PDPL review, sub-processor list, DPA. | DPO / counsel | days |
| ACA-107 | Data-residency decision and key-management confirmation (the person registry stays off until then). | Owner + DPO | 1 h |
| ACA-110 | DPO decisions: breach check fail-open or fail-closed, front_desk protected role, support-grant durations, Special Allowance, retention floors. | Owner + DPO | 1 h |
| ACA-112 | Photography of minors: the guardian-consent policy before capture or use. | Owner + DPO | 1 h |
| ACA-108 | Privacy notice: Intercom region, AI providers if shipped, store children's labels. | Counsel | 1 h |
| ACA-109 | Marketing consent texts, Arabic STOP keywords, promo opt-in, TDRA sender ID, Meta templates. | Counsel / TDRA / Meta | days |
| ACA-106 | Threat model and external pen test. | Third party | weeks |
| ACA-120 / ACA-480 | Native Arabic and Russian reviews (catalogs, emails, decks, films). | Translators | days |
| ACA-72 | Transfer the app from team X9L33G82W3 to the Figentra Apple team. | App Store Connect → App Transfer | 1 h + Apple |
| ACA-274 | ZATCA onboarding per KSA VAT-registered issuer. Send Claude the VAT and CR numbers and a time for the OTP. | fatoora.zatca.gov.sa | 1 h per issuer |

## Nice to have

| Issue | Action | Where | Time |
| --- | --- | --- | --- |
| ACA-484 | Namespaces 2001 and 2002 are used only by `academorix-web` and `academorix-web-staging` in the Academorix account. Left: check in one real trace that Workers subrequests arrive with the expected address. | Cloudflare → Workers logs | 15 min |
| ACA-497 | Fill the 19 empty secrets when each feature is wanted (Apple / Google Wallet, Didit, UAE PASS, Slack ops, Twilio API key, Apple sign-in key). | `encore secret set` | per feature |
| ACA-489 | Create the EAS preview secrets `MAESTRO_DEMO_PASSWORD`, `MAESTRO_EMAIL_SARA`, `_LINA`, `_ZAIN`, `_HESSA`, then run one EAS e2e on iPad. | expo.dev → Environment variables (preview) | 20 min |
| ACA-355 | Decide whether a staging domain (`academorix.dev`, unregistered) is still wanted. Cloudflare for SaaS, `CloudflareApiToken` and the fallback origin `tenants.academorix.com` are done. | Cloudflare Registrar | 15 min |
| ACA-97 | Add required reviewers to the GitHub environments `production` and `mobile-production` (today they have a branch policy only). Set `TURBO_TEAM` / `TURBO_TOKEN` if you want the remote cache. | GitHub → Settings → Environments; Vercel | 20 min |
| ACA-276 | After both listings are live, send Claude the App Store and Play URLs for the landing badges. | — | 5 min |
| ACA-143 | Store listings: deep-link previews and the remaining ASO polish after launch (screenshots are in ACA-501). | — | 1 h |
| ACA-272 | Bedrock: confirm model access (EU inference profiles) in eu-west-1 and that `BedrockApiKey` holds the real value; set a USD 500 / month budget alert. | AWS console | 30 min |
| ACA-273 | WhatsApp Cloud API account, number, `academy_update` template, webhook (steps 1–8). | business.facebook.com | 2 h + Meta |
| ACA-479 | Request the Tap to Pay on iPhone entitlement. | developer.apple.com → entitlement request | 15 min |
| ACA-494 | Stripe Radar list `low_tier_countries`, only if Radar for Fraud Teams is enabled. | Stripe → Radar → Lists | 10 min |
| ACA-103 | Add `LHCI_GITHUB_APP_TOKEN` to Infisical `/ci` (Lighthouse works without it). | Infisical | 5 min |
| ACA-80 | Delete the unused Play drafts `com.academorix.app` and `com.academorix.coach`. | Play Console | 5 min |
| ACA-83 | Demo portraits: free stock photos recorded in `services/lib/seed/assets/portraits/LICENSES.json` (children only as action shots without a face). | pexels.com | 2 h |
| ACA-142 (BIMI) | BIMI logo and VMC certificate. | DigiCert / Entrust | days |
| ACA-218 | Spec 057 V.1 decisions (icon colourways, account-mail branding, BIMI, digest day) for v1.1. | `docs/specs/057-*/brief.md` §8 | 30 min |
| ACA-361 / ACA-364 | Physical iPad check M1 (Split View, Slide Over, rotation during a sheet). The screenshot baselines and Accessibility Inspector audit are Claude's simulator work. | iPad | 30 min |
| ACA-451 | Create the bot identities from `docs/runbooks/bots.md` (GitHub App manifests in `tools/bots/`). | GitHub, Slack, Linear | 1 h |
| ACA-400 | No owner step: the backend and console for credentials and gate check-in are on main; mobile NFC reading in staff mode is still agent work. | — | — |
| ACA-124 | Real testimonials and logos once pilots agree (case studies stay illustrative). | Sales | — |
| ACA-121 | Printer proof of CMYK / Pantone (test PANTONE 802 C for Volt). | Printer | 1 h |
