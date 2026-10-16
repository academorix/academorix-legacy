# tenancy — agent notes

- Wiring only; rules live in `@academorix/domain` (scopes, structure, entities). Add a rule
  there, not here.
- `accounts` and `tenants` are the global registry (no RLS): a tenant row IS the tenant.
  Every other table is tenant-owned (RLS ENABLE + FORCE). `business_entities` is account-owned:
  its policy admits every academy of the same account.
- A node's path never changes on rename; it changes only on a move or a level migration, and
  each change is published so denormalised copies follow.
- Custom domains (`custom_domains`, tenant-owned) carry the Cloudflare for SaaS hostname id and
  TLS status; Cloudflare calls are best effort and never undo a verification. The public
  `GET /tenancy/workspace-by-host` reads one verified row through the SELECT-only
  `custom_domains_host_lookup` policy (`app.lookup_host`) — never a cross-tenant read.
  Secret `CloudflareCustomHostnameToken` + `cloudflareZoneId` (env-config) are set by a human.
- Tenant and scope come from AuthData (`tenantCaller()`), never from input.
- Organizations (BL 2.12, ADR 0011): `account_members` is global like `accounts` — every read is
  keyed on the caller's own user id or an organization they belong to; anything else is
  `not_found`. An organization role reaches an academy only as that academy's grant
  (`org-access.ts` → `iam.syncOrganizationGrant`, AuthData bound per academy); never add a
  cross-tenant policy or query for it. The roll-up (`academy_rollups`, `rollup_concerns`) is
  tenant-owned and read per academy; safeguarding is a count of `concern_raised` alerts, never a
  read of safety's cases.
- Closing an academy (docs/policies/tenant-erasure.md, ADR 0018): `closure` / `close` /
  `close/cancel` in `erasure.ts`, the hourly sweep and `recordErasureStep` in `erasure-run.ts`.
  `tenants` carries `status` closing → erasing → erased plus the closure facts. A service erases
  only after `erasureClearance` says erasing (never on the message alone); `ERASURE_SERVICES`
  lists every service with a database — add a new one there in the same change that gives it a
  `tenant-erasure.ts`. An erasing / erased academy must never appear in an organization view or
  receive a roll-up row (`GONE_STATUSES`, `status NOT IN ('erasing','erased')`). Any new
  tenant-owned table is deleted by the generic pass; one kept on purpose goes in the plan's `keep`.

## PII

| Data                                            | Table                                                       | Class                                                                 | Notes                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Business legal name, address, VAT / CR numbers  | `business_entities`                                         | internal (company data; an individual sole trader's name is personal) | owners / admins only; mask tax numbers with `maskTaxNumber` in any list view |
| Account and academy names, slugs, brand colours | `accounts`, `tenants`                                       | public                                                                | shown in switchers                                                           |
| Organization members (user id, role, reach, who added them) | `account_members` | internal | the member themself (switcher); the organization's owners / admins (member list, with name + email read from identity at request time, never stored here) |
| Academy roll-up figures (athlete count, overdue / collected amounts, safeguarding concern count) | `academy_rollups` | internal | counts and integer minor units only — no names; the organization's members for academies in reach; the safeguarding count to owners / admins only |
| Safeguarding concern alerts (alert dedupe key + time) | `rollup_concerns` | internal | ids and time only — no child, case or detail; only counted |
| Academorix subscription: Stripe customer / subscription ids, status, period and trial dates, last payment failure time | `tenant_subscriptions` | internal | ids and dates only — no card or bank data (the card lives on Stripe, changed in its hosted portal); owners / `settings.billing.manage` |
| Custom domain hostnames, DNS verification tokens, Cloudflare hostname id + TLS status | `custom_domains` | internal | owners / `settings.tenant.edit`; the token is shown only to them; the hostname → workspace slug lookup is public (the slug is the public workspace address) |
| Academy theme (logo refs, colours, radius, font id, default mode) — spec 043 | `tenants.theme` | public | any member reads (`GET /tenancy/theme`); `settings.tenant.edit` writes; audited; no personal data |
| Academy country, starting language, plan        | `tenants.country`, `tenants.default_locale`, `tenant_plans` | internal                                                              | owners / admins; the plan is tenant-owned (RLS)                              |
| Scope node names                                | `scopes`                                                    | public                                                                |                                                                              |
| Staff name, title, work e-mail, login id        | `structure_staff`                                           | pii                                                                   | published on `staff-changed` (safety, calendar-sync, scheduling, reports)    |
| Team profiles, seasons                          | `structure_teams`, `structure_seasons`                      | public / internal                                                     | coach names travel in `team-changed` snapshots                               |
| Settings pages' values, academy theme           | Settings Service keys `pages.values`, `branding.theme` (legacy `scope_settings`, `tenants.theme` until moved) | public / internal | written only by `pages.ts` / `theme.ts`; history + audit come from the framework; the sweep `tenancy-move-themes` empties the column |
| Closure facts (who closed it, the operator's written reason, dates, retention snapshot) | `tenants` (`closure_*`, `erasure_*`) | internal | the reason is shown to owners / admins; kept on the tombstone |
| Erasure progress (service, row counts, table names, dates — never content) | `tenant_erasure_steps` (global, code-enforced) | internal | operators (Operator Console overview); survives the academy it describes |
| Scope-node set-up runs (backlog 14.15) | `workflow_runs` / `workflow_steps` / `workflow_outbox` (RLS), `workflow_tenants` (global, ids only) | internal (actor name is personal) | input = the scope id; "Started by" = the member who created the node, shown to `workflows.view` staff; deleted after 30 days (failed: 90) and on erasure |
