# Email deliverability runbook (row 11.15)

Gmail and Yahoo's bulk-sender rules (2024) for `notifications@academorix.com` (Resend, return path
`send.academorix.com`). Academy mail moves to the sending subdomain `mail.academorix.com`
(`email-sending-domain.md`, ACA-2163); account mail stays on the root. What the code already does, and the DNS / console steps only the owner can
take. Nothing here is applied by an agent: the owner approves each record, then changes it in the
Cloudflare dashboard and ticks it off.

## Done in code

| Requirement | Where |
| --- | --- |
| One-click unsubscribe (RFC 8058): `List-Unsubscribe: <https://…>` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` on every marketing email | `services/platform/notifications/src/modules/notifications/services/core.service.ts` (campaigns, spec 048) and `lead-messages.ts` (CRM lead mail); test `emails.test.ts` |
| The one-click target accepts a bodyless `POST` and unsubscribes at once; `GET` only shows a confirm button (link scanners never unsubscribe) | `services/academorix/comms/marketing/src/modules/consent/actions/api-consent.action.ts` `unsubscribe`, `services/academorix/academy/people/src/modules/crm/actions/lead-unsubscribe.action.ts` |
| Visible unsubscribe link in the body | `packages/academorix/emails/src/core/emails/marketing-campaign.tsx` |
| Bounces and complaints suppress the address | Resend webhook → `services/platform/notifications/src/modules/notifications/actions/email-webhooks.action.ts` |
| BIMI logo, SVG Tiny Portable/Secure, square, solid background | `apps/academorix/landing/public/brand/bimi.svg` → `https://academorix.com/brand/bimi.svg`; guardrail `apps/academorix/landing/scripts/__tests__/bimi-logo.test.mjs` |

Transactional mail (receipts, reminders, sign-in) carries no `List-Unsubscribe`, as the rules allow.

## 1. DMARC reports (now)

Today `_dmarc.academorix.com` is `p=none` with no reporting address worth reading.

1. Cloudflare → `academorix.com` → Email → **DMARC Management** → Enable. Cloudflare adds its own
   `rua` address and aggregates the reports for free.
2. Make the record (keep any `rua` Cloudflare added):

   | Record | Name | Content |
   | --- | --- | --- |
   | `TXT` | `_dmarc` | `v=DMARC1; p=none; rua=mailto:<cloudflare-rua>; adkim=r; aspf=r; fo=1` |

3. Each week, read DMARC Management: every source sending as `academorix.com` must pass SPF or DKIM
   *aligned*. Expected senders: Resend (DKIM `resend._domainkey`), Google Workspace if used. Fix or
   remove any other legitimate sender before step 4.

## 2. Tighten DMARC (after 2–4 clean weeks)

`p=quarantine; pct=25` → `pct=100` → `p=reject`. BIMI needs `quarantine` or `reject` at `pct=100`
on the organisational domain, with no `sp=none`.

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

## Checklist

- [ ] DMARC Management enabled, `rua` in place
- [ ] Postmaster Tools verified
- [ ] DMARC at `p=quarantine; pct=100` (then `reject`)
- [ ] VMC / CMC bought, `bimi.pem` committed
- [ ] `default._bimi` published and inspector green
