# wearables — agent notes

- Tokens never leave `footbar.ts` / `connect.ts`: never returned, logged, put in an event or a fixture.
  Real tokens never go into tests; the recordings use obviously fake placeholders.
- Every refresh goes through `tokenManager(tenant)`. It adds an advisory lock around the per-process
  single flight, because refresh tokens are single-use. Never call `refreshTokens` directly.
- Webhook bodies are hints. Always re-fetch through the API. Never trust a body's metrics.
- EPTS: store aggregates only. Never repeat a billed tracking call (the aggregate is kept while events
  are pending). Publish the cost once (`cost_recorded_at` latch).
- Display names in views (athlete, connected-by, consent-by, academy, matched session title) are
  resolved at read time from people / identity / tenancy / scheduling (`names.ts`) and never stored.
  `identity.contacts` also answers an e-mail address: read the name only.
- Tenant-owned tables: RLS + `withTenant`. The global tables (`oauth_states`, `footbar_users`,
  `webhook_deliveries`, `request_budget`) carry no PII and are read with plain SQL.

## PII

| Data                          | Table                                           | Class                 | Notes                                                                                                       |
| ----------------------------- | ----------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------- |
| OAuth access / refresh tokens | `connections.token_blob`                        | secret                | AES-256-GCM, AAD = connection id; key id in `token_key_id`; purged on disconnect / revoke / `invalid_grant` |
| PKCE verifier                 | `oauth_states.verifier_blob`                    | secret                | sealed; `state` stored as SHA-256 only; 10-minute TTL                                                       |
| Footbar user id               | `connections.external_user_id`, `footbar_users` | internal              | not PII on its own; the profile (name, DOB, height, weight) is never stored                                 |
| Session metrics + title       | `wearable_sessions`                             | pii (health-adjacent) | an athlete's performance data; the retention choice applies on disconnect                                   |
| EPTS aggregates               | `epts_requests.summary`                         | pii (health-adjacent) | the raw tracking stream is never stored                                                                     |
| Consent                       | `data_consents`                                 | internal              | who granted it and when                                                                                     |
| Assistant facts (ACA-1514)    | read of `wearable_sessions` (`assistant-facts.ts`) | pii (health-adjacent) | internal `POST /internal/wearables/assistant-facts`, as the caller (`wearables.view` readers); refused unless the module is on, the Footbar consent stands and the athlete has AI consent; stored aggregates only (date, activity, duration, distance, sprints, top speed, shots, 5-min splits); never a name, profile field or EPTS |
