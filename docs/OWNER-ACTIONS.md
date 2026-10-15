# Owner actions — runbook (2026-10-11)

Everything on the launch line that needs **you** (an account login, a payment, a key, a legal
call). Claude did every read-only check it could from the CLI / MCP first; what is left is below,
in launch-priority order. Each section: status · why it matters · numbered steps · values to use ·
how to verify · what to tell Claude.

Ground rules (unchanged): secret **values** never go into a file, a chat message or a commit.
Application secrets: `encore secret set --type <development|production> NAME` (staging is its own
environment: `encore secret set --env staging NAME`). Public ids (client ids, publishable keys)
go into `services/lib/env-config.ts` by a PR — send Claude the id, it is not a secret.

Live facts Claude checked on 2026-10-11:

| Fact | Value |
|---|---|
| Encore app | `academorix-xt52` (name `academorix`), envs `staging` + `prod`, both on commit `6a7a5bc` (2026-10-10) |
| Hosting | **Encore Cloud, region `euw1` (Ireland)**; databases on a Neon branch; one private bucket `care-files` (Encore-managed, not in an AWS account of ours) |
| GitHub Actions on `figentra` | **every job refused**: "recent account payments have failed or your spending limit needs to be increased" (Verify, backend, release, api-e2e, size check — 2026-10-10 23:51). Org plan `free`; 1,879 Actions minutes used in October |
| Cloudflare | Workers `academorix-web`, `academorix-web-staging`, `academorix-console`, `academorix-console-staging` all exist in account "Academorix" (`8c6048c0…`) |
| EAS | logged in as `figentra` (member of `academorix`, Owner); project `87186970-…`; production env has `GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST`, `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SENTRY_DSN` — **no `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`** (preview has one) |
| Firebase CLI | logged in, but **"No projects found"** — the logged-in Google account cannot see project `academorix` (526761810384) |
| Infisical `/ci` | `ENCORE_CLIENT_ID`, `ENCORE_CLIENT_SECRET`, `SANITY_AUTH_TOKEN`, `SANITY_DEPLOY_TOKEN`, `EXPO_TOKEN`, `CLOUDFLARE_API_TOKEN` … present (names only) |
| Resend DNS | `resend._domainkey.academorix.com` DKIM present, `send.academorix.com` MX present, DMARC `p=none` |

---

## 1. GitHub Actions billing on `figentra` — needs you (L.21)

**Why:** no CI job starts, so nothing merges green and `backend.yml` cannot roll out to Encore.

1. Open <https://github.com/organizations/figentra/settings/billing> (signed in as an org owner).
2. **Payment information** → add or update the card (the error says a payment failed).
3. **Budgets and alerts** (Billing → *Budgets*) → the Actions budget: raise it from $0 or untick
   "Stop usage when budget limit is reached". A $50/month Actions budget is plenty for now
   (October: 1,879 min; the free org allowance is 2,000 min/month for private repos, Linux at
   $0.006/min above that — Actions overflow ≈ $10–30/month at today's rate).
4. Optional: upgrade the org to **Team** ($4/user/month) — it also unlocks branch protection on
   private repos (today `main` cannot be protected: "Upgrade to GitHub Pro …").
5. The legacy `academorix/academorix` repo is removed (2026-10-14) — nothing to pay or keep.

**Verify:** <https://github.com/figentra/academorix/actions> → *Re-run all jobs* on the latest
`Verify` run; jobs start (steps > 0).
**Tell Claude:** "billing fixed" — Claude re-runs CI and takes L.2.

## 2. Relink the Encore app to `figentra/academorix` — needs you (L.14)

**Why:** Encore builds a rollout from the commit SHA in the linked repo. It is still linked to
the removed legacy `academorix/academorix`: Encore's source stops at `8b340e58` (2026-10-11), so
nothing newer can be deployed — this blocks the launch.

1. <https://app.encore.cloud/academorix-xt52> → **App Settings** → **Git Connect / GitHub**.
2. **Disconnect** `academorix/academorix`.
3. **Connect** → *Install the Encore GitHub App* → choose the **figentra** organization → *Only
   select repositories* → `figentra/academorix` → Install (GitHub asks you to approve this — it is
   yours to accept).
4. Back in Encore pick `figentra/academorix`, root directory as before (the folder with
   `encore.app`).
5. Keep push-to-deploy **off**: Environments → `staging` → Settings → Deploy trigger = none /
   manual; same for `prod`. `.github/workflows/backend.yml` triggers rollouts through the API
   (`ENCORE_CLIENT_ID/SECRET` from Infisical `/ci` — already there).

**No interim:** the legacy repo is gone, so mirroring is no longer possible — §2 is required.
**Verify:** Encore → app → Settings shows `figentra/academorix`; `gh workflow run backend.yml -R
figentra/academorix` → the rollout link in the log goes green.
**Tell Claude:** "Encore relinked" — Claude redeploys staging, then prod, from figentra main.

## 3. Production provider ids + secrets — needs you (L.20)

**Why:** an empty client id means the provider is **off** in production (sign-in buttons,
calendar sync, card payments, Footbar all report "not configured").

### 3.1 What Encore already has (names only — Encore Cloud `secret_list`)

All 25 `secret("…")` names declared in `services/` have a **production** value group:
`AppleClientSecret BetterAuthApiKey BetterAuthSecret CalendarTokenEncryptionKey
DemoAccountPassword ExpoAccessToken FootbarClientSecret FootbarTokenEncryptionKey
FootbarWebhookPathToken GoogleCalendarClientSecret GoogleClientSecret IntercomIdentitySecret
MicrosoftCalendarClientSecret MicrosoftClientSecret PickupCodePepper ProviderCredentialKey
ResendApiKey SeedKey SettingsEnvelopeKey StripeConnectWebhookSecret StripeSecretKey
StripeWebhookSecret TwilioAccountSid TwilioAuthToken UnifonicAppSid UnifonicWebhookSecret`.

Gaps and caveats:

- **`MicrosoftClientSecret` and `MicrosoftCalendarClientSecret` have no staging value** (dev +
  prod only).
- Claude cannot see whether a value is real or a placeholder. Google / Microsoft / Footbar /
  Stripe prod secrets were set on 2026-10-04 03:23 **before** the prod apps existed — treat them
  as placeholders and re-set each one when you create the app below.
- `SentryDsn` exists in Encore but no service declares it (harmless; Claude will tidy).
- Coming with open lanes: `ResendWebhookSecret` (§4), `WhatsAppAccessToken`,
  `WhatsAppAppSecret` (§10), Bedrock credentials (§9).

### 3.2 Values to create

Public ids go into `services/lib/env-config.ts` (send them to Claude). Secrets: you run
`encore secret set --type production NAME` (and `--env staging` where noted) and paste the value
at the prompt.

| Provider | Where to create | Settings to use | Public id → file | Secret |
|---|---|---|---|---|
| **Stripe live** | <https://dashboard.stripe.com> → live mode (activate the account) → Developers → API keys | — | `pk_live_…` → `STRIPE_PUBLISHABLE_KEY.production`; **also** EAS production env `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (missing today): `eas env:create --environment production --name EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY --visibility plaintext` | `StripeSecretKey` (prefer a restricted live key) |
| Stripe webhook | Developers → Webhooks → Add endpoint `https://api.academorix.com/webhooks/stripe`, events `payment_intent.succeeded`, `payment_intent.payment_failed`, `setup_intent.succeeded`, `charge.dispute.created`, `charge.dispute.closed` | — | — | `StripeWebhookSecret` (`whsec_…`) |
| Stripe Connect webhook | Add endpoint `https://api.academorix.com/webhooks/stripe/connect`, *Listen to events on Connected accounts*: `account.updated`, `payout.paid`, `payout.failed`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `setup_intent.succeeded`, `refund.created`, `refund.updated`, `refund.failed`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed` (direct charges: family payments happen on the academy's account, ADR 0006) | — | — | `StripeConnectWebhookSecret` |
| **Google sign-in (prod)** | <https://console.cloud.google.com> → project **academorix** → APIs & Services → OAuth consent screen (External, app name Academorix, homepage `https://academorix.com`, privacy `https://academorix.com/legal/privacy`, authorised domain `academorix.com`) → Credentials → Create OAuth client → *Web application* "Academorix Sign-in" | JS origin `https://console.academorix.com`; redirect URI `https://api.academorix.com/auth/callback/google` | `GOOGLE_SIGN_IN_CLIENT_ID.production` | `GoogleClientSecret` |
| **Google Calendar (prod)** | same project → enable *Google Calendar API* → OAuth client *Web* "Academorix Calendar"; add scope `https://www.googleapis.com/auth/calendar.events` to the consent screen → **submit for verification** (sensitive scope: needs a demo video + privacy policy; takes days–weeks) | redirect `https://api.academorix.com/integrations/calendar/google/callback` | `GOOGLE_CALENDAR_CLIENT_ID.production` | `GoogleCalendarClientSecret` |
| **Microsoft sign-in** | <https://entra.microsoft.com> → App registrations → New: "Academorix Sign-in", *Accounts in any organizational directory and personal Microsoft accounts* | Web redirect URIs `https://api.academorix.com/auth/callback/microsoft` **and** `https://staging.api.academorix.com/auth/callback/microsoft` (one id serves both envs). Certificates & secrets → New client secret (24 months; diary the expiry) | `MICROSOFT_SIGN_IN_CLIENT_ID` (Application (client) ID) | `MicrosoftClientSecret` — prod **and** staging |
| **Microsoft Calendar** | New registration "Academorix Calendar", same account type | Web redirects `https://api.academorix.com/integrations/calendar/microsoft/callback` + `https://staging.api.academorix.com/integrations/calendar/microsoft/callback`; API permissions → Microsoft Graph → Delegated `Calendars.ReadWrite`, `offline_access` | `MICROSOFT_CALENDAR_CLIENT_ID` | `MicrosoftCalendarClientSecret` — prod **and** staging |
| **Footbar (prod)** | ask Footbar (partner contact) for a production app like "Academorix Staging" | redirect `https://api.academorix.com/integrations/footbar/callback`; webhook `https://api.academorix.com/integrations/footbar/webhook/<the FootbarWebhookPathToken value>` (you paste it; never send it to Claude) | `FOOTBAR_PRODUCTION_CLIENT_ID` | `FootbarClientSecret` |
| **Apple sign-in** | already configured (`app.academorix.signin`, team X9L33G82W3) | `AppleClientSecret` is a JWT signed with key `5N7FA2XD53`, **expires 2027-04-01** — put a reminder for 2027-03-15; see §6 before revoking that key | — | `AppleClientSecret` |

**Verify:** on `https://console.academorix.com/sign-in` the Google / Microsoft buttons appear;
Settings → Calendar → Connect completes; `GET https://api.academorix.com/config/member` returns a
non-null `publishableKey`.
**Tell Claude:** the public ids (paste them) + "secrets set for X" — Claude opens the env-config
PR and redeploys.

## 4. Resend (email) — mostly done; webhook pending

**Why:** sign-up verification, password reset and all notifications send through Resend.

- `ResendApiKey` has dev, staging and prod values (names only).
- DNS for `academorix.com` already carries the Resend DKIM record and the `send.` MX/SPF.
  DMARC is `p=none` (monitor only).

1. <https://resend.com/domains> → `academorix.com` → confirm **Verified** (all records green).
   Sender is `notifications@academorix.com` (`services/platform/notifications/channels.ts`).
2. Check the prod key is a **sending-only** key scoped to `academorix.com` (API Keys → permission
   "Sending access"); if not, create one and `encore secret set --type production ResendApiKey`.
3. **Webhook** (delivery / open / click / bounce / complaint; notifications PR on branch
   `feat/notifications-delivery`). When it merges: Resend → Webhooks → Add endpoint
   `https://api.academorix.com/notifications/webhooks/resend`, events `email.delivered`,
   `email.opened`, `email.clicked`, `email.bounced`, `email.complained` → copy the signing
   secret (`whsec_…`) → `encore secret set --type production ResendWebhookSecret` (and
   `--env staging` with the staging API host). Opens / clicks need Resend's open and click
   tracking switched on for `academorix.com` (Domains → Configuration).
4. After 2 weeks of clean DMARC reports, tighten to `p=quarantine` in Cloudflare DNS.

**Tell Claude:** "Resend verified" (+ "webhook secret set" once step 3 is done).

## 5. Virus scanning — needs you (L.12, decision 3)

**Why:** the scanner is built (`services/platform/files/scan.ts`, ADR 0004, branch `feat/files-malware-scan`)
but has no AWS side yet: until steps 1–8 are done, staging / production uploads stay "checking for
viruses" and can't be opened (fail closed — nothing is marked clean unscanned).

**Important finding:** the bucket `care-files` is **Encore-managed** (Encore Cloud, euw1), not in
an AWS account of ours, so GuardDuty cannot attach to it directly.
**Recommended (accepted 2026-10-11):** GuardDuty Malware Protection for S3 on a small
**scan-staging bucket** in a Figentra AWS account in `eu-west-1` (same region as the app; the same
account also serves Bedrock, §9). The files service copies each new upload there, waits for the
`GuardDutyMalwareScanStatus` tag, then marks the file `clean` or quarantines it, and deletes the
copy.

1. AWS account: use the Figentra AWS account (or create one under your Organization — Claude
   cannot create accounts). Region **eu-west-1 (Ireland)**.
2. S3 → Create bucket `academorix-scan-prod` (Block all public access ON, SSE-S3, lifecycle rule:
   expire objects after 1 day). Repeat `academorix-scan-staging`.
3. GuardDuty console → **Malware Protection for S3** → *Enable* (works without enabling the rest
   of GuardDuty) → *Browse S3* → `academorix-scan-prod` → all objects (no prefix).
4. **Tag scanned objects: Enabled** (adds `GuardDutyMalwareScanStatus` =
   `NO_THREATS_FOUND` / `THREATS_FOUND` / `UNSUPPORTED` / `ACCESS_DENIED` / `FAILED`).
5. **Service access:** *Create and use a new service role* — GuardDuty creates the IAM role that
   lets it read, tag and receive events from that bucket. Enable. Repeat for staging.
6. IAM → Users → **one user per environment** (required, so a staging key can never touch
   production bytes), no console access:
   - `academorix-files-scanner-prod` — inline policy: `s3:ListBucket` on
     `arn:aws:s3:::academorix-scan-prod` (so a missing copy answers 404, not 403), and
     `s3:PutObject`, `s3:GetObjectTagging`, `s3:DeleteObject` on `arn:aws:s3:::academorix-scan-prod/*`.
   - `academorix-files-scanner-staging` — the same, on `academorix-scan-staging` only.
   Create one access key per user. **Rotate** every 90 days, and at once if a key may have been
   exposed or someone with access leaves: create the second key, set it (step 7), confirm a staging
   EICAR run (step 8), then deactivate and delete the old key. IAM → the user → *Security
   credentials* shows each key's age.
7. Set the secrets (values from step 6, the matching user for each environment):
   `encore secret set --type production ScanAwsAccessKeyId`,
   `encore secret set --type production ScanAwsSecretAccessKey`, then the same with
   `--env staging` and the staging user's key.
8. **DPIA:** record that upload bytes (documents and photos of minors included) are copied from
   Encore's account into the Figentra AWS account in the same region (eu-west-1) for at most one
   day (normally minutes), are scanned by AWS GuardDuty there and are then deleted. Confirm this is
   acceptable before step 7 in production.

**Cost:** GuardDuty S3 malware protection is billed per GB scanned plus per object evaluated
(see <https://aws.amazon.com/guardduty/pricing/>); at pilot volume (thousands of files, a few GB a
month) expect a few US dollars a month. S3 cost is negligible with 1-day expiry.
9. Check on staging: upload a file containing the EICAR test string (eicar.org) as a document in
   the console → within about two minutes the row reads "Failed the virus scan and was removed" and
   an "An upload was blocked" notification arrives; a normal PDF turns "Ready". If a file stays
   "checking" for 15 minutes the logs show `virus-scan verdict overdue` with what to check.

**Tell Claude:** "scan buckets ready" — Claude verifies the EICAR run on staging and closes L.12.

## 6. App Store Connect key, EAS, Firebase, push — needs you (L.15, L.24)

**Why:** the ASC key `5N7FA2XD53` was exposed and must be rotated; Android push needs an FCM V1
key; Firebase config must match the store apps.

**Caution first:** `env-config.ts` says `AppleClientSecret` (Sign in with Apple) is signed with
key `5N7FA2XD53`. If that is the same key, revoking it breaks Apple sign-in. Rotate both together:

1. <https://developer.apple.com/account/resources/authkeys/list> → check what `5N7FA2XD53` is
   enabled for (Sign in with Apple / APNs).
2. Create a **new key** with the same capabilities → download the `.p8` once (store it in your
   password manager; never in the repo or chat).
3. App Store Connect API (EAS submit): <https://appstoreconnect.apple.com/access/integrations/api>
   → Team Keys → **Generate API Key** (access: App Manager) → download.
4. Terminal, `apps/mobile`: `npx eas-cli credentials -p ios` → production → *App Store Connect
   API Key* → *Set up a new key* → point at the new `.p8`. If APNs used the old key: *Push
   Notifications* → new key as well.
5. Regenerate the Sign in with Apple client secret JWT with the new key (team X9L33G82W3, client
   `app.academorix.signin`, max 6 months) → `encore secret set --type production
   AppleClientSecret` (+ `--env staging`, `--type development`).
6. Only now revoke `5N7FA2XD53` in both places.

**Firebase / FCM V1:**

1. `npx firebase-tools login:list` — today's login sees **no projects**. Either
   `npx firebase-tools login:add` with the Google account that owns project `academorix`
   (526761810384), or in <https://console.firebase.google.com/project/academorix/settings/iam>
   add `figentra@gmail.com` as a member.
2. Check Project settings → *Your apps*: iOS `app.academorix.mobile` and Android
   `app.academorix.mobile` both exist (EAS already holds `GOOGLE_SERVICE_INFO_PLIST` /
   `GOOGLE_SERVICES_JSON` for production and preview).
3. Project settings → **Service accounts** → *Generate new private key* (JSON).
4. `npx eas-cli credentials -p android` → production → *Google Service Account* → *Manage your
   Google Service Account Key for Push Notifications (FCM V1)* → upload the JSON. Delete the local
   JSON afterwards.

**Tell Claude:** "ASC + Apple key rotated, FCM uploaded, Firebase access granted" — Claude
re-checks `firebase projects:list` and sends a test push on staging.

## 7. Store builds, submissions and Play forms — needs you (L.17, L.18)

Prerequisites: §1 (CI), §3 Stripe `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`, §6, and Claude's L.3
review academy on prod.

1. Build: `cd apps/mobile && npx eas-cli build --profile production --platform all`.
2. iOS: `npx eas-cli submit -p ios --latest` → App Store Connect → 1.0.0 → fill review notes
   (sign-in for the review academy: you type the demo password from your password manager) →
   *Add for Review*.
3. Android: `npx eas-cli submit -p android --latest` (Internal testing) → test → promote to
   Production.

**Play Console answers** (derived from `apps/mobile/app.json` and the PII table in `AGENTS.md`):

| Form | Answer |
|---|---|
| App access | Restricted → add the review academy login (you type it) |
| Ads | **No ads**. Advertising ID: **No** — `com.google.android.gms.permission.AD_ID` is in `blockedPermissions` |
| Content rating (IARC) | Category *Reference, News, or Educational / Utility*; violence, sex, drugs, gambling: none; **users can interact / communicate: Yes** (staff ↔ family messaging, guardian copied on every staff ↔ under-18 thread); shares location: No; digital purchases: No (fees are real-world services) |
| Target audience | **13–15, 16–17, 18+** (recommended: own logins for a child from 13, guardians manage younger children). Choose under-13 only if you decide younger children log in — then the Families policy applies and PostHog / Sentry must be Families-certified (L.25) |
| Data safety — collected | Personal info (name, email, phone, user ids) · Health & fitness (medical card, wearables — optional) · Photos (pickup people, athlete photos) · Files & docs (documents, signatures) · Messages (in-app) · Financial (purchase history; card data goes to Stripe) · App activity (analytics, **only after consent**) · App info & performance (crash logs) · Device ids (push token) |
| Data safety — not collected | Location, contacts, audio, web history, SMS, calendar (device calendar is written on the device only) |
| Data safety — practices | Encrypted in transit: Yes. Deletion: Yes — in-app *Delete account* + `https://academorix.com/legal/delete-account`. Shared with third parties: No (processors only). Analytics optional |
| Permissions declared | `CAMERA` (QR check-in, documents), `READ/WRITE_CALENDAR` (add sessions), `USE_BIOMETRIC` (re-auth) |

## 8. Legal — needs counsel (L.19, L.34)

Every open placeholder in `apps/web/lib/marketing/content/docs/legal.ts` (the AR and RU copies
in `content/ar/legal.ts`, `content/ru/legal.ts` translate the same strings):

| Line | Placeholder | Counsel decides |
|---|---|---|
| 21 | `[effective date — to be set on approval]` | effective date of all four documents |
| 226 | payment fee refunded with a refund `[to be confirmed]` | commercial policy: is the Academorix fee returned on refunds |
| 357 | liability cap floor `[USD 100 — for counsel to confirm]` | minimum cap |
| 358 | higher cap for DPA breaches; fees + indemnities outside the cap | super-cap structure |
| 396 | RAK courts exclusive jurisdiction `[For counsel to confirm.]` | forum (RAK courts vs DIFC/ADGM vs arbitration) |
| 560 | analytics retention `[to be confirmed in each provider's settings]` | set PostHog / GA4 retention, then state it |
| 736 | breach notice `[48 hours — for counsel to confirm]` | notice window to academies |
| 768 | DPA liability `[— for counsel to confirm]` | whether DPA liability sits inside the Terms cap |
| 886 | 2FA / passkey cookie names `[to be confirmed]` | factual — Claude fills from code |

**Factual mismatch to fix first:** `REGION` (line 20) and the sub-processor table in
`content/docs/safety.ts` say hosting is **UAE (AWS me-central-1)**. Production actually runs on
**Encore Cloud euw1 (Ireland)** with **Neon** databases. Either the text changes to the truth or
hosting moves (see decision 5 in §16).

Sub-processors (`safety.ts`): rows marked "To be confirmed" — Stripe, Resend, Expo, Footbar,
Better Stack and others — need their region. **Missing rows:** Neon (databases), Twilio and
Unifonic (SMS), Intercom (support), Sentry (errors), Google Firebase / FCM and Apple APNs (push),
Meta WhatsApp (when §10 ships), AWS Bedrock (AI, §9), AWS GuardDuty (scan, §5).

DPA: counsel signs off the DPA text (same file, the `DPA` document), a child-data DPIA and a PDPL
(UAE + KSA) review (BL 7.1). Until then the "Pending legal review" banner stays (L.40).
**Tell Claude:** counsel's answers per row — Claude edits EN + AR + RU in one PR.

## 9. Bedrock model access for the AI engine — needs you

**Why:** decision 14 (§16) builds the AI engine (wave B lane `ai-engine`); it calls Claude models
on Amazon Bedrock. Encore Cloud gives no Bedrock access, so this uses the Figentra AWS account
from §5.

1. AWS console → region **eu-west-1** → Amazon Bedrock → **Model catalog** → Anthropic → Claude
   Sonnet and Claude Haiku (current versions) → *Request access / submit use case details*. This
   is Anthropic's use-case form and terms — yours to accept.
2. Use the **EU cross-region inference profiles** (`eu.anthropic.…`) so data stays in the EU,
   matching where the app runs.
3. IAM → user or role `academorix-ai` with only `bedrock:InvokeModel`,
   `bedrock:InvokeModelWithResponseStream` on those inference profiles → access key.
4. The ai-engine lane declares the secret names; you then run `encore secret set --type
   production <name>` for each (Claude will list them in that PR).
5. Billing → Budgets → a monthly budget with an alert (see decision 13 below for the cap).

**Tell Claude:** "Bedrock access granted in eu-west-1".

## 10. WhatsApp Cloud API — needs you (4.7 / 5.12, S.70)

1. <https://business.facebook.com> → Business settings → verify **Figentra Technologies FZ-LLC**
   (trade licence; Business verification).
2. <https://developers.facebook.com/apps> → Create app → type *Business* → add product
   **WhatsApp** → link the business portfolio.
3. WhatsApp → API Setup → *Add phone number* (a number not used on the WhatsApp app; display name
   "Academorix", needs Meta approval) → verify by SMS/voice.
4. Business settings → Users → **System users** → Add (Admin) → *Assign assets*: the app (full
   control) + the WhatsApp account → *Generate new token*: app = yours, expiry **Never**,
   permissions `whatsapp_business_messaging`, `whatsapp_business_management` →
   `encore secret set --type production WhatsAppAccessToken`.
5. App → Settings → Basic → **App secret** → `encore secret set --type production
   WhatsAppAppSecret` (signs the webhook).
6. Templates (WhatsApp Manager → Message templates), category *Utility*, EN + AR: family invite,
   session reminder, payment due, pickup code. Claude supplies the exact text with the lane.
6b. Template exactly: name `academy_update`, category *Utility*, languages English + Arabic,
   body EN `New message from {{1}}: {{2}}`, AR `رسالة جديدة من {{1}}: {{2}}` (samples:
   `Falcons Academy`, `Training moved to 6pm`). This one template carries every notification
   outside the 24-hour window.
7. Webhook: App → WhatsApp → Configuration → callback URL
   `https://api.academorix.com/notifications/webhooks/whatsapp`, verify token = a random string
   you also set with `encore secret set --type production WhatsAppWebhookVerifyToken` (set it
   **before** pressing Verify); subscribe to `messages`.
8. Put the Phone Number ID in `services/lib/env-config.ts` → `WHATSAPP_PHONE_NUMBER_ID`
   (or tell Claude and it will).

**Tell Claude:** the phone number id and WABA id (public) + "tokens set".

## 11. ZATCA (KSA e-invoicing Phase 2) — needs the Saudi entity (S.76, BL 2.19)

ZATCA onboarding is per **Saudi VAT-registered issuer** — each KSA academy that issues invoices
(and Figentra, only if it registers for KSA VAT). Claude builds CSID onboarding, signing and
clearance once a first issuer exists.

1. The issuer needs: VAT registration number (15 digits), CR number, national address.
2. <https://fatoora.zatca.gov.sa> → sign in with the taxpayer's ERAD credentials.
3. *Onboard new solution unit / device* → **Generate OTP** (valid about 1 hour) — do this only
   when Claude is ready to submit the CSR in the same session.
4. Claude's onboarding flow sends the CSR with the OTP → compliance CSID → compliance checks →
   production CSID; the CSID is stored as an application secret, set by a human.

**Tell Claude:** the first issuer's VAT and CR numbers (not secret) and a time to do the OTP.

## 12. Sanity re-import + token revocation — needs you (L.16, BL 5.1, 5.2)

`apps/studio/scripts/seed.ts` only **writes** ndjson files; the imports are `sanity dataset
import … production --missing / --replace`. `--replace` overwrites live documents (including any
edits made in Studio), and BL 5.1 requires a backup and a schema migration first. Claude did
**not** run it: it changes the public site and needs your explicit go-ahead.
`SANITY_AUTH_TOKEN` exists in Infisical `/ci`; nothing under `/agents`.

1. `cd apps/studio && npx sanity dataset export production backup-2026-10-11.tar.gz`
2. `pnpm --filter @academorix/studio seed` (validates, writes `apps/studio/seed/*.ndjson`).
3. Run the migration in `apps/studio/migrations/translation-metadata-language-field` if not run
   yet (`npx sanity migration run translation-metadata-language-field --dataset production`, dry
   run first).
4. In order: `npx sanity dataset import seed/landing.ndjson production --missing` →
   `seed/landing-en-replace.ndjson … --replace` → `seed/landing-ar-full.ndjson … --replace` →
   `seed/library.ndjson … --missing` → `seed/case-studies-drafts.ndjson … --missing`.
   This includes `page-pricing` (EN via en-replace, AR via ar-full).
5. Delete the stale ids the seed prints (`npx sanity documents delete …`).
6. <https://www.sanity.io/manage> → project → API → Tokens → **revoke the two old tokens**
   (BL 5.2); create one read token per Worker + a revalidate secret; set them as Worker secrets
   (`npx wrangler secret put …` per Worker).

Or tell Claude "go ahead with the Sanity import" in chat — it can run steps 1–5 with
`infisical run --path /ci --env prod --silent -- …`.
**Verify:** <https://academorix.com/pricing> and `/ar/pricing` show the 15-day trial and
AED 249 / 449 / 799 / 2,500+.

## 13. Store links on the landing — after §7

When both listings are live, send Claude the App Store and Play URLs. The landing PR on branch
`feat/landing-launch-content` (not opened yet) makes the store badges config-driven; Claude adds
the URLs there.

## 14. Cloudflare — done by Claude, nothing to change

All four Workers exist in account "Academorix": `academorix-web` (latest deploy 2026-10-10),
`academorix-web-staging` (2026-10-03), `academorix-console` (2026-10-10),
`academorix-console-staging` (2026-10-10). Note: your wrangler login sees two accounts, so CLI
use needs `CLOUDFLARE_ACCOUNT_ID=8c6048c0174bc3ae148c88792e7db5a9` (already in `wrangler.jsonc`).

## 15. GitHub repo hygiene — report only

- 16 open PRs, 45 branches on `figentra/academorix`; *delete branch on merge* is off
  (Settings → General → tick it, if you want).
- `main` cannot be protected on the free plan (§1 step 4).
- The legacy repo is removed (2026-10-14).
- The main checkout is on branch `ci/local-act` with an uncommitted `apps/mobile/uniwind-types.d.ts`.

## 16. Decisions (TASKLIST §8)

Owner instruction 2026-10-11: "apply all recommendations". Each row below is **recommended —
accepted by owner 2026-10-11**, except 14, which you decided directly.

| # | Decision | Recommendation (accepted) |
|---|---|---|
| 1 | Subdomain host (3.6) | `<slug>.console.academorix.com` + Cloudflare Advanced Certificate (~$10/month) |
| 2 | Public brand assets (3.4) | a separate **public** Encore bucket `brand-assets` for logos / brand images only (type + size limits, scanned like §5); everything else stays private |
| 3 | Virus-scan provider (3.5) | GuardDuty Malware Protection for S3 via scan-staging buckets in eu-west-1 (§5) |
| 4 | Invite defaults (4.7) | token lifetime 7 days; email + WhatsApp; DOB check on by default (academy can turn it off); a co-guardian needs staff approval; a child's own login from age 13 |
| 5 | Region / residency (BL 6.1, 7.3) | pilot stays on Encore Cloud **EU (Ireland)**, and the legal + sub-processor text says so truthfully (§8); move to Encore on our own AWS `me-central-1` before the first KSA customer or general availability; person registry stays off until then |
| 6 | Brand override depth (043 Q1) | academy-level only: logo, primary + accent colour (contrast-checked), a font pair from a curated list, email header; no custom CSS, no per-branch override at launch; available on all plans (decision of 2026-10-04) |
| 7 | Collaboration phasing (047 Q1) | phase 1 = presence on records + Live Boards in Coach Studio (built); comments / mentions in phase 2 |
| 8 | Marketing managed vs BYO (048) | managed by default (Academorix sender accounts, prepaid message credits / top-ups); BYO Twilio / Unifonic stays optional; one shared Academorix WABA at launch, BYO WABA later |
| 9 | Session lifetime + protected 2FA roles (044) | 30-day max session; 2FA required for owner, admin, finance, medical, DSL and operators, 14-day grace |
| 10 | Founding offer + referral | offer ends **2026-12-31** or at 10 academies, whichever comes first; referral = one month free for both academies after the referee's first paid month |
| 11 | Help-centre host | `academorix.com/help` on the landing Worker (one CMS, one domain for SEO) |
| 12 | Maps provider | mobile: native maps (Apple Maps / Google Maps via `react-native-maps`); console: MapLibre GL with MapTiler tiles |
| 13 | AI inference location + spend cap | Bedrock **eu-west-1** with EU inference profiles (§9); per-academy monthly cap with a hard stop, platform budget USD 500/month during the pilot; AI included in Pro and above with fair use during the pilot |
| 14 | AI entry points (S.36, S.39, S.55, S.91) | **Decided by owner 2026-10-11: implement all** — build the AI engine (wave B lane `ai-engine`, BL 2.22, DPO review) before launch; no AI surface ships as "coming soon" |
| 15 | Household balance visibility (finance) | every guardian linked to a child sees that child's invoices and outstanding balance; only the payer of record pays and sees the payment methods; where a custody note restricts a guardian, only the named payer sees money |
| 16 | Academorix subscription billing (BL 2.3, S.10) | Stripe Billing on the Figentra platform account, AED prices for the four plans, 15-day trial; manual invoicing only for Enterprise |
