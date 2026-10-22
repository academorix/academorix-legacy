# Academorix Ops

The staff console on `ops.academorix.com` (ADR-0015, row 20.19). Vite + React Router SPA with HeroUI /
HeroUI Pro, served by a Worker that proxies `/api/*` to the Encore API and keeps the operator session in
host-only `__Host-ops.*` cookies.

```bash
pnpm --filter @academorix/operator dev       # http://localhost:3300, /api → VITE_API_URL or localhost:4000
pnpm --filter @academorix/operator build     # dist/, then `wrangler deploy [--env staging]`
```

Access: an account on the support operator roster (spec 046) that signed in with two-step verification or
a passkey. Anyone else sees "not on the roster" / "second factor required"; the server refuses regardless.

Modules shipped: **Academies** (`GET /support/operator/tenants`), **Subscriptions & revenue**
(`GET /support/operator/subscriptions`), **Payments** (`GET /support/operator/payments`: Connect state,
30-day application fees, open disputes). Next, per ADR-0015: price books, live balances / payouts, technical ops,
releases, support & audit.
