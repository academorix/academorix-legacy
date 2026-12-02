# webhooks — agent guide

Outbound webhooks (BL 20.29, ADR 0022). An academy's endpoints, the public event catalog, Standard
Webhooks signing, retries with backoff and the delivery log with replay.

- Tenant from `AuthData` (API) or from the owner's event (fan-out) only. Both tables: `withTenant` + RLS ENABLE + FORCE.
- Viewing: `settings.tenant.view`; changing: `settings.tenant.edit`, both at the academy root.
- The catalog lives in `domain.ts`. A payload is v1, **ids and non-personal facts only** — never a name,
  date of birth, contact detail, medical or safeguarding data. A breaking change is a new type.
- A new event type = a mapper in `domain.ts` + a `Subscription` in `dispatch.ts` + a test.
- The signing secret is returned once (create, rotate) and never cached, logged, audited or returned again.
- No redirects followed, no response body read or stored, 10 s timeout, https public hostnames only;
  every resolved address is re-checked at connect time (`publicLookup`), so DNS rebinding to a
  private address fails as `blocked_address`.
- Secret: `WebhookSecretKeyring` (`secrets.ts`), value set by a human.
- Inbound: `verifyInboundDelivery` (`functions/inbound-verify.function.ts`, ACA-2984, ADR 0047 amendment, Accepted 2 Dec 2026)
  is the one verifier for signed deliveries **to** Academorix (Standard Webhooks v1, per-academy or per-app secret,
  5-minute window, optional egress list). Pure: the caller reads the secret, dedupes on `messageId` and rate limits.
  A refusal reason is a value-free code; never log the headers, the body or the secret. No Connection uses it yet.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Endpoint URL, description, selected events | `webhook_endpoints` | `settings.tenant.view` holders; may identify the academy's vendor, not a person |
| Signing secret (`whsec_…`) | `webhook_endpoints.secret_blob`, AES-256-GCM sealed | shown once to the creator; never returned, logged or audited |
| Delivery payloads (public ids, amounts, counts) | `webhook_deliveries.payload` | no personal data by catalog rule; deleted after 30 days (`retention.ts`, daily cron) |
| Attempt outcome (status code, short error code, duration) | `webhook_deliveries` | never a response body |

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `pnpm academorix gen service platform/webhooks` writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`,
  `audit-publish.ts`, `support-recorder.ts`, `erasure.ts` and `api.ts`; `--check` exits 1 when one is stale, missing
  or edited by hand. **Never edit those eight files**: change the declaration and run the command.
- Six endpoints are generated (`catalog`, `listEndpoints`, `updateEndpoint`, `sendTest`, `listDeliveries`,
  `replayDelivery`); their handlers are plain functions in `handlers.ts`. The order in a generated wrapper is fixed:
  permission, input checks, key and replay, one transaction, audit (`sendTest` and `replayDelivery` audit nothing and
  queue work for the delivery worker after the commit, as before).
- Written by hand: `createEndpoint` and `rotateSecret` (`signing.ts`: the signing secret is made and sealed inside the
  replay and answered once, outside it, so the stored answer never holds it: a generated wrapper has no step after the
  replay) and the internal cron endpoint (`retention.ts`). The four subscriptions stay in `dispatch.ts` on purpose:
  `apps/academorix/docs/src/internal/api/events.json` reads each owner's `from...` mapper out of the `Subscription` call. `events.ts`, `jobs.ts` and
  `secrets.ts` are not generated.
- The permission is checked at the academy **root** (`academyRoot` in `handlers.ts`, named as every permission's
  `scope`), never "anywhere the caller holds it". Do not change a permission to `scope: null`. `order.test.ts` pins
  this, the order of the checks, the replay rules and the audit lines.
- Wire types (and the request interfaces the typed client names) live in `wire.ts`.
