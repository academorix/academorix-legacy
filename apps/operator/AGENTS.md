# apps/operator — agent guide

Read ADR-0015 (`docs/adr/0015-ops-console.md`) and `docs/standards/ui.md` first.

1. The page calls only its own origin (`/api/*`); never an API origin, a token or a tenant in the page.
2. Access is the server's answer (`GET /support/session`: `operator` + `operatorFactor`); never decide it here.
3. Data comes from `@academorix/api/react` hooks over `/support/operator/*`; a new module adds an
   owner-side `/internal/ops/<service>/*` endpoint and a gated route in `support`, never a direct call.
4. Writes (later modules) carry an idempotency key and a reason, and are audited server-side.
5. Every string through `@academorix/i18n` (`ops.*`, en / ar / ru); logical `ms-`/`pe-` classes.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Academy name, address (slug), plan, usage counts, country, created | support → tenancy (read) | operator reads logged |
| Academy owners (academy page) | support → iam / identity (read) | name + masked email only (`o•••@domain`); used for "resend invite" |
| Operator notes, action reasons | support `operator_tenant_log` | operators only; free text — never paste member or child data |
| Operator session | host-only `__Host-ops.*` cookies set by the Worker | the page never holds the token |
