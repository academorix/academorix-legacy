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

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Endpoint URL, description, selected events | `webhook_endpoints` | `settings.tenant.view` holders; may identify the academy's vendor, not a person |
| Signing secret (`whsec_…`) | `webhook_endpoints.secret_blob`, AES-256-GCM sealed | shown once to the creator; never returned, logged or audited |
| Delivery payloads (public ids, amounts, counts) | `webhook_deliveries.payload` | no personal data by catalog rule; deleted after 30 days (`retention.ts`, daily cron) |
| Attempt outcome (status code, short error code, duration) | `webhook_deliveries` | never a response body |
