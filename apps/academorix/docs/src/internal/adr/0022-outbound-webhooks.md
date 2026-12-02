# 0022 — Outbound webhooks: `services/platform/webhooks`

- Status: Proposed
- Date: 2026-10-17
- Deciders: the owner (owner asks 2026-10-17, "Outbound webhooks"); REMAINING-TASKS 20.29
- Builds on: ADR 0010 (placement), `apps/academorix/docs/src/internal/standards/backend-events.md`

## Context

Academies want their own systems (accounting, Zapier, a parents' portal) told when something happens:
an athlete registered, an invoice paid, a register submitted. The owner's answer: Settings → Integrations →
Webhooks, a public versioned event catalog with no special-category data, an endpoint per event selection,
a signing secret shown once, retries with backoff and a delivery log with replay — built on the pub/sub
events the services already publish.

## Decision

1. **Placement.** One Encore service, `services/platform/webhooks`, own database. Product-agnostic (a second
   Figentra product needs it verbatim; only the catalog's source subscriptions name product topics). Not a
   separate deployable, no gateway, no third-party dispatcher (Svix) for now.
2. **Catalog.** A closed list in `domain.ts`: `athlete.registered`, `invoice.issued`, `invoice.paid`,
   `invoice.voided`, `attendance.submitted`, plus `webhook.test`. Each payload is v1 and **ids and
   non-personal facts only** (no names, dates of birth, contact data, medical or safeguarding data). An
   integrator reads details through the API with its own key. A breaking change is a new type, never an edit.
3. **Source.** The service subscribes to the owners' existing topics (the one allowed cross-service import)
   and fans out: one `webhook_deliveries` row per enabled endpoint that selected the type, unique per
   `(endpoint, event key)` so an at-least-once redelivery creates nothing new.
4. **Signing.** Standard Webhooks: headers `webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64
   HMAC-SHA256(id.timestamp.body)>`. The secret `whsec_…` is shown once (create, rotate) and kept sealed with
   AES-256-GCM under the `WebhookSecretKeyring` application secret (value set by a human).
5. **Retries.** Each delivery is a message on the internal `webhook-delivery-requested` topic; the worker
   throws on a non-2xx or timeout and Encore's retry policy backs off (30 s → 1 h, 8 attempts in all), then the
   delivery is `failed`. Replay creates a new delivery with the same payload and message id.
6. **Safety.** https only, no IP-literal, private or localhost hosts, no redirects followed, 10 s timeout,
   response bodies never stored. Tenant from `AuthData` only; both tables carry `tenant_id` with RLS ENABLE +
   FORCE; managing needs `settings.tenant.edit`, viewing `settings.tenant.view`, at the academy root.

## Consequences

- The console screens (Resend-style list, endpoint detail, delivery log) consume the generated client.
- More event types are one mapper in `domain.ts` plus one `Subscription`; no schema change.
- Delivery rows need a retention purge (30 days) — a follow-up cron.
- A hostname that resolves to a private address is not caught at save time (DNS rebinding); the worker
  should resolve and re-check before connecting — a follow-up.
