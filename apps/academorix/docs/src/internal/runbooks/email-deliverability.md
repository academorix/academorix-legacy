# Email deliverability runbook (row 11.15)

Gmail and Yahoo's bulk-sender rules (2024) for `notifications@academorix.com` (Resend, return path
`send.academorix.com`). Academy mail moves to the sending subdomain `mail.academorix.com`
(`email-sending-domain.md`, ACA-2163); account mail stays on the root. What the code already does, and the DNS / console steps only the owner can
take. Nothing here is applied by an agent: the owner approves each record, then changes it in the
Cloudflare dashboard and ticks it off.

## Status (ACA-682, 3 Dec 2026)

Checked read-only on 3 Dec 2026 (Resend dashboard, public DNS):

- **Sending domains:** `academorix.com` and `mail.academorix.com` are **verified** in Resend
  (eu-west-1), sending on, receiving off. The sending keys are scoped to All domains
  (`email-sending-domain.md`).
- **DMARC:** `_dmarc.academorix.com` is `p=none` with the Cloudflare DMARC Management `rua` and
  relaxed alignment (`adkim=r; aspf=r`). There is no `_dmarc.mail` record, so `mail.academorix.com`
  inherits the root policy. No `default._bimi` record yet.
- **Resend webhook:** production endpoint enabled, staging endpoint disabled; see section 5.
- **Next step:** section 2, step 1 (`p=quarantine; pct=25`), earliest **17 Dec 2026**.

## Done in code

| Requirement | Where |
| --- | --- |
| One-click unsubscribe (RFC 8058): `List-Unsubscribe: <https://…>` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` on every marketing email | `services/platform/notifications/src/modules/notifications/services/core.service.ts` (campaigns, spec 048) and `lead-messages.ts` (CRM lead mail); test `emails.test.ts` |
| The one-click target accepts a bodyless `POST` and unsubscribes at once; `GET` only shows a confirm button (link scanners never unsubscribe) | `services/academorix/marketing/src/modules/consent/actions/api-consent.action.ts` `unsubscribe`, `services/academorix/people/src/modules/crm/actions/lead-unsubscribe.action.ts` |
| Visible unsubscribe link in the body | `packages/academorix/emails/src/core/emails/marketing-campaign.tsx` |
| Bounces and complaints suppress the address | Resend webhook → `services/platform/notifications/src/modules/notifications/actions/email-webhooks.action.ts` |
| BIMI logo, SVG Tiny Portable/Secure, square, solid background | `apps/academorix/landing/public/brand/bimi.svg` → `https://academorix.com/brand/bimi.svg`; guardrail `apps/academorix/landing/scripts/__tests__/bimi-logo.test.mjs` |

Transactional mail (receipts, reminders, sign-in) carries no `List-Unsubscribe`, as the rules allow.

## 1. DMARC reports (now)

Done: DMARC Management is on and `_dmarc.academorix.com` carries the Cloudflare `rua` (checked
3 Dec 2026). The steps are kept for reference.

1. Cloudflare → `academorix.com` → Email → **DMARC Management** → Enable. Cloudflare adds its own
   `rua` address and aggregates the reports for free.
2. Make the record (keep any `rua` Cloudflare added):

   | Record | Name | Content |
   | --- | --- | --- |
   | `TXT` | `_dmarc` | `v=DMARC1; p=none; rua=mailto:<cloudflare-rua>; adkim=r; aspf=r; fo=1` |

3. Each week, read DMARC Management: every source sending as `academorix.com` must pass SPF or DKIM
   *aligned*. Expected senders: Resend (DKIM `resend._domainkey`), Google Workspace if used. Fix or
   remove any other legitimate sender before step 4.

## 2. Tighten DMARC: the move to `p=quarantine` (plan, ACA-682)

`p=quarantine; pct=25` → `pct=100` → `p=reject`. BIMI needs `quarantine` or `reject` at `pct=100`
on the organisational domain, with no `sp=none`.

**Start:** after two clean weeks at `p=none`. The reporting record was in place on 3 Dec 2026, so
the earliest start is **17 Dec 2026**, and only if both weeks are clean.

**A clean week** (Cloudflare → `academorix.com` → Email → DMARC Management, last 7 days):

- every source sending as `academorix.com` or `mail.academorix.com` is Resend (DKIM
  `resend._domainkey`, `resend._domainkey.mail`) or another sender the owner has named, and it
  passes DKIM or SPF **aligned**;
- no legitimate source fails. Unknown sources that fail are spoofing, which is what the policy stops;
- Google Postmaster Tools (section 3) shows a spam rate under 0.1 %.

**Steps.** Each step is one edit of the `TXT` record `_dmarc` in Cloudflare (DNS only). It is a DNS
change, so it needs the owner's yes; a lane never changes DNS. Keep the Cloudflare `rua` exactly as
it is today.

| Step | When | `_dmarc` content |
| --- | --- | --- |
| 0 (today) | — | `v=DMARC1; p=none; rua=mailto:<cloudflare-rua>; adkim=r; aspf=r` |
| 1 | two clean weeks at step 0 (earliest 17 Dec 2026) | `v=DMARC1; p=quarantine; pct=25; rua=mailto:<cloudflare-rua>; adkim=r; aspf=r; fo=1` |
| 2 | one clean week at step 1 | the same with `pct=100` |
| 3 | four clean weeks at step 2 | `v=DMARC1; p=reject; rua=mailto:<cloudflare-rua>; adkim=r; aspf=r; fo=1` |

- Add no `sp=` tag and no `_dmarc.mail` record: `mail.academorix.com` inherits the root policy, and
  its DKIM passes relaxed alignment against the organisational domain.
- **Watch for 48 hours after each step:** DMARC Management failures from Resend, the bounce rate in
  the Resend dashboard, and the Postmaster spam rate.
- **Roll back:** put the previous step's content back. The record's TTL is Auto (5 minutes), so it
  takes effect within minutes, plus the receivers' own caching.
- Engineering raises each step as a comment on ACA-682 (or its follow-up issue) with that week's
  numbers; the owner says yes; the record is edited.
- BIMI (section 4) can start once step 2 holds.

## 3. Google Postmaster Tools

1. postmaster.google.com → add `academorix.com` → add the `google-site-verification=…` `TXT` it
   shows at the apex → Verify.
2. Watch weekly: spam rate must stay **under 0.1 %** (never reach 0.3 %), domain reputation High,
   authentication 100 % for SPF, DKIM and DMARC. A rising spam rate → pause campaign sends and check
   the consent ledger before the next one.
3. Optional: Yahoo Sender Hub (complaint feedback loop) with the same domain.

## 4. BIMI logo + VMC

Gmail and Apple Mail show the logo only with a **Verified Mark Certificate** (needs the Academorix
mark registered as a trademark) or a **Common Mark Certificate** (needs the mark in public use for
a year). Yahoo shows it without a certificate.

1. Decide VMC vs CMC; buy it from DigiCert or Sectigo (~US$1,000–1,500 / year) using
   `https://academorix.com/brand/bimi.svg` as the logo. They return a PEM; publish it at
   `apps/academorix/landing/public/brand/bimi.pem` (an agent can commit the file you hand over — it is public).
2. After DMARC is at enforcement (step 2):

   | Record | Name | Content |
   | --- | --- | --- |
   | `TXT` | `default._bimi` | `v=BIMI1; l=https://academorix.com/brand/bimi.svg; a=https://academorix.com/brand/bimi.pem` |

   Without a certificate yet, publish `a=` empty: `v=BIMI1; l=https://academorix.com/brand/bimi.svg; a=;`.
3. Check with bimigroup.org's inspector. The logo URL must answer `200` over HTTPS with no redirect
   (the apex, not `www.`).

## 5. Resend webhook (bounces and complaints)

The webhook feeds `POST /notifications/webhooks/resend`
(`services/platform/notifications/src/modules/notifications/actions/email-webhooks.action.ts`),
which checks the Svix signature and suppresses bounced and complaining addresses.

**Secret, by name only:** `ResendWebhookSecret` (`services/platform/notifications/src/infra/secrets.ts`).
It lives in Infisical `/services/backend` and is synced to the targets listed in
`packages/academorix/cli/src/config/secrets/manifest.yaml` (Encore `staging-aws` / `production-aws`,
SSM self-host staging / production). `check-secrets.sh` checks its shape (`whsec_…`) without
printing it. Each Resend webhook has its own signing secret: staging must hold the staging
webhook's secret, production the production one's. Nobody prints or copies the value except the
owner, into Infisical.

**State on 3 Dec 2026** (read-only check of the Resend dashboard):

| Webhook | Endpoint | Status |
| --- | --- | --- |
| Production | `https://api.academorix.com/notifications/webhooks/resend` | enabled |
| Staging | `https://staging.api.academorix.com/notifications/webhooks/resend` | disabled |

Both send `email.delivered`, `email.opened`, `email.clicked`, `email.bounced` and
`email.complained`. An unsigned `POST` to each endpoint on 3 Dec answered `404`: neither host
serves the route yet (the AWS cutover is still to come). Re-enabling staging now would only pile
up failed deliveries, and Resend may disable an endpoint that keeps failing.

**Re-enable the staging webhook when all of these hold:**

1. An unsigned `POST` answers `401` (route live, signature checked):
   `curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' --data '{}' https://staging.api.academorix.com/notifications/webhooks/resend`.
2. `check-secrets.sh` reports `ResendWebhookSecret` set for staging. If it is missing, the owner
   copies the staging webhook's signing secret into Infisical staging `/services/backend` and the
   sync runs (`secrets-sync.md`).
3. Resend → Webhooks → the staging endpoint → **Enable** (a vendor change: owner's yes).
4. Send the branding test email in staging and check that the console delivery log shows it
   delivered.

**Production:** run the same `401` check at the production cutover. If Resend has disabled the
production endpoint by then, re-enable it in the same step.

## Checklist

- [x] DMARC Management enabled, `rua` in place (checked 3 Dec 2026)
- [x] Sending domains verified in Resend: `academorix.com`, `mail.academorix.com` (checked 3 Dec 2026)
- [ ] Staging Resend webhook re-enabled (section 5)
- [ ] Postmaster Tools verified
- [ ] DMARC at `p=quarantine; pct=25` (section 2 step 1, earliest 17 Dec 2026)
- [ ] DMARC at `p=quarantine; pct=100` (then `reject`)
- [ ] VMC / CMC bought, `bimi.pem` committed
- [ ] `default._bimi` published and inspector green
