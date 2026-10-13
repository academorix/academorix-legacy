# 0003 — WhatsApp through Meta's WhatsApp Cloud API, called directly

- Status: Accepted
- Date: 2026-10-11
- Deciders: the owner (WhatsApp channel approved, TASKLIST §8); notifications lane
- Refines: `services/platform/notifications` (S.70, BL 2.7). Same port pattern as SMS (spec 048).

## Context

Families in the Gulf read WhatsApp before email or SMS. Notifications had a `sendStub` that
silently skipped every WhatsApp delivery, and CRM "Message leads" on WhatsApp did nothing. The
options were Meta's WhatsApp Cloud API directly, a BSP (Twilio, Unifonic, 360dialog, Infobip), or
waiting. A BSP adds a second contract, a per-message markup and another credential set, and its
WhatsApp API is a wrapper over the same Cloud API; Academorix already uses Twilio / Unifonic only
for SMS, chosen per academy.

## Decision

- One managed WhatsApp Business number for Academorix, on Meta's Cloud API (Graph API, `v21.0`),
  called with `fetch` — no SDK, no new dependency. Adapter `providers/whatsapp.ts` behind the same
  `providerFetch` seam as SMS (tests never reach Meta).
- Secrets (names only, a human sets the values): `WhatsAppAccessToken` (System User token),
  `WhatsAppAppSecret` (verifies `X-Hub-Signature-256`), `WhatsAppWebhookVerifyToken`. The Phone
  Number ID is public config in `services/lib/env-config.ts`.
- Outside the 24-hour customer-service window: the approved utility template `academy_update`
  ({{1}} academy, {{2}} text); inside it, a session text. STOP / START per academy per number,
  stored as SHA-256 only (`whatsapp_contacts`). Consent rules as for SMS.
- Delivery statuses and inbound messages arrive on one signed public webhook; `read` maps to
  `opened` on `delivery-updated`.

## Consequences

- The channel is available only where the number and both secrets are set; everywhere else it
  reports unavailable and a send fails `not configured`, logged as an error.
- Meta bills per conversation to Figentra's WhatsApp Business Account; there is no per-academy
  BYO WhatsApp account yet.
- Template text changes need Meta re-approval; the template name and languages live in config.

## Revival trigger

Move to a BSP (or add BYO per academy) when an academy needs its own WhatsApp number / sender
name, or when Meta's direct billing or rate tier blocks volume.
