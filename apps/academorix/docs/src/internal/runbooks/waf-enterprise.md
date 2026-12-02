# WAF on Enterprise (ACA-2981)

The owner moved `academorix.com`, `academorix.online` and `academorix.site` to the Cloudflare Enterprise plan
(startup programme, no charge). This runbook turns on what Enterprise brings, as code from
`infra/cloudflare/` (its `README.md` explains each wave):

| Wave | What | Code | Ships as |
| --- | --- | --- | --- |
| f6 | Cloudflare Managed Ruleset + OWASP Core Ruleset on every zone; the webhook skip | `infra/cloudflare/waf/waf.json`, `waf.mjs` | `log` on all three zones |
| f2 | Rate limits on sign-in, sign-up, password reset, codes (OTP), the magic link, the OAuth endpoints and the public AI; bot rules (the Bot Management score on sign-up is off: not entitled) | `infra/cloudflare/edge-guard/edge-guard.json`, `edge-guard.mjs` | `log` in all three environments |
| f4 | Page Shield new-script alerts to security@ | `infra/cloudflare/page-shield/page-shield.json`, `page-shield.mjs` | `on` (monitoring per zone unchanged: `academorix.com` off) |
| f1 | The two Turnstile widgets adopted into Terraform | `infra/cloudflare/imports.tf` | an import block, used at the first plan |
| f5 | The break-glass Access application for the Ops hosts (named people, One-time PIN, 1h, a reason at each sign-in) | `infra/cloudflare/access/` (`envs/academorix-production.tfvars.json`, `ops-break-glass`) | `off` (an apply makes nothing) |

Box agents write this code and never apply it. **The CTO applies it after it lands**, staging first. Nothing is
refused at the edge until the 24-hour switch below.

## Before you start

- Each zone shows **Enterprise** in the dashboard (Overview > plan). Every `--diff` and `--apply` refuses any
  other plan before it writes.
- Tokens (Cloudflare > My Profile > API Tokens > Create Custom Token; from the CTO's own vault, never a file;
  revoke each after the apply):

| Job | Permissions | Resources |
| --- | --- | --- |
| f6 + f2 (one sitting) | Zone > Zone WAF > Edit, Zone > Zone > Read | the three zones only |
| f4 alerts | Account > Notifications > Edit | the Academorix account only |
| f1 import | Account > Turnstile > Edit | the Academorix account only |

- The API host on `academorix.com` must be proxied for any API rule to match there. Today `api.academorix.com`
  and `staging.api.academorix.com` are DNS-only CNAMEs to Encore, so on that zone the webhook skip and the API
  rate limits see nothing until the owner-approved DNS step 1 of [api-waf.md](./api-waf.md) is done (a DNS token,
  not this one). **The owner decided on 2 Dec 2026 that this waits until after the AWS move**: apply the rules
  anyway (they record nothing there until then). `api.academorix.online` is proxied: everything there works at once.

## 1. Import (no change to anything)

**Turnstile widgets into Terraform** (item 6): run the commands under "Import the two widgets made in the
dashboard" in `infra/cloudflare/README.md` (the f1 token; staging, then production). The import block
(`infra/cloudflare/imports.tf`) takes each widget's PUBLIC site key from `-var turnstile_import_site_key=…` (the
README's table), so no key is written in a Terraform file. Each plan must say `1 to import, 0 to add, 0 to
destroy`. A "must be replaced" line means new keys: stop. Later plans leave the variable out.

**The zones' rules (the WAF's import).** The rule phases are written by scripts that keep every rule they do
not own, so the import is a read: `--diff` lists the rules already in each phase ("others kept") and exactly
what the first apply adds. Run it before each apply and keep the output with the change:

```bash
export CLOUDFLARE_API_TOKEN=…            # the f6 + f2 token
for z in academorix.online academorix.site academorix.com; do node infra/cloudflare/waf/waf.mjs "$z" --diff; done
for e in staging-aws staging prod; do node infra/cloudflare/edge-guard/edge-guard.mjs "$e" --diff; done
```

The diff must list only `academorix-waf--…` and `academorix-edge-guard--…` refs as added; "others kept" equals
the rules already there (the row 7.7 API WAF, anything made in the dashboard). A `-` line for a ref we never
wrote, or a plan error, means stop.

## 2. Apply in `log` (records only)

```bash
node infra/cloudflare/waf/waf.mjs academorix.online --apply
node infra/cloudflare/edge-guard/edge-guard.mjs staging-aws --apply
node infra/cloudflare/waf/waf.mjs academorix.site --apply
node infra/cloudflare/waf/waf.mjs academorix.com --apply
node infra/cloudflare/edge-guard/edge-guard.mjs staging --apply
node infra/cloudflare/edge-guard/edge-guard.mjs prod --apply
export CLOUDFLARE_API_TOKEN=…   # now the f4 alerts token
export CLOUDFLARE_ACCOUNT_ID=…  # the Academorix account id
node infra/cloudflare/page-shield/page-shield.mjs --diff --part alerts
node infra/cloudflare/page-shield/page-shield.mjs --apply --part alerts
```

`academorix.com` carries production. Its rules are applied in `log`, which refuses nothing; that is the shipped
state, and the switch to `block` / `enforce` below goes through the production approval.

The sign-up bot score ships off: `botScore.enabled` is `false` in `edge-guard.json` because the zones have
Enterprise without the Bot Management entitlement (CTO, 2 Dec 2026, checked via the API), and Cloudflare refuses
`cf.bot_management.score` there. No `bot-score` rule is written. Sign-up is covered by Turnstile (setting
`security.turnstile.enforce`) and the `rl-sign-up` rate limit.

Re-run each `--diff`: every phase must say `add 0, change 0, remove 0`.

## 3. The 24 hours of `log`: what to check

Security > Events, the last 24 hours, per zone. Filter by rule (the `ref` or the description) and by path.

**Webhooks (must show only the skip, never a managed or rate-limit match):** filter `academorix-waf--<key>--skip-webhooks`.
Each provider's path must show `skip` events and no event from `cloudflare-managed`, `owasp` or any rate limit:

| Provider | Path | Also check |
| --- | --- | --- |
| Stripe | `/webhooks/stripe`, `/webhooks/stripe/connect`, `/webhooks/stripe/billing` | Stripe > Developers > Webhooks: no failed deliveries |
| Resend | `/notifications/webhooks/resend` | Resend > Webhooks: no failures |
| Footbar | `/integrations/footbar/webhook/<token>` | the wearables webhook log |
| Twilio / Unifonic | `/notifications/webhooks/sms/twilio/…`, `/notifications/webhooks/sms/unifonic/…` | the providers' delivery-receipt logs |
| WhatsApp | `/notifications/webhooks/whatsapp` (GET check, POST) | Meta > WhatsApp > Configuration: webhook healthy |
| Telegram | `/assistant/channels/telegram/webhook` | `getWebhookInfo`: no `last_error_message` |
| Apple Messages | `/assistant/channels/apple/webhook` | the MSP's delivery log |

A managed or OWASP event on a webhook path means the skip did not match (a host or a path differs): fix
`waf.json` in a pull request, never the dashboard.

**Auth endpoints (sign-in, OTP, magic link, OAuth):** filter `academorix-edge-guard--<env>--rl-` and
`academorix-edge-guard--<env>--bot-`.

- `rl-sign-in` (`/auth/sign-in/{email,magic-link,phone-number,email-otp}`, `/auth/magic-link/verify`, two-factor,
  passkeys), `rl-otp` (`/auth/email-otp/send-verification-otp`, `/auth/phone-number/{send-otp,verify}`,
  `/auth/two-factor/send-otp`, `/identity/me/step-up/code`), `rl-sign-up`, `rl-password-reset`: no event from a
  real person (a club's shared address, the console, the mobile app, the desktop app). Events from one address
  far above the limit are floods: that is the rule working.
- `rl-oauth` (`/oauth/{token,register,revoke}` on `auth.`): no event from the AI apps' servers (ChatGPT, Claude).
  If one shows, raise `groups.oauth.requests`.
- `bot-verified`, `bot-no-user-agent`: no event from our own apps.
- `bot-score`: not written while `botScore.enabled` is `false` (no Bot Management entitlement). If it is ever
  turned on (sign-up only): the console's, the mobile app's and the desktop app's sign-ups; if a real client
  scores below 30, lower `botScore.below` (to 2, "automated" only) before `enforce`.

**Managed rules on real traffic:** filter `academorix-waf--<key>--cloudflare-managed` and `--owasp`, grouped by
path. Expect matches from scanners. A match on a real request (the console's API calls with rich text, the website
builder, a file upload) is a false positive: add a skip for that rule id on that path to `waf.json` (a reviewed
change), or raise `owasp.scoreThreshold` to 60, before `block`.

**Page Shield:** the first `new-resources` digest arrives at security@ (only `academorix.online` is monitored).

**Everything still green:** the Better Stack monitors, the box browser checks of sign-in and sign-up.

## 4. The switch from `log` to `block` (after 24 clean hours)

A pull request that changes these lines (and the pinned tests with them), then the same apply commands:

| What | File | Line | From | To |
| --- | --- | --- | --- | --- |
| Managed + OWASP, per zone | `infra/cloudflare/waf/waf.json` | `zones."<zone>".mode` | `"log"` | `"block"` |
| Rate limits + bot rules, per environment | `infra/cloudflare/edge-guard/edge-guard.json` | `modes.<env>` | `"log"` | `"enforce"` |
| Pins | `packages/academorix/cli/__tests__/ci/infra-cloudflare-waf.test.mjs`, `infra-cloudflare-edge-guard.test.mjs` | the mode assertions | `log` | the new modes |

Order: `academorix.online` / `staging-aws`, then `staging`, then `academorix.site`, and last `academorix.com` /
`prod` **through the production approval** (HIGH: auth paths and every production request). After each apply,
check sign-in, sign-up, the sign-in link and codes from the console, the mobile app and the desktop app, and one
webhook per provider (Stripe's "Send test webhook", a Resend test event).

## 5. Break-glass Access application (f5)

The emergency way into Ops when the usual sign-in fails: the Access application "Academorix Ops maintenance
break-glass" on the path `/ops-maintenance/break-glass` of `ops.academorix.com` and `staging.ops.academorix.com`,
declared as `ops-break-glass` in `infra/cloudflare/access/envs/academorix-production.tfvars.json`. What it does once
signed in (turn maintenance ON while the API is down) is in [incident.md](./incident.md) section 5; who may hold
it and how it is reviewed is in [ops-access.md](./ops-access.md) steps 6 and 7.

| Setting | Value |
| --- | --- |
| Who | one to three named people from the Ops roster, passed as `TF_VAR_break_glass_emails` (never in a file) |
| How they sign in | the One-time PIN only (the application offers nothing else; the policy requires it) |
| Second factor | `break_glass_mfa`: `off` today; `on` adds Cloudflare's independent MFA (security key or TOTP) |
| Session | 1 hour (the code refuses longer than 1h) |
| Audit | a reason at every sign-in, kept with the sign-in in Zero Trust > Logs > Access; changes to the application and policy in the account's Audit log; the switch itself in the Ops journal and the operator trail (`maintenance.break_glass_on`) |

It ships `off`: every plan says "No changes". Switching it on is a HIGH change (production host, Access) and goes
through the production approval. The CTO, never a box agent:

1. A pull request sets `access_applications.ops-break-glass.mode` to `adopt` if the application was made by hand
   (ops-access.md step 7), or `on` if not. A pull request never adds an address.
2. The apply, with the f5 token of the Academorix account (README.md, wave f5, "Token"):

   ```bash
   node infra/cloudflare/access/access.mjs academorix-production   # the offline plan, no network
   cd infra/cloudflare/access
   export CLOUDFLARE_API_TOKEN=…            # Account > Access: Apps and Policies > Edit, the Academorix account only
   export TF_VAR_cloudflare_account_id=…    # the Academorix account id (checked against account_id_guard)
   export TF_VAR_otp_idp_id=…               # Zero Trust > Integrations > Identity providers > One-time PIN > its id
   export TF_VAR_break_glass_emails='["<break-glass address 1>","<break-glass address 2>"]'
   export TF_VAR_adopt_ids='{"ops-break-glass":"<application id>"}'        # adopt only
   export TF_VAR_adopt_policy_ids='{"breakglass":"<policy id>"}'          # only to reuse a hand-made policy
   terraform init -backend-config=envs/academorix-production.gcs.tfbackend
   terraform plan -var-file=envs/academorix-production.tfvars.json -out=access.tfplan
   terraform apply access.tfplan
   ```

   The plan must show the application (import or one create) and the `breakglass` policy only. A "must be
   replaced" line on an adopted application means a new AUD tag: stop.
3. Mode `on` only: `terraform output access_audiences` gives the new AUD tag; the build lane puts it in
   `BREAK_GLASS_ACCESS_AUD` (`apps/academorix/ops/wrangler.jsonc`), staging first, then production through the
   normal deploy (incident.md section 5, steps 2 and 4).
4. Check (the owner signs in; agents never do): `https://staging.ops.academorix.com/ops-maintenance/break-glass`
   offers only the One-time PIN, asks for a reason, and answers the switch state with the signed-in address. An
   address not on the list gets Access's block page. Zero Trust > Logs > Access shows the sign-in with its reason.

Rollback: `mode` back to `off` stops the plan (deletion is refused in code); to stop managing it,
`terraform state rm 'cloudflare_zero_trust_access_application.app["ops-break-glass"]'`, then empty
`BREAK_GLASS_ACCESS_AUD`, which turns break-glass off in the Worker at once (503).

## Rollback

Set the mode back (`log`, or `off`) in a pull request and apply again; nothing else changes. In an incident the
CTO may disable one rule in the dashboard (Security > WAF > the rule > off); the next `--diff` shows it as `~`
and the next apply restores the file's state, so follow up with the pull request.

## Owner-only

These need the owner and are not done by this code (ledger: "needs owner"):

- **Bot Management entitlement.** The sign-up bot score needs Enterprise Bot Management on the zones. The
  startup plan does not include it (CTO, 2 Dec 2026, checked via the API), so `botScore.enabled` is `false` and
  Turnstile plus the sign-up rate limit cover sign-up. Adding it is the owner's call with Cloudflare.
- **Access (f5) policies** (the hosts not yet behind Access): the owner's decisions in
  `infra/cloudflare/README.md`, wave f5. The break-glass application is code now (section 5), `off`.

Decided by the owner on 2 Dec 2026 (FIG-88; recorded in `waf.json` and `edge-guard.json`, `ownerChoices`):

- **Client-Side Security Advanced: no.** `alerts.advanced` stays `false`; no malicious-script or code-change
  alerts, no content security rules.
- **Proxying the API host** on `academorix.com` (DNS step 1 of [api-waf.md](./api-waf.md)): **after the AWS move**.
  Until then the webhook skip and the API rules on `academorix.com` see no traffic.
