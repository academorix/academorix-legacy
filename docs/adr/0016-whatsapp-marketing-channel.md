# 0016 — WhatsApp as a marketing channel (spec 048 Phase 2) and SMS for leads and digests

- Status: Accepted
- Date: 2026-10-16
- Deciders: the owner (managed accounts, one shared WABA at launch, 2026-10-11); notifications + marketing lanes
- Refines: 0003 (WhatsApp Cloud API). Backlog 2.7.

## Context

ADR 0003 gave notifications a WhatsApp channel for transactional messages. Campaigns could only
use email, push, in-app and SMS; CRM "Message leads" and daily digests skipped on SMS. Meta treats
promotions differently from utility messages: they need a Marketing-category template and are
billed at a different rate; sending promotion text through the utility template risks the template
being re-categorised or the number's quality dropping.

## Decision

- `whatsapp` joins `MARKETING_CHANNELS`. Consent is the same ledger and the same second layer
  (`marketing_consents`) as every other channel; recipients are guardians and adult athletes with
  a mobile number; every promotional text carries the STOP line.
- Outside the 24-hour window a promotion goes through a separate approved template,
  `academy_promotion` (Marketing category, EN + AR, config `whatsapp.marketingTemplateName`);
  utility traffic keeps `academy_update`. The adapter is unchanged (`sendWhatsApp` takes a
  `purpose`). A marketing WhatsApp never falls back to SMS / email.
- An inbound WhatsApp STOP publishes `inbound-keyword` (channel `whatsapp`) so marketing
  appends an opt-out; `whatsapp_contacts.opted_out_at` keeps blocking every message meanwhile.
- One WhatsApp message = one billable unit in `units`; credits and top-ups are not built (they
  need prices).
- SMS: one send path (`sendSmsText`) for deliveries, digests, CRM lead messages and marketing
  tests. A CRM lead has no consent ledger, so a STOP to the SMS number is stored as a SHA-256 in
  `sms_opt_outs` and every lead SMS skips it.
- `CHANNEL_INFO[ch].available` stays `false` for SMS and WhatsApp: availability is per academy
  (`channelAvailability`).

## Consequences

- The Marketing template must be created and approved in WhatsApp Manager before a campaign
  reaches anyone outside the 24-hour window (human step, runbook `docs/runbooks/integrations-and-secrets.md`).
- Meta bills marketing conversations to Figentra's WABA; without credits / metering Academorix
  carries that cost until the credit ledger is built.

## Revival trigger

Per-academy WABA (BYO), or credits / top-ups once pricing is decided.
