# Email sending domain: `mail.academorix.com` (ACA-2163)

Academy email (notifications, digests, campaigns, lead and family mail) is sent from a dedicated
sending subdomain, `mail.academorix.com`, instead of the root `academorix.com`. A spam complaint
then lands on the subdomain's reputation and cannot hurt root-domain mail such as sign-in emails.

The display name and the Reply-To do not change: families see
`<Academy> via Academorix <notifications@mail.academorix.com>`, and replies go to the academy's
verified reply-to (spec 057).

## Status

- **Done by the owner, 23 Nov 2026:** `mail.academorix.com` was added in Resend and **verified**,
  in region **eu-west-1** (Ireland), the same region as `academorix.com`. The owner added the DNS
  records; no agent changes DNS.
- **In code:** staging and production both send academy mail from `mail.academorix.com`.
- **Data residency record:** `packages/academorix/domain/src/data-regions.ts`
  (`processors.resend.location` = `eu-west-1`), pinned by a test in `data-regions.test.ts`. The
  trust pages (`apps/web`, data residency and sub-processor tables) name Resend as an Ireland / EU
  sub-processor.

## What sends from where

| Mail | From | Why |
| --- | --- | --- |
| Academy notifications, digests, report digests, campaigns, CRM lead messages, family mail (registration confirmations), the branding test | `notifications@mail.academorix.com` | Academy-driven volume, where complaints happen |
| Sign-in, verification, magic links, password reset, account security, staff invites, founder and support mail, Academorix billing notices to an academy (`account.*`), website lead forms | `notifications@academorix.com` (root, always) | Must keep the best reputation; never exposed to academy complaints |

## Where the setting lives

`services/lib/env-config.ts`: `EMAIL_ACADEMY_DOMAIN`, one line per environment (read as
`envConfig().email.from.academy`). The local part (`notifications`) and the root domain are the
constants next to it. Every sender reads this config; a guard test
(`services/lib/mail-sender-guard.test.ts`) fails on a hard-coded sender anywhere else.

**Roll back, one line:** in `EMAIL_ACADEMY_DOMAIN`, set the environment's value to
`EMAIL_ACCOUNT_DOMAIN` (the root) and deploy. Nothing else changes.

The AWS cells (`stagingAws`, `prodAws`) use Resend too (`EMAIL_PROVIDER`), so they send from the
subdomain. Before any of them moves to SES (`docs/runbooks/integrations-and-secrets.md`), create an
SES sender identity for `mail.academorix.com`.

## How it was set up (reference)

1. Resend -> **Domains** -> **Add Domain** -> `mail.academorix.com`, region **eu-west-1** (the
   region of `academorix.com`; Resend sets the region per domain, in the dashboard only).
2. Either **Auto configure** (Cloudflare) or add the records by hand in Cloudflare -> `academorix.com`
   -> **DNS**, proxy **DNS only**. The records Resend shows for a sending subdomain (names and types
   only; values are on the Resend page):

   | Purpose | Type | Name (relative to `academorix.com`) |
   | --- | --- | --- |
   | SPF (sending) | `TXT` | `send.mail` |
   | Return path (bounces) | `MX` | `send.mail` |
   | DKIM | `TXT` (Resend may show a `CNAME`) | `resend._domainkey.mail` |
   | DMARC (optional; the root `_dmarc` record already covers the subdomain by inheritance) | `TXT` | `_dmarc.mail` |

3. **Verify DNS Records** until **Verified**.
4. The sending key (`ResendApiKey`) must be allowed to send from the new domain (Resend -> **API
   Keys**: a key restricted to `academorix.com` must be edited or replaced; values are handed over
   through the usual secret steps, never in chat).

## Owner follow-ups

- Send a test from Settings -> Branding -> Send a test email in staging and production; in Gmail
  "Show original" check the From line, the Reply-To, and that SPF, DKIM and DMARC pass.
- Google Postmaster Tools (see `email-deliverability.md`): add `mail.academorix.com` as a second
  domain and watch its spam rate separately from the root.
- The trust pages come from the content snapshot in Sanity as well as from the code defaults: the
  Resend rows (Ireland / EU) must match there too, and the twelve on-demand translation dictionaries
  take the new strings through the usual i18n delta run (until then they show the English).
