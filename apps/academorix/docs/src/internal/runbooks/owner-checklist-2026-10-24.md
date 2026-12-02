# Owner checklist (updated 2026-10-25)

This is the one owner list. It replaces the 2026-10-24 version. Each step still lives as a checkbox
line in one of nine Linear umbrella issues (state **Owner In Progress**). Tick it there:

| Area | Umbrella |
| --- | --- |
| Apple & App Store | ACA-519 |
| Google Play | ACA-520 |
| Stripe & payments | ACA-521 |
| Legal, privacy & compliance | ACA-522 |
| Messaging providers (Twilio, WhatsApp, Resend, Firebase) | ACA-523 |
| Secrets & keys | ACA-524 |
| Marketing & sales assets | ACA-525 |
| AWS move | ACA-526 |
| Decisions | ACA-527 |

Each line gives the action, where to do it, the time and the umbrella / issue id. Full commands
are in the umbrella line. Secrets appear by **name** only. Never paste a value into a file, a
chat or Linear.

**State on 2026-10-25:** production runs main `4d7517a5` and is healthy. iOS build 28 and the
Play internal build predate the mobile render fix `8eac7fbc`, so the store builds must be rebuilt.
The prod review seed is still failing; its fix is in round 4 PR #756 (open).

## LAUNCH-BLOCKING (do these to launch)

In dependency order. A step only depends on steps above it.

### 1. Accounts and keys (no dependencies, start here)

| # | Action | Where | Time | Umbrella / issue |
| --- | --- | --- | --- | --- |
| 1 | Get the Admin role on Apple team X9L33G82W3, or have the Account Holder create a Team API key (App Manager), so `eas submit -p ios` stops returning 403 | App Store Connect → Users and Access | 10 min | ACA-519 / ACA-495 |
| 2 | Rotate the exposed key 5N7FA2XD53: new key + new ASC API key, set them in EAS, regenerate `AppleClientSecret` (development + production), then revoke the old key last | developer.apple.com → Keys; `npx eas-cli credentials -p ios`; `encore secret set` | 45 min | ACA-519 / ACA-269 |
| 3 | Stripe live: clear the "past due" account tasks and revoke the exposed "test" API key | dashboard.stripe.com → Settings; Developers → API keys | 10 min | ACA-521 / ACA-338 |
| 4 | PostHog: reset the sign-in (new password + 2FA), then create or confirm the EU project. Submit `https://academorix.com/sitemap.xml` in Search Console | app.posthog.com; search.google.com/search-console | 15 min | ACA-524 / ACA-338; ACA-525 / ACA-90 |
| 5 | PostHog keys (needs 4): EAS production `EXPO_PUBLIC_POSTHOG_KEY`; Infisical `prod:/ci` and `staging:/ci` `VITE_POSTHOG_KEY` + `NEXT_PUBLIC_POSTHOG_KEY`; re-run the `frontends` workflow | `npx eas-cli env:create`; Infisical; GitHub Actions | 10 min | ACA-524 / ACA-79 + ACA-48 |
| 6 | EAS production: add `SENTRY_AUTH_TOKEN` (secret) and `GOOGLE_IOS_URL_SCHEME` (public). Without the scheme the iOS app hides Google sign-in | expo.dev → @academorix/academorix → Environment variables | 10 min | ACA-524 / ACA-493 |
| 7 | Replace the 4 placeholders for development and production: `WebPushVapidPrivateKey`, `DiditKybWorkflowId`, `Ga4MeasurementProtocolSecret`, `MetaConversionsApiToken`; then redeploy | `encore secret set` | 20 min | ACA-524 / ACA-504 |
| 8 | Maestro secrets: EAS preview `MAESTRO_DEMO_PASSWORD`, `MAESTRO_EMAIL_SARA`, `MAESTRO_EMAIL_LINA`, `MAESTRO_EMAIL_ZAIN`, `MAESTRO_EMAIL_HESSA`; same names + `DEMO_PASSWORD` in Infisical `/ci` | `npx eas-cli env:create --environment preview`; Infisical | 10 min | ACA-524 / ACA-74 + ACA-489 |
| 9 | Sanity: revoke the two old exposed tokens (keep the per-Worker `SANITY_API_READ_TOKEN`) | sanity.io/manage → project 8h1qe8ww → API → Tokens | 5 min | ACA-524 / ACA-87 |
| 10 | Sanity revalidate webhook: `https://academorix.com/api/revalidate`, POST, dataset production, filter + projection from the ACA-88 comment of 2026-10-24 (include post, caseStudy, template, webinar, changelogEntry, helpArticle); secret = `SANITY_REVALIDATE_SECRET` | sanity.io/manage → API → Webhooks | 5 min | ACA-524 / ACA-88 |
| 11 | Sanity cleanup (needs 10): delete the stale ids, upload the template files, or reply "agent may run the Sanity cleanup" | `apps/studio`: `npx sanity exec scripts/upload-templates.ts` | 30 min | ACA-525 / ACA-275 |
| 12 | Virus-scan AWS side: buckets `academorix-scan-prod` / `-staging` (GuardDuty Malware Protection, tagging on), IAM users `academorix-files-scanner-prod` / `-staging`, real `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey`, DPIA note; then tell Claude "scan buckets ready" | AWS eu-west-1 (S3, GuardDuty, IAM); `encore secret set` | 45 min | ACA-524 / ACA-268 + ACA-13 |

### 2. Messaging providers

| # | Action | Where | Time | Umbrella / issue |
| --- | --- | --- | --- | --- |
| 13 | Resend: confirm academorix.com is Verified, the prod key is "Sending access" for academorix.com, and the webhook `https://api.academorix.com/notifications/webhooks/resend` (+ staging twin) signs with `ResendWebhookSecret` per env | resend.com | 20 min | ACA-523 / ACA-267 + ACA-15 + ACA-338 |
| 14 | Twilio: upgrade out of trial; register the UAE alphanumeric sender "Academorix" | console.twilio.com | 30 min + approval | ACA-523 / ACA-174 |
| 15 | Android push: give figentra@gmail.com access to Firebase project academorix, generate the FCM V1 service-account key, upload it in EAS, delete the local JSON, ask Claude for a staging test push | console.firebase.google.com; `npx eas-cli credentials -p android` | 15 min | ACA-523 / ACA-270 |

### 3. Store setup

| # | Action | Where | Time | Umbrella / issue |
| --- | --- | --- | --- | --- |
| 16 | Fill the review contact `apple.review.phone` in `apps/academorix/mobile/store.config.json`, or send the number to Claude | repo | 2 min | ACA-519 / ACA-279 |
| 17 | Listing push (needs 16): Primary Language English (U.S.) + add Arabic, then `npx eas-cli@latest metadata:lint && npx eas-cli@latest metadata:push` | App Store Connect → App Information; `apps/academorix/mobile` | 15 min | ACA-519 / ACA-281 + ACA-282 |
| 18 | Pricing and Availability: Free, no IAP; UAE, KSA, Qatar, Kuwait, Oman; pre-orders off | App Store Connect | 5 min | ACA-519 / ACA-285 |
| 19 | Families: Sentry "Prevent Storing of IP Addresses" ON; Play Target audience 13+ | sentry.io → project → Security & Privacy; Play → App content | 10 min | ACA-520 / ACA-202 |
| 20 | Copy the App signing and upload key SHA-256 (public) and send them to Claude, so `assetlinks.json` stops returning 404 | Play → Test and release → App integrity | 5 min | ACA-520 / ACA-370 |

### 4. Review account and screenshots

| # | Action | Where | Time | Umbrella / issue |
| --- | --- | --- | --- | --- |
| 21 | Review account (after round 4 PR #756 merges and you deploy production): run `packages/academorix/cli/src/core/scripts/deploy/seed-env.sh prod review` (uses `SeedKey`), watch the review-run card on ops Health, then put the `DemoAccountPassword` value in ASC App Review and Play App access | your shell; App Store Connect; Play → App content → App access | 20 min | ACA-519 / ACA-467 + ACA-516 |
| 22 | Store screenshots (after the staging seed is green): export `EMAIL_SARA`, `EMAIL_LINA`, `DEMO_PASSWORD` in your shell only, run `apps/academorix/mobile/scripts/store-screenshots-all.sh`, upload the App Store sizes (en-US, ar-SA) | your shell; App Store Connect | 45 min | ACA-519 / ACA-501 |

### 5. Rebuild, check on device, submit

| # | Action | Where | Time | Umbrella / issue |
| --- | --- | --- | --- | --- |
| 23 | Rebuild from main at or after `8eac7fbc` (needs 5, 6, 15): `npx eas-cli build --profile production --platform all`, or the local `scripts/release-mobile.sh` | `apps/academorix/mobile` | 1 h | ACA-519 / ACA-288 |
| 24 | Play (needs 22, 23): upload the Play screenshots `4ac8364c97:apps/mobile/store/screenshots/play/{en,ar}`, fill Data safety from `apps/academorix/mobile/src/content/store/play-console.md`, upload the rebuilt .aab to Internal testing | Play Console | 45 min | ACA-520 / ACA-496 |
| 25 | Account deletion check on a real iPhone with a throwaway account: Me → Settings → Delete account → type DELETE; sign-in must stop | iPhone, rebuilt build | 5 min | ACA-519 / ACA-278 |
| 26 | Device QA with the rebuilt build: each persona, VoiceOver per tab, largest Dynamic Type, Arabic + restart, Face ID re-auth; send defects to Claude | iPhone (+ Android) | 60 min | ACA-519 / ACA-75 |
| 27 | Submit (needs 1, 17, 18, 21, 24–26): `npx eas-cli submit -p ios --latest` → Add for Review → Submit; `npx eas-cli submit -p android --latest` → Internal → promote to Production | `apps/academorix/mobile`; App Store Connect; Play Console | 30 min + review | ACA-519 / ACA-288 |

### 6. Go-live acceptance and sign-off

| # | Action | Where | Time | Umbrella / issue |
| --- | --- | --- | --- | --- |
| 28 | Custom-domain live check: in production Settings → Domains add a domain you own, add the DNS records, confirm it reaches Live with a certificate | console (prod); your registrar | 15 min | ACA-527 / ACA-343 + ACA-222 |
| 29 | Console click-through QA at desktop + 375 px (+ 5 pages in Arabic), or reply "agents may run Playwright on staging" and export the smoke account in the ci-box shell | staging.console.academorix.com | 45 min | ACA-527 / ACA-46 |
| 30 | Monitoring (recommend YES): Better Stack alerts after 2 failed checks from 2 regions, prod by email + phone, you on call for launch week, add the 3 staging monitors | betterstack.com | 20 min | ACA-527 / ACA-8 |
| 31 | Pilot agreement: confirm clauses 4.1 / 4.3 / 4.6 in `apps/academorix/docs/src/internal/policies/legal/pilot-agreement.md`, then countersign with each pilot academy | repo; each academy | 30 min per academy | ACA-522 / ACA-12 |
| 32 | Release sign-off, last: confirm backups / PITR in `apps/academorix/docs/src/internal/release/v1.0.0.md`, sign go / no-go in `apps/academorix/docs/src/internal/standards/release-smoke-checklist.md`, tag `v1.0.0` at the prod sha (or reply "agent may tag v1.0.0 at <sha>") | repo | 30 min | ACA-527 / ACA-356 |

### 7. Marketing launch (2 Nov)

| # | Action | Where | Time | Umbrella / issue |
| --- | --- | --- | --- | --- |
| 33 | Go-ahead to land `mkt/launch-campaign` (films project `apps/reels`, b845c81f) | reply to Claude | 2 min | ACA-525 / ACA-4 |
| 34 | Decision (recommend YES = cancel): drop the separate persona films; the launch reels cover the row | reply yes/no | 1 min | ACA-525 / ACA-117 |
| 35 | Restore the brand-kits deck repo (figentra/brand-kits or `~/Projects/brand-kits`) so an agent can build deck v3 and the sales deck | GitHub / your Mac | 10 min | ACA-525 / ACA-114 + ACA-116 |
| 36 | Send the sales rep's name, phone and WhatsApp number for the collateral | reply to Claude | 5 min | ACA-525 / ACA-118 |
| 37 | Business facts (legal name, CR, VAT, IBAN, address, phone, socials) into `apps/academorix/docs/src/internal/policies/legal/company-facts.md` | repo | 20 min | ACA-525 / ACA-119 |
| 38 | Sales: 3 design-partner academies, 2 field reps, 2 tournaments, 3 Instagram posts a week, KPI tracking | field | ongoing | ACA-525 / ACA-122 |

## POST-LAUNCH

| Action | Where | Time | Umbrella / issue |
| --- | --- | --- | --- |
| Transfer the app to the Figentra Apple team (with or after step 2) | App Store Connect → App Information → Transfer App | 30 min + Apple | ACA-519 / ACA-72 |
| Request the Tap to Pay on iPhone entitlement | developer.apple.com | 10 min + Apple | ACA-519 / ACA-479 |
| Add internal testers to TestFlight group "Academorix Internal" | App Store Connect → TestFlight | 5 min | ACA-519 / ACA-5 |
| Confirm the APNs key id and a test push to a TestFlight build | developer.apple.com → Keys | 10 min | ACA-519 / ACA-370 |
| Physical iPad check (Split View, Slide Over, rotation) once the tablet layout lands | iPad | 30 min | ACA-519 / ACA-361 |
| After both listings are public, say "go" so Claude sets the store badge URLs | reply to Claude | 1 min | ACA-519 / ACA-276 |
| Play service account for `eas submit` (Release manager), JSON key into EAS | Play → Setup → API access; `npx eas-cli credentials -p android` | 15 min | ACA-520 / ACA-71 |
| Delete the unused Play drafts `com.academorix.app` and `com.academorix.coach` | Play Console | 5 min | ACA-520 / ACA-80 |
| Ask Stripe: UAE rates, KSA + Bahrain connected accounts, mada + Benefit | Stripe support | 30 min | ACA-521 / ACA-308 |
| Stripe Tax (off at launch): origin, registrations, tax code when VAT exists | Stripe → Tax | 20 min | ACA-521 / ACA-466 |
| ZATCA Phase 2: VAT + CR numbers + address, OTP session | fatoora.zatca.gov.sa | 30 min | ACA-522 / ACA-28 + ACA-274 |
| UAE e-invoicing: pick the accredited service provider (Peppol) | business decision | — | ACA-522 / ACA-28 |
| Messaging compliance: consent texts, Arabic STOP list, TDRA sender ID, Meta templates | counsel / TDRA / Meta | 1–2 weeks | ACA-522 / ACA-109 |
| UAE lawyer review of terms / privacy / cookies / DPA | counsel | 2–3 weeks | ACA-522 / ACA-11 |
| Counsel answers for the legal placeholders (`legal.ts`, `safety.ts`) | counsel | 1 h | ACA-522 / ACA-271 |
| Child-data DPIA, UAE + KSA PDPL review, sub-processors, DPA | DPO / counsel | ~2 weeks | ACA-522 / ACA-105 |
| External threat model + pen test | vendor | 1–2 weeks | ACA-522 / ACA-106 |
| UAE PASS registration, SPA, staging `UaePassClientId` / `UaePassClientSecret` | docs.uaepass.ae | 1 h + review | ACA-522 / ACA-249 |
| UAE PASS assessment videos, Go-Live form, prod secrets | UAE PASS | ~1 day | ACA-522 / ACA-256 |
| KYC launch gate: `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId`, `DiditKybWorkflowId`, webhook, drills | Didit; `encore secret set` | ~1 day | ACA-522 / ACA-263 |
| Google Postmaster, DMARC `rua`, BIMI VMC; `_dmarc` p=quarantine after 2 clean weeks | postmaster.google.com; Cloudflare DNS | 15 min | ACA-523 / ACA-142 |
| WhatsApp Cloud API: Meta verification, number, `WhatsAppAccessToken`, `WhatsAppAppSecret`, `WhatsAppWebhookVerifyToken`, template | business.facebook.com | 2 h + Meta | ACA-523 / ACA-273 |
| Branded email test in Gmail / Apple Mail / Outlook (light + dark) + Arabic copy review | staging console | 30 min | ACA-523 / ACA-219 |
| Calendar OAuth apps (Google + Microsoft), `GoogleCalendarClientSecret`, `MicrosoftCalendarClientSecret` | Google Cloud; Entra | 45 min + Google | ACA-524 / ACA-26 |
| Footbar prod app: `FootbarClientSecret`, `FootbarTokenEncryptionKey`, `FootbarWebhookPathToken` | Footbar | 30 min | ACA-524 / ACA-27 |
| OCR IAM user (Textract only): `OcrAwsAccessKeyId`, `OcrAwsSecretAccessKey` | AWS eu-west-1 | 15 min | ACA-524 / ACA-158 |
| Module smoke on staging with the `SMOKE_*` names exported in your shell | ci-box shell | 15 min | ACA-524 / ACA-488 |
| Microsoft sign-in Entra app: `MicrosoftClientSecret` (staging + prod), public client id to Claude | Entra | 20 min | ACA-524 / ACA-14 + ACA-266 |
| Fill the 19 empty secrets per feature | `encore secret set` | per feature | ACA-524 / ACA-497 |
| Secrets hygiene: delete the declined support chat's two secret values (`integrations-and-secrets.md`, "Owner step", ACA-2884), later `GA4MeasurementApiSecret`; reminders; `secrets-doctor.mjs` | Encore Cloud | 30 min | ACA-524 / ACA-395 |
| Bot identities per `apps/academorix/docs/src/internal/runbooks/bots.md` | GitHub, Linear, Slack | 45 min | ACA-524 / ACA-451 |
| Optional `LHCI_GITHUB_APP_TOKEN` | Infisical `/ci` | 5 min | ACA-524 / ACA-103 |
| Desktop signing: Tauri keys, Apple Developer ID, Azure Trusted Signing | Infisical; Apple; Azure | 2 h + certificate | ACA-524 / ACA-63 |
| Bedrock model access (EU), real `BedrockApiKey`, USD 500 budget alert (still its own issue, Owner Backlog, project v1.2) | AWS console | 30 min | ACA-272 |
| Real testimonials and logos from consenting pilots | sales | after pilots | ACA-525 / ACA-124 |
| Printer proof of CMYK / Pantone | printer | visit | ACA-525 / ACA-121 |
| Stock demo portraits + `LICENSES.json` | pexels.com | 1 h | ACA-525 / ACA-83 |
| Help topics import into Sanity + editor review, or "agent may import help topics" | `apps/studio` | 15 min | ACA-525 / ACA-442 |
| Native Arabic and Russian reviewers | external | ~1 week each | ACA-525 / ACA-120 + ACA-480 |
| AWS move Phase A: enable me-central-1, `staging-aws`, budget, list-A secrets | AWS + Encore | half a day + 48 h | ACA-526 / ACA-508 |
| AWS move Phase B: `production-aws` cutover | AWS + Encore | ~1 day | ACA-526 / ACA-508 |
| ~~Decision 8.7 support chat identity verification on mobile~~ withdrawn: the outside support chat was declined on 23 Nov 2026 (ACA-2884) | — | — | ACA-527 / ACA-78 |
| Branding acceptance on staging (console, app, email) | staging | 15 min | ACA-527 / ACA-51 |
| Phase 1 gate sign-off, spec 051 (recommend YES) | reply yes/no | 20 min | ACA-527 / ACA-239 |
| JSON-LD: drop SearchAction, defer SportsEvent (recommend YES) | reply yes/no | 1 min | ACA-527 / ACA-132 |
| Referral reward: keep manual for launch (recommend c) | reply c / a / b | 2 min | ACA-527 / ACA-224 |
| Academy websites apex `<slug>.academorix.site` (recommend) | reply; Cloudflare Registrar | 15 min | ACA-527 / ACA-221 |
| Stylised avatars stay on the fake provider for v1.0 (recommend YES) | reply yes/no | 1 min | ACA-527 / ACA-316 |
| Let an agent push specs to figentra/os (recommend YES) | reply yes/no | 5 min | ACA-527 / ACA-477 |
| GitHub required reviewers / Turbo cache (recommend NO for now) | reply yes/no | 1 min | ACA-527 / ACA-97 |
| Data residency UAE via the AWS move (recommend YES) | reply yes/no | 1 min | ACA-527 / ACA-107 |
| DPO defaults as shipped (recommend YES) | reply per item | 5 min | ACA-527 / ACA-110 |
| Photos of minors need guardian consent (recommend YES) | reply yes/no | 1 min | ACA-527 / ACA-112 |
| KYC phase 0 proposals (recommend YES) | `apps/academorix/docs/src/internal/integrations/kyc-phase-0-decisions.md` | 15 min | ACA-527 / ACA-257 |
| Staging domain `academorix.dev` (recommend NO) | reply yes/no | 1 min | ACA-527 / ACA-355 |
| Mobile build route `scripts/release-mobile.sh` (recommend YES) | reply yes/no | 1 min | ACA-527 / ACA-370 |
| App icons V.1 MVP cut (recommend YES; check the Sunday 18:00 digest default) | reply yes/no | 10 min | ACA-527 / ACA-218 |
