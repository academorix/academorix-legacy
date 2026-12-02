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

## Verifying an inbound delivery (proposed standard)

Deliveries **to** Academorix from a Connection or a partner app are checked by one verifier,
`verifyInboundDelivery` (`src/modules/webhooks/functions/inbound-verify.function.ts`), to the standard in
the ADR 0047 amendment (ACA-2984, Accepted 2 Dec 2026): the same Standard Webhooks v1 headers and MAC as above, a per-academy
or per-app `whsec_` secret (current and previous both verify during a rotation), a 5-minute window either way,
bodies up to 1 MiB, and an optional list of the sender's egress ranges. It answers the `webhook-id` to dedupe on,
or a value-free refusal code. No Connection uses it yet; moving one is later work, one issue per Connection, where the provider signs.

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

## Generated files

`service.declaration.ts` declares the service (name, middlewares, database, idempotency, audit, erasure, the six
generated endpoints). `pnpm academorix gen service platform/webhooks` turns it into `encore.service.ts`, `db.ts`,
`orm.ts`, `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts` and `api.ts`; add `--check` to verify them
(exit 1 if one is stale, missing or edited by hand). These eight files are generated: edit the declaration, never them.
Endpoint bodies are the handlers in `handlers.ts` (with the root-scope permission rule and the input checks), the wire
types are in `wire.ts`, `createEndpoint` and `rotateSecret` are written by hand in `signing.ts` (the secret is answered
once) and the cron endpoint stays in `retention.ts`.
