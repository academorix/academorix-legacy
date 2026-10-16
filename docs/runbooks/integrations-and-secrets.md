# Integrations and secrets — generate, configure, verify

Status as of 2026-10-14. Values are never written here, in a file, a test, a log or a chat — only names.
Setting or rotating a value is a human's job (`.agents/rules/secrets.md`).

## How to set a secret

Encore app `academorix-xt52`. Environments: `staging` (Encore type *persistent*, so `--type` does not reach it —
always use `--env staging`) and `prod` (type *production*). `local` covers `encore run` / `encore test`.

```bash
cd services
encore secret set --env staging   <Name>     # prompts for the value; nothing lands in shell history
encore secret set --type production <Name>
encore secret set --type local      <Name>   # only when you want the real thing locally
```

Check names (never values): `encore secret list` or the Encore Cloud dashboard → Secrets.
A new value only reaches running code after the next deploy (staging/prod were last deployed 2026-10-11).

Base URLs used below: **staging** `https://staging.api.academorix.com`, **prod** `https://api.academorix.com`
(written `{API}`). Console: `https://staging.console.academorix.com` / `https://console.academorix.com`.

## Generated keys (no provider — make them yourself)

Random 32-byte keys; generate one per environment, never reuse between staging and prod:

```bash
openssl rand -base64 32 | encore secret set --env staging <Name>    # pipe: the value never appears on screen
openssl rand -base64 32 | encore secret set --type production <Name>
```

| Name | Purpose | Rotation note |
| --- | --- | --- |
| `BetterAuthSecret` | session/cookie signing | rotating signs everyone out |
| `CalendarTokenEncryptionKey` | encrypts Google/Microsoft calendar tokens at rest | rotating breaks stored connections (users reconnect) |
| `FootbarTokenEncryptionKey` | encrypts Footbar OAuth tokens at rest | same |
| `ProviderCredentialKey` | encrypts BYO SMS provider credentials (AES-256-GCM) | academies re-enter credentials |
| `SettingsEnvelopeKey` | encrypts secret-type settings | re-encrypt or re-enter |
| `ZatcaCredentialKey` | encrypts ZATCA (KSA e-invoicing) credentials | **not set in staging** — set it before ZATCA testing |
| `PickupCodePepper` | HMAC pepper for pickup codes | invalidates live codes |
| `RecordQrSigningKey` | signs record QR codes | old printed QR codes stop verifying |
| `FootbarWebhookPathToken` | secret path segment of the Footbar webhook URL | update the URL in Footbar too |
| `SeedKey` | guards the demo/seed endpoints | — |
| `DemoAccountPassword` | password of the seeded demo accounts (also App Review demo login) | update the store review notes |
| `BetterAuthApiKey` | internal API key for Better Auth admin calls | — |

## Messaging

### Twilio (SMS, managed account) — `TwilioAccountSid`, `TwilioAuthToken`
1. console.twilio.com → create/upgrade the account (trial accounts only text verified numbers).
2. Account Info → copy **Account SID** and **Auth Token** (or create an API key; the code expects SID + auth token).
3. Buy a sender: Phone Numbers → Buy (or an **Alphanumeric Sender ID** — the usual choice in the UAE/KSA; KSA needs
   sender-ID registration via a local aggregator, so prefer Unifonic there). Set the sender in the academy's
   messaging settings in the console.
4. Status callback (delivery receipts): Messaging → your number/service → Status callback URL
   `{API}/notifications/webhooks/sms/twilio/<tenantId>` (the console shows the exact URL per academy).
5. `encore secret set` both names for staging and prod.
6. Verify: console → Settings → Messaging → "Send test SMS" to your phone; check the delivery log.

### Unifonic (SMS, KSA/GCC) — `UnifonicAppSid`, `UnifonicWebhookSecret`
1. unifonic.com account → Sender ID registration (CITC approval in KSA, a few days).
2. Console → Developers → Applications → create an app → copy **AppSid**.
3. `UnifonicWebhookSecret`: generate (`openssl rand -hex 32`), and use it in the DLR callback URL / header as the
   console shows (`{API}/notifications/webhooks/sms/unifonic/<tenantId>`).
4. Verify as for Twilio.

### WhatsApp Business (Meta Cloud API) — `WhatsAppAccessToken`, `WhatsAppAppSecret`, `WhatsAppWebhookVerifyToken`
Set in staging and prod; **not** in local/development (by design).
1. business.facebook.com → Business settings → verify the business (documents; required for production volume).
2. developers.facebook.com → My Apps → Create app → type **Business** → add the **WhatsApp** product.
3. WhatsApp → API Setup: add the real phone number (must not be on the WhatsApp app), verify by SMS/voice, set the
   display name (Meta reviews it). Note the **Phone number ID** and **WhatsApp Business Account ID** (not secret —
   the Phone number ID goes in `env-config`, step 10).
4. **Permanent token** (`WhatsAppAccessToken`): Business settings → Users → **System users** → Add (Admin) →
   Assign assets: the app (full control) and the WhatsApp account → **Generate token** with
   `whatsapp_business_messaging` + `whatsapp_business_management`, expiry **Never**. (The temporary token on the API
   Setup page expires in 24 h — don't use it.)
5. `WhatsAppAppSecret`: App settings → Basic → **App secret** (used to verify `X-Hub-Signature-256` on webhooks).
6. `WhatsAppWebhookVerifyToken`: generate yourself (`openssl rand -hex 24`).
7. WhatsApp → Configuration → Webhook: Callback URL `{API}/notifications/webhooks/whatsapp`, Verify token = the value
   from step 6 → Verify and save → subscribe to **messages** (statuses arrive on it).
8. Message templates (WhatsApp Manager → Templates): every business-initiated message needs an approved template
   in each language (**en, ar**). The names are fixed by `services/lib/env-config.ts`:
   - `academy_update` — category **Utility**, body `New message from {{1}}: {{2}}` ({{1}} academy name, {{2}} the
     notification text; examples e.g. "Al Noor Academy" / "Training moved to 6 pm"). Transactional messages,
     digests and service replies to leads.
   - `academy_promotion` — category **Marketing**, body `New message from {{1}}: {{2}}`. Campaigns and marketing
     lead messages outside the 24-hour window (ADR 0020). The STOP line is part of {{2}}.
   Do not put promotions in the Utility template. OTP, if ever sent over WhatsApp, must use the **Authentication**
   category with a copy-code button (not used today).
9. Payment method on the WhatsApp account (conversation-based billing) — otherwise sends fail after the free tier.
10. Set the **Phone number ID** (step 3) in `WHATSAPP_PHONE_NUMBER_ID` in `services/lib/env-config.ts` for staging /
    production (public; empty = WhatsApp reports unavailable). Verify: console → Marketing → Single send → test
    send on the WhatsApp channel (goes to your own number).

### Email — Resend: `ResendApiKey`, `ResendWebhookSecret`
1. resend.com → Domains → add `academorix.com` (or a subdomain like `mail.academorix.com`) → add the SPF, DKIM
   and return-path DNS records in Cloudflare → Verify. Add a DMARC record (`_dmarc`, start with `p=none; rua=…`).
2. API Keys → Create (permission: Sending access, domain-restricted) → `ResendApiKey`.
3. Webhooks → Add endpoint `{API}/notifications/webhooks/resend`, events: delivered, bounced, complained,
   delivery_delayed → copy the **signing secret** → `ResendWebhookSecret` (set in staging and prod only).
4. Verify: sign-up / password-reset email to yourself; the delivery log in the console updates from the webhook.

### Better Stack (uptime, status page, on-call) — `BETTERSTACK_API_TOKEN` (an operator's shell variable, not an Encore secret)
Used only by `tools/scripts/betterstack-sync.mjs`, run by a human; no service reads it. Full set-up, on-call policy and
DNS: `docs/runbooks/incident.md` section 1.
1. Better Stack → Settings → API tokens → create an **Uptime API token**.
2. Keep it in your password manager or Infisical and pass it as an environment variable for the one command; never write
   it to a file or paste it in chat.
3. Verify: `node tools/scripts/betterstack-sync.mjs` (dry run) lists the monitors it would create.

## Payments — Stripe: `StripeSecretKey`, `StripeWebhookSecret`, `StripeConnectWebhookSecret`, `StripeBillingWebhookSecret`
Staging uses **test mode** keys, prod **live mode** keys — never mix.
1. dashboard.stripe.com → Developers → API keys → **Secret key** (prefer a **restricted key** with only the
   resources the services use) → `StripeSecretKey`.
2. Connect → enable Connect (platform profile; funds flow: sellers collect directly — direct charges + `application_fee_amount`; onboarding hosted by Stripe; sellers use the full Stripe Dashboard; Stripe owns loss liability; the account pays Stripe's fees — ADR 0006); confirm country
   support for the academies' countries (UAE/KSA/Bahrain) — BACKLOG decision.
3. Developers → Webhooks → three endpoints, each gives its own signing secret:
   - `{API}/webhooks/stripe` — account events (payment_intent.*, charge.*, refund.*) → `StripeWebhookSecret`
   - `{API}/webhooks/stripe/connect` — **"Listen to events on Connected accounts"** → `StripeConnectWebhookSecret`
   - `{API}/webhooks/stripe/billing` — Figentra billing the academy (customer.subscription.*, invoice.*) →
     `StripeBillingWebhookSecret` (staging + prod only)
   The exact event lists are in `services/money/commerce/webhook.ts` and `services/platform/tenancy/billing.ts`.
4. Verify: `stripe trigger payment_intent.succeeded` against staging (Stripe CLI), and a test checkout with card
   `4242 4242 4242 4242`.

## Identity verification — Didit: `DiditApiKey`, `DiditWebhookSecret`, `DiditKycWorkflowId`, `DiditKybWorkflowId`
Backlog 17.4, ADR 0016, `services/platform/verification`. Needs the 17.1 decisions and the 17.2 Didit answers
(DPA, residency, pricing) first. Unset = verification answers "not set up yet" and every webhook answers 401.
1. Didit Business Console → create the application → **API & Webhooks** → API key with scopes `write:sessions`
   and `delete:sessions` → `DiditApiKey`.
2. Console → Workflows → **KYC**: document + liveness + face match, AML **off**, ID types per decision 17.1 →
   copy the workflow id → `DiditKycWorkflowId`.
3. Workflows → **KYB**: registry check + key people, AML **off**; the registry coverage must be confirmed per
   country first (17.2) → workflow id → `DiditKybWorkflowId`.
4. Data retention: set the shortest period the console allows (our own deletion job removes evidence 30 days
   after the decision, or at once on a person's request).
5. Webhooks → add destination `{API}/verification/webhooks/didit`, `webhook_version: v3`, events
   `status.updated` and `data.updated` → copy the destination's `secret_shared_key` → `DiditWebhookSecret`.
   Staging uses its own Didit application, destination (`https://staging.api.academorix.com/…`) and values.
6. Verify (staging; the console screens come with 17.6): as a coach, `POST /verification/cases`
   (`staff_onboarding`) → `…/consent` → `…/sessions`, open the returned URL with a test document; the case
   moves `session_created → in_progress → verified` (`GET /verification/cases/:id`). An unsigned request to
   the webhook answers 401.

## Sign-in providers (Better Auth, callback base `{API}/auth/callback/<provider>`)

### Google — `GoogleClientSecret` (+ client id in config)
console.cloud.google.com → APIs & Services → OAuth consent screen (External, app name, logo, privacy/terms URLs,
authorised domain `academorix.com`; publish to Production — verification needed for sensitive scopes) →
Credentials → OAuth client ID → **Web application** → redirect URIs
`https://staging.api.academorix.com/auth/callback/google` and `https://api.academorix.com/auth/callback/google`.
Mobile native sign-in also needs **iOS** and **Android** client IDs (bundle id / package + SHA-1 of the Play
app-signing key — see the mobile runbook).

### Apple — `AppleClientSecret`
developer.apple.com → Identifiers → **Services ID** (web sign-in) → enable Sign in with Apple → domains
`api.academorix.com`, `staging.api.academorix.com`, return URLs `{API}/auth/callback/apple`. Keys → create a
**Sign in with Apple key** (.p8, download once — store it in Infisical, not a file in the repo). The client secret is
a JWT signed with that key (max 6 months) — **it expires**: put a calendar reminder or generate it in code from the
p8 (TODO: automate). Required by App Review whenever Google sign-in is offered on iOS.

### Microsoft — `MicrosoftClientSecret`, `MicrosoftCalendarClientSecret`
portal.azure.com → Microsoft Entra ID → App registrations → New (accounts in any org + personal) → redirect
`{API}/auth/callback/microsoft` → Certificates & secrets → New client secret (**expires — max 24 months**,
reminder). A second registration (or the same app with Calendars.ReadWrite) for calendar sync, redirect
`{API}/integrations/calendar/microsoft/callback`.
**Gap: neither Microsoft secret is set in staging.**

### Google Calendar — `GoogleCalendarClientSecret`
Same Google project → enable **Google Calendar API** → OAuth client (Web) with redirect
`{API}/integrations/calendar/google/callback`; add the calendar scope to the consent screen (sensitive scope →
Google verification before going beyond 100 test users).

## Other integrations

| Name | Where to get it | Callback / webhook | Notes |
| --- | --- | --- | --- |
| `FootbarClientSecret` | Footbar partner portal (OAuth app) | redirect `{API}/integrations/footbar/callback`; webhook `{API}/integrations/footbar/webhook/<FootbarWebhookPathToken>` | guardian consent required before connecting |
| `IntercomIdentitySecret` | Intercom → Settings → Security → Messenger → Identity verification secret | — | signs `intercom_user_jwt`. **`IntercomToken` is a duplicate set on 2026-10-13 — delete it** after confirming nothing reads it (`git grep IntercomToken` → none) |
| `AnthropicApiKey` | console.anthropic.com → API keys (the org was out of credits on 2026-10-13 — top up) | — | AI assistant |
| `BedrockApiKey` | AWS → Bedrock → API keys (scoped to the region and models used) | — | alternative AI provider |
| `ExpoAccessToken` | expo.dev → Account → Access tokens (robot user preferred) | — | server-side push via Expo |
| `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey` | AWS IAM user with only the file-scanning permissions | — | staging + prod only; prefer short-lived credentials later |
| `SentryDsn` | sentry.io → project → Client keys (DSN) | — | not really secret, set in staging + prod. Client DSNs (console, landing, mobile) are build config, see `docs/runbooks/error-tracking.md` |
| `CloudflareCustomHostnameToken` | Cloudflare → My Profile → API Tokens → custom token: Zone → **SSL and Certificates: Edit** + **Custom Hostnames: Edit** on the `academorix.com` zone only | — | **not set anywhere yet**; arrives with the settings lane (academy custom domains) |

## Gaps to close (from `encore secret list`, 2026-10-14)

1. **Values unverified**: every name exists, but most were bulk-set on 2026-10-13 — confirm each holds a real
   provider value, not a placeholder (test each with the "Verify" step above).
2. Missing in **staging**: `MicrosoftClientSecret`, `MicrosoftCalendarClientSecret`, `ZatcaCredentialKey`.
3. Missing everywhere: `CloudflareCustomHostnameToken`.
4. Duplicate to delete: `IntercomToken`.
5. Expiring secrets — add reminders: `AppleClientSecret` (≤ 6 months), Microsoft secrets (≤ 24 months),
   WhatsApp system-user token (set to never expire).
6. Nothing is live until a deploy: staging/prod last deployed 2026-10-11 (GitHub Actions blocked by billing).

## Automate later

- A `pnpm secrets:doctor` check that compares `secret("…")` names in `services/**` with `encore secret list` per
  environment and fails on a missing name (names only — it never reads a value).
- Provider smoke tests behind an admin endpoint (send a test SMS/WhatsApp/email, create a Stripe test
  PaymentIntent) run after each staging deploy.
- Expiry tracking for Apple/Microsoft secrets (generate the Apple client secret JWT in code from the p8 stored as a
  secret, so it never expires manually).
