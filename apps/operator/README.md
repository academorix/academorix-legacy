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

Modules shipped (feedback #62): **Academies** (`GET /support/operator/tenants`: segment, plan, usage
vs limits, country, created) → **academy page** (`GET /support/operator/tenants/:id`: overview, owners as
name + masked email, plan & subscription, usage, Academorix Pay, open support access, flag overrides,
notes + audit trail) with actions — extend trial, change plan, apply credit, suspend / reinstate, resend
owner invite (verification email), **request support access** (the owners decide; never silent
impersonation), flag override; **Subscriptions & revenue** (MRR / ARR, trials ending, past due,
cancelling, churned); **Payments** (Connect state, 30-day application fees, open disputes; the academy
page reads the live Stripe balance and recent payouts on demand through
`GET /support/operator/tenants/:id/payments` — roster `support`, each read in the operator trail); **Leads**
(signed up, not paying, by stage); **Flags and limits** (catalogue + platform overrides, plan limits);
**Announcements** (the platform status: a console banner, or maintenance); **Health** (deploy,
delivery / job failures, backlog, open requests). Every write carries a reason and is audited.

Deploy: `bash tools/scripts/deploy-frontends.sh staging operator` (CI: frontends.yml, target `operator`).
The zone's `*/*` console route wins over a Custom Domain, so `ops.` / `staging.ops.` each need a
no-Worker `<host>/*` route (docs: reference "Cloudflare route exclusions").
