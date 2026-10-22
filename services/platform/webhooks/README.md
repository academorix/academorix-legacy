# webhooks

Outbound webhooks for an academy's own systems (ADR 0022).

## Events (v1)

| Type | Source | `data` |
| --- | --- | --- |
| `athlete.registered` | `people.athlete-registered` | `athleteId`, `scopeId`, `source`, `enrollment` (ids, `sportKey`, `startedOn`) |
| `invoice.issued` / `invoice.paid` / `invoice.voided` | `commerce.invoice-changed` | `invoiceId`, `number`, `athleteId`, `total`, `amountDue` (integer minor units), `dueOn` |
| `attendance.submitted` | `attendance.attendance-submitted` | `sessionId`, `teamId`, `state`, `counts` |
| `webhook.test` | "Send test event" | `endpointId` |

Body: `{ "id": "whm_…", "type": "…", "version": 1, "occurredAt": "…", "data": { … } }`.

## Verifying a delivery

Headers follow [Standard Webhooks](https://www.standardwebhooks.com): `webhook-id`, `webhook-timestamp`,
`webhook-signature: v1,<base64 HMAC-SHA256(secret, "<id>.<timestamp>.<raw body>")>`. The key is the
base64 part after `whsec_`. Reject timestamps more than 5 minutes off; dedupe on `webhook-id` (it is the
same across retries and replays).

## Retries

A non-2xx answer, a redirect or a 10 s timeout is a failure. Encore's retry policy backs off from 30 s to
1 h; after 8 attempts the delivery is `failed`. Replay sends the same body and `webhook-id` again.
A hostname that resolves to a private, loopback or link-local address is refused at connect time
(`blocked_address`). The delivery log keeps 30 days; a daily cron deletes older rows.

## Endpoints

`GET /webhooks/catalog`, `GET|POST /webhooks/endpoints`, `PATCH /webhooks/endpoints/:id`,
`POST /webhooks/endpoints/:id/rotate-secret`, `POST /webhooks/endpoints/:id/test`,
`GET /webhooks/deliveries`, `POST /webhooks/deliveries/:id/replay`. Every write takes an `Idempotency-Key`.

Console: Settings → Integrations → Webhooks (`/settings/integrations/webhooks/settings`, row 2.35) —
endpoints, pause / resume, test event, secret rotation (shown once), the delivery log and replay.
Client: `WebhooksApi` in `@academorix/api`, hooks `useWebhook*` in `@academorix/api/react`.

## Secret

`WebhookSecretKeyring` — seals each endpoint's signing secret. A human sets it:
`encore secret set --type <development|production> WebhookSecretKeyring` (`<kid>:<base64 32 bytes>`).
Local runs and tests use the development keyring.
