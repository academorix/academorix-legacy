# Integrations and secrets — generate, configure, verify

Values are never written here, in a file, a test, a log or a chat — only names.
Setting or rotating a value is a human's job (`.agents/rules/secrets.md`).

**Every value starts in Infisical, then one sync:** `pnpm academorix secrets sync <dev|staging|prod>`
(dry run), `--apply`, then `pnpm academorix secrets doctor <env>`. Where each secret goes is in
`packages/academorix/cli/src/config/secrets/manifest.yaml`; the owner's page is [secrets-sync.md](secrets-sync.md). The
`encore secret set` lines below are how the scripts write; do not type values there by hand.

This runbook is the one document for **how to obtain, set and rotate** each value. It is not the complete list of
names: new secrets are added in code, so the complete list is whatever
`pnpm academorix secrets doctor` prints (every `secret("…")` declared under `services/`, with its files; names
only). The service that reads each secret and when it is needed are in the tables below and in
"Secrets read by one service" (verification, wallet, ad conversions, single sign-on and others). Lines that say a
secret "is not set in staging" were written on 2026-10-14 and cannot be checked from the tree: run the doctor with
`--type development --env staging` (see "Automated checks").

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
A new value only reaches running code after the next deploy.

**Feature off: the reserved value `unset`.** A secret whose feature is off may hold the exact text `unset`; the code
reads it as missing, exactly like empty (ACA-2736, `services/platform/service-kit/secret-sentinel.ts`). Only the exact lower-case
value counts. The assistant and OAuth secrets (`OAuthSigningKey`, `OAuthSigningKeyPrevious`,
`AssistantApprovalLinkKey`, `TelegramAssistantBotToken`, `TelegramAssistantWebhookSecret`,
`WhatsAppAssistantAccessToken`, `AppleMessagesWebhookSecret`) stay `unset` in staging and production until their
feature is switched on ([infisical.md](infisical.md) 3.2).

Base URLs used below: **staging** `https://staging.api.academorix.com`, **prod** `https://api.academorix.com`
(written `{API}`). Console: `https://staging.console.academorix.com` / `https://console.academorix.com`.

## Generated keys (no provider — make them yourself)

Random 32-byte keys; generate one per environment, never reuse between staging and prod:

```bash
openssl rand -base64 32 | encore secret set --env staging <Name>    # pipe: the value never appears on screen
openssl rand -base64 32 | encore secret set --type production <Name>
```

One exception: `FootbarWebhookPathToken` is a URL path segment, so it is **hex**, never base64 (a `/` breaks the
path): `openssl rand -hex 32`. `check-secrets.sh` reports any other format as WRONG (ACA-2981).

| Name | Purpose | Rotation note |
| --- | --- | --- |
| `BetterAuthSecret` | session/cookie signing; also the base people derives the guardian return address key from (HKDF, label `academorix/people/guardian-return-address-key/v1`, ACA-2769 k1) | rotating signs everyone out. **Rotating BetterAuthSecret: first ship a PR that declares BetterAuthSecretPrevious and returns it from previousBaseSecrets(); the owner sets it to the old value; then rotate. Remove both after 12 months.** `previousBaseSecrets()` is in `services/academorix/people/src/modules/athletes/actions/return-hold-address-key.ts` and returns nothing today: `BetterAuthSecretPrevious` is not declared, so no environment needs a value for it (ACA-2769 k2). There is no re-key job: the address itself is gone after the erase, so a hold is re-keyed only when the same address comes back; rotating without the previous value readable leaves every hold keyed under the old value matching no one (a deleted guardian's new account is then not held) |
| `CloudflareApiToken` | tenancy registers verified academy custom domains with Cloudflare for SaaS (Custom Hostnames on the academorix.com zone only; ADR 0014 §7) | unset: domains stop at "DNS verified", no certificate |
| `ContextDevApiKey` | tenancy reads an academy's public website brand (logo, colours, fonts) from context.dev for brand import (plan 2026-11-11 item 12; flag `branding.import.contextDev`, off everywhere). **Do not set until the owner signs `apps/academorix/docs/src/internal/policies/dpia-brand-import-context-dev.md`** and the endpoint paths are re-checked against docs.context.dev | unset: brand import answers "isn't set up yet" |
| `CalendarTokenEncryptionKey` | encrypts Google/Microsoft calendar tokens at rest | rotating breaks stored connections (users reconnect) |
| `FootbarTokenEncryptionKey` | encrypts Footbar OAuth tokens at rest | same |
| `MetaAdsTokenEncryptionKey` | marketing: the keyring `<kid>:<base64 32 bytes>[,…]` that seals an academy's Meta ad-account token and the OAuth PKCE verifier (AES-256-GCM, ACA-1521); the first entry seals, every entry opens | rotate by adding a new first entry; removing an entry that sealed a token means that academy connects again |
| `ProviderCredentialKey` | encrypts BYO SMS provider credentials (AES-256-GCM) | academies re-enter credentials |
| `OversightDeviceKeyEncryptionKey` | oversight: seals the inspectors' device keys at rest (ACA-860; the key each inspector's phone or tablet encrypts its offline outbox with). A keyring `<kid>:<base64 32 bytes>[,…]` (`echo "k1:$(openssl rand -base64 32)"`); the first entry seals, every entry opens. Infisical `/services/backend` first, then `sync-to-encore.sh`. Unset outside local runs: no key is handed out and the inspector app keeps its outbox in memory only (fails closed, nothing in the clear) | add a new first entry; remove the old one only 44 days later (no stored key is sealed under it then). Removing it sooner replaces every inspector's key, and an unsent offline visit sealed under the old one cannot be opened |
| `SettingsEnvelopeKey` | encrypts secret-type settings | re-encrypt or re-enter |
| `ZatcaCredentialKey` | encrypts ZATCA (KSA e-invoicing) credentials | not set in staging on 2026-10-14 — set it before ZATCA testing (`cbc6fc6270:docs/history/REMAINING-TASKS.md` 18.15) |
| `PhoneHashKey` | notifications: HMAC key of the SMS / WhatsApp suppression list (`text_suppressions`, ACA-2203). A keyring `<kid>:<value>[,…]`, each value 32+ random characters (`openssl rand -base64 32`); the first entry writes, every entry matches. Unset: a development key writes and always matches, so entries made before it was set keep holding | never remove an entry that wrote entries: a number listed under it would be texted again after STOP; add a new first entry instead |
| `PickupCodePepper` | HMAC pepper for pickup codes | invalidates live codes |
| `InspectionHandshakeSecret` | keys the Oversight inspection handshake: the inspector's 8-digit code and the HMAC of the licence contact's one-time code (`services/oversight/handshake`); the owner sets it per environment at deploy time; unset outside local / test: no handshake can begin | open handshakes stop matching (the inspector starts again; they live ten minutes) |
| `RecordQrSigningKey` | signs record QR codes | old printed QR codes stop verifying |
| `LeadUnsubscribeSigningKey` | signs the one-click unsubscribe link in CRM marketing mail to leads (people service); unset outside local: the mail says "ask the academy" instead | links in mail already sent stop working |
| `ShortLinkSigningKey` | signs marketing short-link codes (marketing service) | every issued short link and printed QR stops resolving |
| `SitesRevalidateToken` | bearer token marketing sends to the academy-websites Worker (`apps/sites/sites` `/api/revalidate`) when a site is published; the same value is the Worker secret `SITES_REVALIDATE_TOKEN` | unset: no purge, a publish shows within 60 s; rotate both places together |
| `SitesFormsToken` | bearer the academy-websites Worker sends in `X-Sites-Forms-Token` on every public form request (trial booking, register, contact) so marketing trusts the visitor IP it forwards; the same value is the Worker secret `SITES_FORMS_TOKEN` (`pnpm academorix secrets sync-sites-forms-token <staging\|prod>` after `sync-to-encore.sh`) | 32+ random characters; unset outside local runs: the Worker is refused on every form call, so forms are unavailable; rotate API and Worker together |
| `SitesFormSigningKey` | signs the per-render stamp that a form must send back (marketing `site-forms.ts`), so a form post is tied to a page the Worker rendered | 32+ random characters; unset outside local runs: no stamp can be made or checked, so forms are unavailable; a stamp signed with an old value stops verifying, so open forms ask the visitor to reload |
| `TurnstileSiteKey` | the public Cloudflare Turnstile site key the forms page shows (returned by `GET /sites/forms/config`) | unset: the forms page shows no challenge, and the server (no `TurnstileSecretKey`) refuses every form outside local runs |
| `TurnstileSecretKey` | the Turnstile secret key marketing uses to verify a visitor's challenge answer | unset outside local runs: no challenge answer passes, so every form is refused |
| `EdgeWorkerSharedSecret` | proof our own Workers (landing `apps/academorix/landing`, academy sites `apps/sites/sites`, console custom-host) send in `X-Academorix-Edge-Proof` so the API trusts the visitor IP they forward in `X-Forwarded-For`; the same value is the Worker secret `EDGE_WORKER_SHARED_SECRET` on each of those Workers (`pnpm academorix secrets sync-edge-secret <staging\|prod>` after `sync-to-encore.sh`) | empty or 32+ random characters only (shorter counts as unset); unset (interim, safe): no forwarded IP is trusted; requests from any Worker share one per-IP counter at 50 times the normal allowance (`WORKER_EGRESS_FACTOR`), so real traffic is not refused while per-tenant, per-email and global limits stay; rotate API and all three Workers together |
| `OpsBootstrapOperators` | the first Ops operators (ACA-2142): one to five email addresses, comma separated, of people who already have a VERIFIED Academorix account. The cron `ops-bootstrap` (`services/platform/support/src/modules/support_access/actions/ops-bootstrap.action.ts`) adds them once, only while the operator roster is empty and has never been used, with `roster` + `support` and a 7-day window to enrol a second factor; it replaces the old no-caller route. Set it in each environment with `encore secret set --type <env> OpsBootstrapOperators` (Infisical `/services/backend` first); never anywhere else. Leave it set or clear it afterwards: it can never apply again |
| `OpsClaimSecret` | the key the Ops Worker (`apps/academorix/ops/src/worker`) signs `X-Academorix-Ops-Claim` with after it verified the Cloudflare Access token; the API grants operator authority only to a request with a valid claim for the session's own user (`services/id/identity/src/modules/identity/services/ops-claim.service.ts`, ACA-2141). The Worker holds the same value as its secret `OPS_CLAIM_SECRET` (`packages/academorix/cli/src/core/scripts/secrets/sync-to-worker.sh <env> <wrangler-env> operator`). One value, or two separated by a comma while one is rotated. Generate with `openssl rand -base64 32`; set in Infisical (`/services/backend` and `/apps/operator`) first. Staging and production only (a missing value there means nobody is an operator: fails closed) |
| `FootbarWebhookPathToken` | secret path segment of the Footbar webhook URL (Footbar does not sign deliveries). Hex only, 32+ characters: `openssl rand -hex 32` (no base64: a `/` breaks the path). `check-secrets.sh` checks it (hex, 32+, each half of a rotation pair) and reports base64 as WRONG. With the flag `wearables.webhookAuthV2` on (ACA-2952) it may hold `<new>,<old>` while rotating | update the URL in Footbar too. Rotate (flag on): set `<new>,<old>`, change the callback in Footbar, then `<new>` alone once the log stops showing the previous token (`services/academorix/wearables/README.md`, Webhook authentication). With the flag on, a value under 32 characters counts as unset and every delivery is refused |
| `SanityOpsToken` | the website service's content bridge (Ops > Website > Pages, Structure, Redirects) reads and publishes the site's pages in Sanity with it. An **Editor**-role API token for project `8h1qe8ww`, dataset `production`, named `Academorix Ops`: sanity.io/manage -> the project -> API -> Tokens -> Add API token. Put the value in Infisical first (`/services/backend`), then `pnpm academorix secrets sync-to-encore <infisical-env> <encore-types> SanityOpsToken`. Never set it directly with `encore secret set`; the value is set only by the owner, never in a file | unset: the Pages, Structure and Redirects screens answer "the content engine is not set up" (503 `website_content_unavailable`); the public site and the other Website screens are unaffected. Rotate: create a new token, update Infisical, sync, revoke the old one in Sanity |
| `SeedKey` | guards the demo/seed endpoints | — |
| `DeployGuardToken` | the only key of `GET /internal/deploy/migrations` (config, ACA-2851): the deploy-time migration-order guard sends it in `X-Deploy-Guard-Token` to read every database's applied migration versions, so no deploy path holds a database credential. One value per environment, 32+ random characters (`openssl rand -base64 32`), in Infisical `/services/backend` (synced to Encore) and the SAME value as `DEPLOY_GUARD_TOKEN` in `/ci` (GitHub Environments, hand deploy) and `/box/deploy` (box 1, `packages/academorix/cli/src/core/scripts/box/deploy-guard-env`); `apps/academorix/docs/src/internal/runbooks/ci.md` 8a | unset or shorter: the endpoint answers 404 and the guard warns (advisory) or refuses every roll (blocking); a placeholder is enough to deploy. Rotate: new value in all three Infisical places, sync, then deploy (the guard warns or refuses until both sides match) |
| `DemoAccountPassword` | password of the seeded demo accounts (also App Review demo login) | update the store review notes |
| `BetterAuthApiKey` | internal API key for Better Auth admin calls | — |
| `TurnstileSecretKey` | Cloudflare Turnstile secret key (ACA-2430): the server half of the sign-up and sign-in-link check. Cloudflare dashboard -> Turnstile -> the widget (managed mode; hostnames per environment) gives a site key (public: console build var `VITE_TURNSTILE_SITE_KEY`) and this secret. Put it in Infisical first, then sync with `sync-to-encore.sh`; a placeholder is enough to deploy. The check is off until the platform setting `security.turnstile.enforce` is turned on per environment. The same widget and keys guard the public AI (ACA-2952: the landing help chat and the Help Centre Assistant, flag `ai.publicHelp.turnstile`; the backend hands those pages `TurnstileSiteKey`). Since ACA-2952 the widget is code: `infra/cloudflare` (README: apply, import of a hand-made widget, the one-job token) | with the setting on and no secret, web sign-up and the web sign-in link are refused (fail closed); the mobile apps are not asked. With `ai.publicHelp.turnstile` on and either key unset (or `unset`), the public AI is hidden and every question refused (fail closed). Rotate: new secret in Cloudflare, Infisical, sync |

**Needed outside local / test** (the service refuses to run, or uses a dev key only locally): `BetterAuthSecret`
(identity), `CalendarTokenEncryptionKey` (calendar-sync), `FootbarTokenEncryptionKey` (wearables),
`SettingsEnvelopeKey` (settings), `PickupCodePepper` (safety), and the keyrings `SsoSecretKeyring` (identity),
`WebhookSecretKeyring` (webhooks), `OversightDeviceKeyEncryptionKey` (oversight) and `MetaAdsTokenEncryptionKey` (marketing, once the Meta connector is configured). Keyrings are `<kid>:<base64 32 bytes>[,…]`; the first entry encrypts.
`ResendApiKey` is needed for real email (unset: email is skipped and links go to the local dev outbox); the SES pair
only with `email.provider = ses`.

## Messaging

### Twilio (SMS, managed account) — `TwilioAccountSid`, `TwilioApiKeySid`, `TwilioApiKeySecret`, `TwilioAuthToken`
1. console.twilio.com → create/upgrade the account (trial accounts only text verified numbers).
2. Account Info → copy **Account SID** and **Auth Token** (the auth token now only verifies webhook signatures).
   Then Account → API keys → Create API key → type **Restricted**, permissions Messaging → Messages: **Create** and
   **Read** only → copy the **SID** (`SK…`, `TwilioApiKeySid`) and **Secret** (`TwilioApiKeySecret`; shown once).
   Every API call uses the key; without it the code falls back to the auth token.
3. Buy a sender: Phone Numbers → Buy (or an **Alphanumeric Sender ID** — the usual choice in the UAE/KSA; KSA needs
   sender-ID registration via a local aggregator, so prefer Unifonic there). Set the sender in the academy's
   messaging settings in the console.
4. Status callback (delivery receipts): Messaging → your number/service → Status callback URL
   `{API}/notifications/webhooks/sms/twilio/<tenantId>` (the console shows the exact URL per academy).
5. `encore secret set` all four names for staging and prod.
6. Verify: console → Settings → Messaging → "Send test SMS" to your phone; check the delivery log.
7. Phone sign-in on the mobile app uses a Twilio **Verify service** (`TwilioVerifyServiceSid`, in the identity
   service). The Verify service's code length must be 6: the app's code step (`apps/academorix/mobile/src/app/phone-sign-in.tsx`)
   is six fixed cells and its button stays off below six digits, so any other length would make sign-in impossible.
   Check it in console.twilio.com → Verify → Services → your service → General settings → Code length, on the
   service that staging and production use.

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
   they go in messaging settings).
4. **Permanent token** (`WhatsAppAccessToken`): Business settings → Users → **System users** → Add (Admin) →
   Assign assets: the app (full control) and the WhatsApp account → **Generate token** with
   `whatsapp_business_messaging` + `whatsapp_business_management`, expiry **Never**. (The temporary token on the API
   Setup page expires in 24 h — don't use it.)
5. `WhatsAppAppSecret`: App settings → Basic → **App secret** (used to verify `X-Hub-Signature-256` on webhooks).
6. `WhatsAppWebhookVerifyToken`: generate yourself (`openssl rand -hex 24`).
7. WhatsApp → Configuration → Webhook: Callback URL `{API}/notifications/webhooks/whatsapp`, Verify token = the value
   from step 6 → Verify and save → subscribe to **messages** (statuses arrive on it).
8. Message templates (WhatsApp Manager → Templates): every business-initiated message (reminders, OTP, invoices)
   needs an approved template in each language (en, ar). OTP must use the **Authentication** category with a
   copy-code button. Template names must match the ones the notifications service sends — TODO(verify) list them
   from `services/platform/notifications`.
9. Payment method on the WhatsApp account (conversation-based billing) — otherwise sends fail after the free tier.
10. Verify: console → Settings → Messaging → WhatsApp → send a test template to your number.

### Telegram (Academorix Assistant bot, ACA-2737) — `TelegramAssistantBotToken`, `TelegramAssistantWebhookSecret`
Owner step ACA-2759. Staging first, for the demo academy; production stays unset while `ai.channels.telegram` is off
(unset token = the webhook processes nothing; unset webhook secret = it refuses every request).
1. In Telegram, open @BotFather → `/newbot` → name "Academorix Assistant" and a username → copy the token →
   `TelegramAssistantBotToken` (Infisical only; never in a file, a chat or a command line that is logged).
2. `TelegramAssistantWebhookSecret`: generate yourself (`openssl rand -hex 32`; letters, digits, `_` and `-` only).
3. Register the webhook (Telegram calls `setWebhook`): URL `{API}/assistant/channels/telegram/webhook`,
   `secret_token` = the value from step 2, `allowed_updates` = `["message","callback_query"]`. Run it from a shell that
   reads both values from Infisical, so neither is typed or echoed.
4. Verify: message the bot from a phone; it answers with the sign-in link to link the chat (ACA-2718), and nothing else
   until the chat is linked and the academy's `ai.channels.telegram` is on.

### Assistant email (Academorix Assistant by email, ACA-2738) — configuration only, no new secret
Staging first; production stays empty while `ai.channels.email` is off. Code: `services/academorix/assistant/src/modules/ai_consent/functions/channels/
email.ts`, `email-rule.ts`; the hand-over in `services/platform/notifications/src/modules/notifications/actions/ses-webhook.action.ts`. Nothing is received
until both values of `email.assistantInbound` are set in `services/platform/service-kit/env-config.ts` (`EMAIL_ASSISTANT_INBOUND`, a
code change per environment, not a secret). The approval links use the existing `AssistantApprovalLinkKey`.
1. **Before anything:** open the SES console in `email.ses.region` and check that **email receiving** is offered there.
   The webhook trusts SNS topics of that region and `email.ses.accountId` only. If receiving is not offered there,
   stop and ask which region to use (the same data question as sending); never pick one silently.
2. Choose the address (for example `ai@<receiving domain>`) on a domain or subdomain used for nothing else, and add its
   MX record in Cloudflare: `inbound-smtp.<region>.amazonaws.com` (priority 10). Verify the domain in SES.
3. SNS: create a topic (for example `academorix-assistant-inbound`) in the same account and region, and an HTTPS
   subscription to `{API}/notifications/webhooks/ses` (the webhook confirms it itself once the config is deployed).
4. SES → Email receiving → a rule set (make it active) → a rule: recipient = the address; spam and virus scanning ON;
   one action only: **SNS**, the topic from step 3, encoding **UTF-8**. No S3 action: with SNS only, SES keeps no copy
   of the email (emails over 150 KB are not delivered to SNS and are dropped).
5. Set `EMAIL_ASSISTANT_INBOUND[<env>] = { address, topic }` (topic NAME only) and deploy. `email.ses.accountId` must
   already be set for that environment (the webhook answers 503 without it).
6. Verify: from a mailbox whose domain publishes DMARC (the assistant answers only mail that passes SPF, DKIM and
   DMARC), write to the address; the reply is the sign-in link to link the address (ACA-2718). Mail the 6-digit code
   back; then ask a question with the academy's `ai.channels.email` on.

### Apple Messages for Business (Academorix Assistant, ACA-2739) — `AppleMessagesWebhookSecret`
Owner step ACA-2757 first: choose the Apple-approved messaging service provider (MSP). Nothing here is set until then:
the code answers only through a fake provider (tests, previews), and production stays unset while `ai.channels.apple`
is off. Never use an unofficial iMessage relay. Code: `services/academorix/assistant/src/modules/ai_consent/functions/channels/apple.ts`, `apple-rule.ts`.
1. Register Academorix with Apple Business Register through the chosen MSP; name the MSP in
   `apps/academorix/docs/src/internal/policies/sub-processors.md` (row "Apple (Messages for Business) and the messaging service provider") and the
   DPIA R6 row before production.
2. A builder adds the MSP's live client in `apple.ts` (its credential a new `secret()` name read only through
   `readAppSecret()`) and maps its webhook payload onto `readAppleEvent`'s fields; confirm the MSP's signature scheme
   against `APPLE_SIGNATURE_HEADER` (HMAC-SHA256 of the raw body, `sha256=<hex>`).
3. `AppleMessagesWebhookSecret`: the MSP's webhook signing secret (or generate one, `openssl rand -hex 32`, where the
   MSP lets you set it) → Infisical only; never in a file, a chat or a command line that is logged.
4. In the MSP console, point the webhook at `{API}/assistant/channels/apple/webhook` (messages only).
5. Verify: from an iPhone, open the business chat and write; the reply is the sign-in link to link the chat
   (ACA-2718), and nothing else until it is linked and the academy's `ai.channels.apple` is on.

### Email — Resend: `ResendApiKey`, `ResendWebhookSecret`
1. resend.com → Domains → add `academorix.com` (or a subdomain like `mail.academorix.com`) → add the SPF, DKIM
   and return-path DNS records in Cloudflare → Verify. Add a DMARC record (`_dmarc`, start with `p=none; rua=…`); reports, Postmaster and BIMI: `email-deliverability.md`.
2. API Keys → Create (permission: Sending access, domain-restricted) → `ResendApiKey`.
3. Webhooks → Add endpoint `{API}/notifications/webhooks/resend`, events: delivered, bounced, complained,
   delivery_delayed → copy the **signing secret** → `ResendWebhookSecret` (set in staging and prod only).
4. Verify: sign-up / password-reset email to yourself; the delivery log in the console updates from the webhook.

### Email — Amazon SES (UAE sending): `SesAccessKeyId`, `SesSecretAccessKey`

Why: with SES in the UAE region, all email is sent from inside the UAE (owner decision 2026-11-14; the only
data leaving the UAE is card payments and AI processing). Resend stays the default in every environment until
you do the steps below and flip the switch. Code: `services/platform/notifications/src/modules/providers/services/ses.service.ts`,
`ses-webhook.ts`. **Before anything: open the SES console and check that your chosen region is in the region
list. This change assumes nothing about it.** `email.ses.region` defaults to `me-central-1`; if SES is not
offered there, stop and ask which region to use. Never pick one without deciding the data question.

1. **Verify the sending domain, with DKIM.** AWS console → region selector (top right: the chosen region) →
   **Amazon SES** → **Configuration** → **Identities** → **Create identity** → *Domain* → `academorix.com`
   (the From addresses are `notifications@academorix.com` for account mail and `notifications@mail.academorix.com` for academy mail: verify an identity for each, apps/academorix/docs/src/internal/runbooks/email-sending-domain.md) → tick **Easy DKIM** (RSA_2048_BIT) → **Create**.
   Add the three CNAME records it shows in Cloudflare (DNS only, not proxied). Optionally set a custom MAIL FROM
   domain (`bounce.academorix.com`, MX + SPF TXT). Wait until the identity says **Verified** and DKIM
   **Successful**. Keep the existing DMARC record (`email-deliverability.md`).
2. **Leave the sandbox.** SES → **Account dashboard** → **Request production access** → mail type
   *Transactional*, website `https://academorix.com`, describe: sign-in links, session reminders, invoices,
   opt-in marketing with one-click unsubscribe; bounces and complaints handled automatically. Until approved
   SES only sends to verified addresses.
3. **Configuration set + event destination (this is how bounces reach us).** SES → **Configuration** →
   **Configuration sets** → **Create set** → name `academorix-<staging|prod>` → open it → **Event destinations**
   → **Add destination** → events **Delivery, Bounce, Complaint** (and, for the marketing results, **Open** and **Click**: the webhook maps them to *opened* / *clicked* like Resend's) → destination **Amazon SNS** → create a topic
   `academorix-ses-events-<env>` (Standard) in the same region. Note the **account id** (12 digits).
4. **SNS topic.** SNS console (same region) → **Topics** → the topic → **Edit** → set **Signature version** to **2**
   (SHA256) → Save. **Create subscription** → protocol **HTTPS** → endpoint `{API}/notifications/webhooks/ses`
   (staging `https://staging.api.academorix.com/...`, prod `https://api.academorix.com/...`; the deployed
   build must contain this endpoint first). The webhook confirms the subscription itself — but only after
   `email.ses.accountId` is set (step 7); until then it answers 503 and SNS retries. Status turns **Confirmed**.
5. **Least-privilege IAM user.** IAM → **Policies** → **Create policy** → JSON:
   `{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"ses:SendEmail","Resource":["arn:aws:ses:<region>:<account-id>:identity/academorix.com","arn:aws:ses:<region>:<account-id>:configuration-set/academorix-<env>"]}]}`
   → name `academorix-ses-send-<env>`. IAM → **Users** → **Create user** `academorix-ses-<env>` (no console
   access) → attach that policy → **Security credentials** → **Create access key** → *Application running
   outside AWS* → copy both values once. (If you send from an address like `x@academorix.com`, SES also
   checks the address identity; the domain identity covers it.)
6. **Secrets.** Encore refuses to provision an environment while a declared secret has no value, so **create
   both in every environment (`dev`, `staging`, `prod`, and the AWS ones) before the deploy of this change**.
   Infisical → project `academorix-legacy` → environment → `/services/backend` → `SesAccessKeyId`,
   `SesSecretAccessKey`. Until you do step 5, set each to the word `off` (the code treats `off` and an empty
   value as "SES off"; the sync skips empty values, so use `off`). Then sync:
   `pnpm academorix secrets sync-to-encore staging env=staging-aws SesAccessKeyId SesSecretAccessKey`
   (production: `prod env=production-aws`; the argument shapes are in `cloudflare-stream-setup.md` section 5).
7. **The switch (the only one).** In `services/platform/service-kit/env-config.ts` each of these has ONE line per Encore
   environment name, so the AWS environments move on their own, apart from Encore Cloud's `staging` /
   `production` (dev and previews follow `staging`). Per environment, set:
   - `EMAIL_PROVIDER` → `"ses"` (default `"resend"`);
   - `EMAIL_SES_CONFIGURATION_SET` → `academorix-<env>` (default `""`);
   - `EMAIL_SES_ACCOUNT_ID` → the 12-digit account id (default `""` = the webhook answers 503);
   - `EMAIL_SES_TOPIC` → the topic name `academorix-ses-events-<env>` (default `""` = any topic of the account;
     set it, so no other topic of the account can talk to the webhook).
   The lines, one per environment: `staging-aws`, `production-aws`, `staging` (Encore Cloud), `production`
   (Encore Cloud). Local and test always stay on Resend with nothing set. `EMAIL_SES_REGION` is the region.
   Deploy.
   Do staging first. The SNS subscription confirms on its own once the deploy is live (SNS → resend the
   confirmation if it was refused earlier).
8. **Test send.** Console → Settings → Branding → email → **Send test** (to a verified address while in the
   sandbox), and a sign-in email to yourself. Check: it arrives with the academy name as sender; the reply
   goes to the academy's reply-to; a marketing mail shows the unsubscribe button in Gmail; the delivery log
   moves to *delivered* (the SNS event). Bounce test: send to `bounce@simulator.amazonses.com`, it must show
   *bounced*, and `complaint@simulator.amazonses.com` must suppress the address for marketing.
9. **Roll back to Resend.** Set that environment's `EMAIL_PROVIDER` line back to `"resend"` and deploy. The
   Resend secrets and webhook stay in place the whole time, so nothing else changes. Mail that failed on SES
   in the meantime is retried by the delivery log on the normal policy through whichever provider is configured.

Behaviour to know: no automatic fallback — with `ses`, a send SES refuses (identity not verified, region
without SES, key refused, sandbox) is a failed delivery with a code `ses:<CODE>:<aws error>` and an error in
the logs, never a send through Resend (which is outside the UAE). SES has no idempotency key, so a retry after a
lost answer can send a message twice. Static keys are what this change uses. The Encore runtime role (AWS
environments, `me-central-1`) could sign instead of keys: add `ses:SendEmail` on the identity to the role the
backend task runs as and read its credentials from the task role; that needs a code change in `ses.ts` (no key
is read then), so for now the two secrets are the supported way. Rotate keys every 90 days: create the second
key, sync, test, delete the old one.

**Sentences for the owner and a lawyer once SES is live** (not changed in this work): the public website's
privacy policy, terms and sub-processor table where they name **Resend** as the email processor and say where
it processes email (replace or add: Amazon Web Services EMEA SARL, Amazon SES in the UAE region, subject to
the region check at the top of the section); any sentence claiming email is "sent through" a US provider; the statement of
what leaves the UAE (after SES: card payments and AI processing only; Resend remains named while it is a
fallback by configuration); the retention wording for delivery and bounce data (AWS keeps SES account-level
suppression-list entries until removed); the AWS DPA / data-processing terms reference.

## Sandbox academies — Stripe test mode: `StripeTestSecretKey`, `StripeTestWebhookSecret`, `StripeTestConnectWebhookSecret`
A sandbox academy (row 20.28) takes payments against Stripe **test mode in every environment, production included**.
Set a **test** secret key (`sk_test_` / `rk_test_`; a live key is refused) as `StripeTestSecretKey`, and add two
**test-mode** webhook endpoints (`{API}/webhooks/stripe`, `{API}/webhooks/stripe/connect`) whose signing secrets are
`StripeTestWebhookSecret` / `StripeTestConnectWebhookSecret`. A test-signed event only acts for a sandbox academy.

## Payments — Stripe: `StripeSecretKey`, `StripeWebhookSecret`, `StripeConnectWebhookSecret`, `StripeConnectClientId`, `StripeBillingWebhookSecret`
Staging uses **test mode** keys, prod **live mode** keys — never mix.
1. dashboard.stripe.com → Developers → API keys → **Secret key** (prefer a **restricted key** with only the
   resources the services use) → `StripeSecretKey`.
2. Connect → enable Connect (platform profile; funds flow: sellers collect directly — direct charges + `application_fee_amount`; onboarding hosted by Stripe; sellers use the full Stripe Dashboard; Stripe owns loss liability; the account pays Stripe's fees — ADR 0006); confirm country
   support for the academies' countries (UAE/KSA/Bahrain) — BACKLOG decision.
2b. "I already have a Stripe account" (#19): Settings → Connect → OAuth → enable **OAuth for Standard accounts**, add the
   redirect URIs `{CONSOLE}/settings/pay` and `{CONSOLE}/onboarding/academy` (every console host), copy the **client ID** (`ca_…`) → `StripeConnectClientId`.
3. Developers → Webhooks → three endpoints, each gives its own signing secret:
   - `{API}/webhooks/stripe` — account events (payment_intent.*, charge.*, refund.*) → `StripeWebhookSecret`
   - `{API}/webhooks/stripe/connect` — **"Listen to events on Connected accounts"** → `StripeConnectWebhookSecret`
   - `{API}/webhooks/stripe/billing` — Figentra billing the academy (customer.subscription.*, invoice.*) →
     `StripeBillingWebhookSecret` (staging + prod only). Also subscribe it to `checkout.session.completed`,
     `payment_method.attached` and `customer.updated` (the billing-country guard, row 20.17).
   The exact event lists are in `services/pay/commerce/src/modules/commerce/actions/webhook.action.ts` and `services/platform/tenancy/src/modules/billing/actions/billing.action.ts`.
4. Verify: `stripe trigger payment_intent.succeeded` against staging (Stripe CLI), and a test checkout with card
   `4242 4242 4242 4242`.

### Radar rule for regional price books (owner step, row 20.17)
Academorix stamps `price_book` (`high` | `low`) and `billing_country` as metadata on the Stripe Customer and the
Subscription (Checkout takes `payment_intent_data` in payment mode only, so the invoice PaymentIntent does not carry
it). A mismatching card is also moved to the higher book by the billing webhook; this rule is the second net.
1. Stripe Dashboard → Radar → Lists → **Add list**: name `low_tier_countries`, type Country, values `EG`, `MA`, `TN`, `DZ`, `IQ`, `PK`
   (the countries mapped to the `low` book in `PRICE_BOOK_MARKETS`, `packages/academorix/domain/src/core/billing/price-books.ts`;
   keep the list in step with it).
2. Radar → Rules → **Add rule** (block):
   `Block if ::price_book:: = 'low' and :card_country: not in @low_tier_countries`
3. Custom rules need **Radar for Fraud Teams**. Test mode first; confirm a `low`-book subscription with an AE card
   is blocked or moved, an AE academy on `high` is untouched.

## Sign-in providers (Better Auth, callback base `{API}/auth/callback/<provider>`)

### Google — `GoogleClientSecret` (+ client id in config)
console.cloud.google.com → APIs & Services → OAuth consent screen (External, app name, logo, privacy/terms URLs,
authorised domain `academorix.com`; publish to Production — verification needed for sensitive scopes) →
Credentials → OAuth client ID → **Web application** → redirect URIs
`https://staging.api.academorix.com/auth/callback/google` and `https://api.academorix.com/auth/callback/google`.
Mobile native sign-in also needs **iOS** and **Android** client IDs (bundle id / package + SHA-1 of the Play
app-signing key — see the mobile runbook).

### Apple — `AppleSignInPrivateKey`, `AppleSignInKeyId`, `AppleTeamId` (fallback `AppleClientSecret`)
developer.apple.com → Identifiers → **Services ID** (web sign-in) → enable Sign in with Apple → domains
`api.academorix.com`, `staging.api.academorix.com`, return URLs `{API}/auth/callback/apple`. Keys → create a
**Sign in with Apple key** (.p8, download once — store it in Infisical, not a file in the repo). Set its PEM contents
as `AppleSignInPrivateKey`, its key id as `AppleSignInKeyId` and the team id as `AppleTeamId`: identity then mints the
client-secret JWT itself (`services/id/identity/src/modules/identity/functions/apple-client-secret.function.ts`, 150-day expiry, re-minted on every
deploy), so nothing expires by hand. A hand-made `AppleClientSecret` JWT (max 6 months) is used only while those three
are unset. Required by App Review whenever Google sign-in is offered on iOS.

### Microsoft — `MicrosoftClientSecret`, `MicrosoftCalendarClientSecret`
portal.azure.com → Microsoft Entra ID → App registrations → New (accounts in any org + personal) → redirect
`{API}/auth/callback/microsoft` → Certificates & secrets → New client secret (**expires — max 24 months**,
reminder). A second registration (or the same app with Calendars.ReadWrite) for calendar sync, redirect
`{API}/integrations/calendar/microsoft/callback`.
Neither Microsoft secret was set in staging on 2026-10-14 (check with the doctor).

### Google Calendar — `GoogleCalendarClientSecret`
Same Google project → enable **Google Calendar API** → OAuth client (Web) with redirect
`{API}/integrations/calendar/google/callback`; add the calendar scope to the consent screen (sensitive scope →
Google verification before going beyond 100 test users).

## Other integrations

| Name | Where to get it | Callback / webhook | Notes |
| --- | --- | --- | --- |
| `FootbarClientSecret` | Footbar partner portal (OAuth app) | redirect `{API}/integrations/footbar/callback`; webhook `{API}/integrations/footbar/webhook?token=<FootbarWebhookPathToken>` (query, never the path: trace leak f2; the old path form ends 2026-12-15) | guardian consent required before connecting |
| `CloudflareStream` | Cloudflare dashboard → Stream (API token with Stream: Edit, a signing key, the customer code); built by `packages/academorix/cli/src/core/scripts/secrets/cloudflare-stream-setup.sh` | none; clips upload straight to Cloudflare and playback is signed by the backend | community video (spec 055, ADR 0034). Empty or `off` = video off. Must exist in every environment before the community code deploys. Owner checklist, sync commands and the real-account smoke test: `apps/academorix/docs/src/internal/runbooks/cloudflare-stream-setup.md` |
| Buffer API key (per academy, **not** an Encore secret) | the academy's own Buffer account → publish.buffer.com/settings/api → API key | none; `POST https://api.buffer.com` (GraphQL) | community sharing to social channels (spec 055 CD-22). Each academy's owner or admin pastes its own key in Console → Settings → Privacy → Community (`community.externalPublishing.buffer.token`, write-only settings secret sealed under the academy data key; never returned, logged or audited). Off unless `community.externalPublishing` is on. Text only. Local development and tests use the fake publisher and never reach Buffer |
| `UaePassClientId` / `UaePassClientSecret` | UAE PASS onboarding team — staging pair after the SPA (16.1), production pair after the Go-Live form (16.8) | redirect `{API}/auth/oauth2/callback/uaepass` | staging pair in `--env staging` only, production pair in `--type production` only; either unset = provider off. Checklist: `apps/academorix/docs/src/internal/integrations/uae-pass-onboarding.md` §5 |
| `AnthropicApiKey` | the Anthropic console, one key per environment — see [Academorix AI providers](#academorix-ai-providers--anthropicapikey-bedrockapikey) | — | Academorix AI on the Claude API (launch provider); empty = provider off. Setting the key turns nothing on: the platform switch `ai.engine` is on by default in staging and off in production (until the AI addendum is signed); an operator turns it on in production in the operator app → Flags → `ai.engine` (global override, reason required, audited) |
| `BedrockApiKey` | a Bedrock long-term API key, eu-north-1 — see [Academorix AI providers](#academorix-ai-providers--anthropicapikey-bedrockapikey) | — | Academorix AI on Amazon Bedrock (Z.ai GLM-5 only); empty = provider off; also gated by `ai.engine` and `ai.provider.bedrock` |
| `ExpoAccessToken` | expo.dev → Account → Access tokens (robot user preferred) | — | server-side push via Expo |
| `WebPushVapidPrivateKey` | generate locally: `npx web-push generate-vapid-keys` — the **private** key goes here; the **public** key goes in the console build as `VITE_WEB_PUSH_PUBLIC_KEY` (not secret; set it as a GitHub Environment secret of that name per environment, read by `frontends.yml`) | — | browser push to the console PWA (row 11.17); unset = web devices skipped, Expo unaffected. Rotating it invalidates every browser subscription |
| `ScanAwsAccessKeyId` / `ScanAwsSecretAccessKey` | AWS IAM user with only the file-scanning permissions | — | staging + prod only; prefer short-lived credentials later |
| `VideoBucketAwsAccessKeyId` / `VideoBucketAwsSecretAccessKey` | History (superseded by ADR 0073: video is stored in the Qatar (Doha) GCS store, which needs no key): an AWS IAM user limited to the private video bucket in me-central-1 (`apps/academorix/docs/src/internal/runbooks/video-storage.md`) | — | match video storage (`video.storage.provider` = `s3`); unset = the real video bucket refuses every call. Not read until the owner has signed the video privacy assessment and an operator set `video.privacy.assessmentSigned`; not deployed or set by any lane |
| `OcrAwsAccessKeyId` / `OcrAwsSecretAccessKey` | AWS IAM user (eu-west-1) allowed only `textract:AnalyzeID`, `textract:AnalyzeExpense`, `textract:AnalyzeDocument` | — | document scanning (row 12.13, ADR 0024); unset = scans fail "not configured"; staging + prod only |
| `ChatwootIdentityValidationToken` | Chatwoot (`support.academorix.com`) → Settings → Inboxes → website inbox → Configuration → Identity validation (HMAC token) | — | signs the Chatwoot `identifier_hash`; empty = no Chatwoot widget. Used only while `support.chat.provider` is `chatwoot` (`apps/academorix/docs/src/internal/runbooks/ops-integrations-uae.md`) |
| `TwentyApiKey` / `TwentyBaseUrl` | Twenty (`crm.academorix.com`) → Settings → APIs & Webhooks → API key; the base URL is `https://crm.academorix.com` | — | website leads → Twenty (marketing `crm-twenty.ts`); either empty = nothing stored or sent. Also needs the flag `marketing.crm.twenty`. `--live` check reads one person |
| `SentryDsn` | not read by any service (the backend has no error-reporting SDK) | — | the apps' DSNs are build values (`EXPO_PUBLIC_SENTRY_DSN`, `VITE_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`), pointed at GlitchTip by `apps/academorix/docs/src/internal/runbooks/glitchtip-errors.md` |
| `CloudflareCustomHostnameToken` | Cloudflare → My Profile → API Tokens → custom token: Zone → **SSL and Certificates: Edit** + **Custom Hostnames: Edit** on the `academorix.com` zone only | — | **not set anywhere yet**; arrives with the settings lane (academy custom domains) |
| `SHOPIFY_API_KEY` (Worker secret, **not** an Encore secret) | Shopify Partner dashboard → the app "Academorix" → Settings → Credentials → Client ID; store it in Infisical `/apps/shopify-app` (env `staging` or `prod`) | none | the Shopify embedded app Worker `academorix-shopify-app` (`packages/integrations/shopify/academorix-app`) puts it in the page (`shopify-api-key`) and checks it as the session token's audience; `pnpm academorix secrets sync-shopify-app <staging\|prod>` copies it to the Worker; unset: the Worker answers 503 and names it |
| `SHOPIFY_API_SECRET` (Worker secret, **not** an Encore secret) | same page → Client secret; Infisical `/apps/shopify-app`, same sync script | none | signs and verifies session tokens (HS256) and the privacy and `app/uninstalled` webhooks (HMAC SHA-256); never in the page, a log or a file; rotate in the Partner dashboard, then Infisical, then the sync script; unset: 503 |

## Secrets read by one service

Names the sections above do not cover. Each is declared by the service named; an unset value switches that feature
off unless the row says otherwise. Values come from the provider named, are kept in Infisical (`/services/backend`)
and reach Encore through `sync-to-encore.sh`, as for every secret here.

| Name | Service | Needed | What it is, and what unset does |
| --- | --- | --- | --- |
| `DiditApiKey` | verification | before KYC goes live | Didit API key: creates verification sessions (row 17.4) |
| `DiditWebhookSecret` | verification | before KYC goes live | verifies Didit's signed webhook; unset = every webhook answers 401 |
| `DiditKycWorkflowId` | verification | before KYC goes live | the Didit workflow id (Didit Console → Workflows) that runs the KYC checks |
| `DiditKybWorkflowId` | verification | before KYB goes live | the Didit Business Verification (KYB) workflow id |
| `AppleWalletPassTypeId`, `AppleWalletTeamId` | wallet | optional (Apple Wallet) | the Pass Type ID (`pass.…`) and the Apple team that owns it (row 2.21) |
| `AppleWalletCertificate`, `AppleWalletPrivateKey`, `AppleWalletWwdrCertificate` | wallet | optional (Apple Wallet) | PEMs that sign each .pkpass (the Pass Type ID certificate, its private key, Apple's WWDR intermediate); any of the five Apple names unset = no Apple pass offered |
| `GoogleWalletIssuerId`, `GoogleWalletServiceAccountEmail`, `GoogleWalletPrivateKey` | wallet | optional (Google Wallet) | signs the "Add to Google Wallet" JWT; any unset = no Google link (the QR token still works at the desk) |
| `SlackOpsWebhook` | support | optional (ops) | Slack incoming-webhook URL for tenant lifecycle posts (sign-up, plan change, suspension, dispute, failed payout; ids only, row 20.41); unset = no posts |
| `AppStoreConnectApiKey` | support | optional (ops) | Ops → Releases "Live now" for iOS (ACA-2433): JSON `{ "issuerId", "keyId", "privateKey" }` of an App Store Connect team key (role Developer or narrower); read server-side only; unset = "not connected" |
| `PlayServiceAccountKey` | support | optional (ops) | Ops → Releases "Live now" for Android (ACA-2433): the Google service account JSON key, invited in Play Console with "View app information" only; unset = "not connected" |
| `CloudflareWorkersReadToken` | support | optional (ops) | Ops → Releases "Live now" for the web (ACA-2433): a Cloudflare token with Account → Workers Scripts → Read on the Academorix account; unset = "not connected". `ExpoAccessToken` (already set for push) also feeds the EAS Update block |
| `TwilioVerifyServiceSid` | identity | optional (phone sign-in) | Twilio Verify service for phone sign-in and verification codes; it reuses `TwilioAccountSid` and `TwilioAuthToken`; any of the three empty = phone sign-in off |
| `SsoSecretKeyring` | identity | outside local / test | keyring that seals an SSO connection's OIDC client secret (sign-in by realm); never returned or logged |
| `WebhookSecretKeyring` | webhooks | outside local / test | keyring that seals each outgoing webhook endpoint's signing secret at rest |
| `VideoWorkerCallbackSecret` | video-analysis | optional (`batch` runner) | 32 random bytes (`openssl rand -base64 32`); per-job worker keys are derived from it; empty = the `batch` runner is unavailable (fail closed); ADR 0045 |
| `MetaConversionsApiToken`, `Ga4MeasurementProtocolSecret` | marketing | optional (ad conversions) | server-side sign-up conversions to Meta CAPI and GA4 (row 20.16); a missing one = that provider off |
| `MetaAdsAppSecret` | marketing | optional (Meta ad-account connector) | the secret of the Meta app "Academorix Ads" (Marketing API: `ads_management`, `ads_read`, `business_management`, `pages_show_list`, `pages_manage_ads`; redirect `{API}/integrations/meta-ads/callback`) that lets an academy connect its own ad account for Boost (ACA-1521). The app's public id goes in `services/platform/service-kit/env-config.ts` `META_ADS_APP_ID`. Set by the owner only, Infisical `/services/backend` first; with `MetaAdsTokenEncryptionKey` above. Unset or no app id = connect answers "isn't set up here yet", whatever the Ops switch says |
| `GoogleAdsDeveloperToken`, `GoogleAdsOAuthClientSecret`, `GoogleAdsRefreshToken` | marketing | optional (ad conversions) | Google Ads offline conversions; any missing = Google Ads off; ids are in `env-config` `adConversions` |

## Academorix AI providers — `AnthropicApiKey`, `BedrockApiKey`

Owner decision 2026-11-12: exactly two providers. The Claude API through the plain Vercel AI SDK
(`@ai-sdk/anthropic`, no AI Gateway), and Z.ai GLM-5 (`zai.glm-5`) on Amazon Bedrock in eu-north-1
through the Converse API (`@ai-sdk/amazon-bedrock`, the key sent as the bearer token). The backend
reads both only through `readAppSecret()` (`services/platform/ai/src/modules/ai/services/config.service.ts`). **An empty value
means that provider is off**: calls answer "not configured" and Settings → AI names the secret.

**Where the values come from**

- `AnthropicApiKey`: console.anthropic.com → **API keys** → *Create key*, **one key per
  environment**, named `academorix-dev`, `academorix-staging` and `academorix-prod`. Then
  console.anthropic.com → **Billing** → top up credits (the org ran out on 2026-10-13; with no
  credit every call fails and Settings → AI says "no credit left").
- `BedrockApiKey`: a Bedrock **long-term API key** on a dedicated IAM user `academorix-bedrock` in
  AWS account `393764321955`, allowed only to call `zai.glm-5` in `eu-north-1`: `bedrock:InvokeModel`
  (what Converse uses) and `bedrock:InvokeModelWithResponseStream` (what ConverseStream, the
  streamed path, uses) on `arn:aws:bedrock:eu-north-1::foundation-model/zai.glm-5`, plus
  `bedrock:CallWithBearerToken` with `bedrock:bearerTokenType` = `LONG_TERM` (what lets an API key
  be used at all; AWS: docs.aws.amazon.com/bedrock/latest/userguide/api-keys-permissions.html).
  Nothing else. AWS console → Region **Europe (Stockholm) eu-north-1** → Amazon Bedrock →
  **Model catalog** → *Z.ai GLM-5* → request or confirm access and accept the end-user licence if
  asked (Apache-2.0, <https://github.com/zai-org/GLM-5/blob/main/LICENSE>) → Amazon Bedrock →
  **API keys** → *Generate long-term API key* for `academorix-bedrock`, expiry **90 days**. Write
  the expiry date in the Infisical comment for the key; rotate before it.

**Where they are stored:** Infisical, project `academorix-legacy`, folder `/services/backend`,
environments `dev`, `staging` and `prod` — the exact names above, one value per environment.

**How they reach Encore:** the owner runs `packages/academorix/cli/src/core/scripts/secrets/sync-to-encore.sh <env> ...` (per
the project secrets standard; see the top of this runbook). No `encore secret set` by hand.

**Switching providers (operator flags, global, read per call — no deploy):**

| Flag | Default | What it does |
| --- | --- | --- |
| `ai.provider.bedrock` | off | Bedrock allowed at all. Off: Bedrock is hidden and refused everywhere |
| `ai.provider.default` | `anthropic` | The provider for academies on "Platform default" (`anthropic` \| `bedrock`; `bedrock` only while the flag above is on) |
| `ai.provider.byCapability` | empty | JSON of capability → provider, e.g. `{"assistant.web":"anthropic"}`; beats the academy's choice |
| `ai.model.deep` | `moonshotai.kimi-k2.5` | Deep tier (planning): Kimi K2.5 or GLM-5 only (ACA-2616) |
| `ai.model.main` | `zai.glm-5` | Main tier (chat, help): GLM-5, MiniMax M2.5 or Kimi K2.5 only; replaces `ai.bedrock.model` |
| `ai.model.fast` | `zai.glm-4.7-flash` | Fast tier (summaries, labels): GLM-4.7 Flash, or gpt-oss-20b once it has a price; replaces `ai.bedrock.smallModel` |
| `ai.bedrock.region` | `eu-north-1` | Locked: anything else is refused |
| `ai.engine` | on | The kill switch for both providers |

To move the platform to Bedrock: set `BedrockApiKey`, sync it, turn `ai.provider.bedrock` on, then
set `ai.provider.default` to `bedrock`. Back: set it to `anthropic` (or turn `ai.provider.bedrock`
off). Web search, image understanding and prompt caching are the Claude API's only.

**Check a key works (the owner, by hand, never CI):** after `pnpm install`,

```bash
infisical run --env=dev --path=/services/backend -- pnpm --filter @academorix/backend ai:live -- --provider anthropic
infisical run --env=dev --path=/services/backend -- pnpm --filter @academorix/backend ai:live -- --provider bedrock
```

It runs one plain question, one tool-using question and the safeguarding eval cases against the
real provider, and prints only pass / fail and token counts. It refuses to run without the key, in
CI or under a test runner. In a deployed environment, a Platform Operator can also use
`POST /ai/operator/check-models` (Settings → AI then shows "Ready" or what is wrong).

## Gaps to close

Open work: `cbc6fc6270:docs/history/REMAINING-TASKS.md` rows 18.15 (missing staging / prod values, expiry reminders, verify bulk-set
values), 18.3 (provider ids and secrets) and 0.3 (deploy), and the owner step below.

### Owner step: delete the declined support chat's secret values (ACA-2884)

The owner declined Intercom on 23 Nov 2026 and support runs on Zoho Desk. No code declares or reads these two
secrets any more (ACA-2884 removed the declaration, the manifest entry and the sentinel name), so only their stored
values are left. Delete each value in every environment that has one, in Encore Cloud and in Infisical
(`/services/backend`): `IntercomIdentitySecret` (dev, staging, production) and `IntercomToken` (the duplicate set on
2026-10-13). Nothing reads either name, so the deletion changes no behaviour. This section is removed once the owner
has run it.

## Automated checks (row 15.39)

- **Per-environment doctor:** `pnpm academorix secrets doctor --type development --env staging` compares the
  declared `secret("…")` names with `encore secret list` (names and set marks only) and exits 1 on any declared secret
  without a value there; it also lists stored names no service declares.
- **Provider smoke test:** after each staging rollout, `backend.yml` runs `packages/academorix/cli/src/core/scripts/deploy/provider-smoke.script.mjs`: the API
  answers, and every sign-in provider in the `SMOKE_PROVIDERS` repo variable (e.g. `google,apple`) is enabled.
- **Apple client secret:** minted in code from the .p8 key (see Apple above).
