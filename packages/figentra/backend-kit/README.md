# @academorix/backend-kit

Pure server helpers shared by two or more Encore services (no Encore import): retries, token crypto, Stripe signatures, schema checks, dev-only guards, the academy email palette, event versioning (`event-versions` validator, `event-publish` dual publish; ADR 0026).

## Public surface

`src/index.ts` re-exports everything callers may use.

## Test

```bash
pnpm --filter @academorix/backend-kit test
```
