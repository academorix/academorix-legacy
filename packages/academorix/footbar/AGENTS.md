# @academorix/footbar — agent rules

- Zero secrets. The package never reads an environment variable and never holds a client secret.
  The caller passes `clientSecret` to `exchangeCode`. The value is set by a human in `secret()`.
- Refresh tokens are single-use. `TokenStore.save` must be durable before it resolves, because the old
  token is already dead when the new one arrives. Do not add a path that refreshes without saving.
- On `invalid_grant`, discard the tokens and flag the connection; never retry the same refresh token.
- Never log, return or snapshot a token, a code or a verifier. Tests use the fake tokens in
  `src/core/__recorded__/` only.
- Raw EPTS streams are never stored. Profile date of birth, height and weight are dropped by the
  schema; do not add them back.
- Respect the weekly request budget (`budget.ts`).
- Never import from `services/` or `apps/`.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| OAuth access and refresh tokens | `token-manager.ts`, persisted by the caller through `TokenStore` | Backend only, encrypted at rest; never sent to a client; deleted on disconnect or `invalid_grant` |
| Footbar user id and connection status | the `TokenStore` record and the client's calls | Identifies the athlete's provider account; the consent record is the owning service's |
| Session tracking data (distance, sprints, speeds, shots, EPTS aggregates) | parsed here, mapped to `WearableMetrics` | Owned by the athlete's guardians, the athlete and their coaches |
| Profile date of birth, height, weight | dropped in `schemas.ts` | Never kept |
| Player identity in EPTS metadata | not read (`epts-metadata.ts` keeps only session context) | Never kept |
