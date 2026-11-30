# 0015 — The ops console: `apps/operator` on `ops.academorix.com`

- Status: Proposed
- Date: 2026-10-17
- Amended by: ADR 0050 (2026-11-16, the website revamp: see its sections for this record)
- Deciders: pending owner review (owner asks 2026-10-17 §4 recommended it; architecture-guardian check below)
- Supersedes: REMAINING-TASKS 2.9 (operator UI for `/internal/config/*`) and 2.30 (operator console); row 20.19
- Builds on: spec 046 (operator roster, Operator Flag, second factor, support grants), ADR-0014 (`ops.` host, separate operator session)

## Context

Academorix staff work today through the Operator view inside the academy console (spec 046): the academy
list, open support grants and Enter. Everything else an operator needs (subscriptions and revenue, price
books, Connect payouts and disputes, failed jobs, flags and config, releases) has no screen. ADR-0014 put the
staff console on its own host, `ops.academorix.com`, with an operator session that never accepts the academy
cookie.

## Decision

**A separate web app, `apps/operator`, same stack as the console; not a second backend.**

1. **App.** Vite + React Router + `@heroui/react` + `@heroui-pro/react`, the brand tokens and the shared
   theme, `@academorix/api` hooks and `@academorix/i18n` (en, ar, ru; keys under `ops.*`). Deployed as
   Cloudflare Workers static assets on `ops.academorix.com` (staging `staging.ops.academorix.com`).
   It is one Encore app per product still (Basalt ADR-0033): the operator app has no backend of its own.
2. **Operator session (ADR-0014 §4).** The app talks only to its own origin. Its Worker proxies `/api/*` to
   the Encore API and keeps the session in **host-only `__Host-ops.*` cookies**: upstream `Set-Cookie`s are
   renamed under that prefix with `Domain` dropped, `SameSite=Strict`; on the way up only those cookies are
   forwarded, prefix removed. An `academorix.com`-wide academy cookie that reaches `ops.` is therefore never
   sent to the API, and the page never holds a token. No CORS entry is needed for `ops.`; Better Auth
   trusts the `ops.` origins (CSRF origin check on sign-in).
3. **Who gets in.** The server decides, as in spec 046: the Operator Flag (`AuthData.operator`, the support
   roster) **and** a second factor on this sign-in (TOTP or passkey, `operatorFactorSatisfied`); never inside
   an Impersonation Session. Anyone else gets `not_found`. The app shows "not on the roster" / "second
   factor required" from `GET /support/session`; it never decides access itself.
4. **API surface.** Operator-facing routes are exposed by the **support** service under
   `/support/operator/*` — support owns the roster, the flag + factor check and the operator logging. Data
   comes from the owning service's **internal** `/internal/ops/<service>/*` endpoints (`expose: false`),
   which return counts and states, never a person's name or a provider secret. Cross-tenant reads open one
   tenant context per academy (RLS stays on); a read model replaces the loop when academies exceed 500.
   Every operator read is logged with the operator id; every operator **write** is audited (`recordAudit`)
   with a reason and carries an idempotency key.
5. **Modules**, shipped in this order (each its own slice): Tenants · Subscriptions & revenue (this slice) ·
   Price books (20.17) · Payments ops (Connect balances, payouts, disputes, application-fee ledger —
   viewing and supporting payouts only; Academorix holds no academy money) · Technical ops (service health,
   failed jobs / dead letters with retry, cron runs, flags and config — absorbs 2.9) · Releases (versions,
   EAS Update channels, minimum version / force update) · Support & audit (tickets, grants, Enter, audit
   search — then the console's Operator view is removed).
6. **UI kit.** The operator app follows `apps/academorix/docs/src/internal/standards/ui.md`. Until the console's platform primitives
   (`ResourceTable`, `SummaryTable`, `EmptyState`, `notify`) move to a shared package, the operator app uses
   HeroUI Pro (`DataGrid`, `KPI`) and HeroUI directly; it does not copy console components.

## Architecture-guardian check

- Placement: operator UI is product presentation (`apps/`); data stays with its owners; `support` is the
  existing privileged cross-tenant surface named by tenancy.md ("explicitly privileged, audited platform-
  console endpoints"). No new service, no gateway in front of Encore — the Worker is a static-assets
  Worker that forwards to the same Encore gateway, like the console's head-meta Worker.
- Tenancy: no tenant from request input; cross-tenant reads only behind the flag + factor, per-tenant RLS.
- Not built: no admin framework, no second Encore app, no separate operator identity store.

## Consequences

- Rows 2.9 and 2.30 are closed by this app's modules; 20.19 tracks the remaining modules.
- Owner: DNS / Worker custom domain for `ops.` and `staging.ops.` (first deploy creates them); add the
  operator app to the CI web members and deploy workflows.
- An operator must have 2FA or a passkey before Ops opens; enrolment stays in the account's security page.

## Revival trigger

Revisit if operators need a native/desktop client, or if operator traffic needs its own backend (then a new
ADR, never a second Encore app inside this product).
