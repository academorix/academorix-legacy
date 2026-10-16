# tenancy — agent notes

- Wiring only; rules live in `@academorix/domain` (scopes, structure, entities). Add a rule
  there, not here.
- `accounts` and `tenants` are the global registry (no RLS): a tenant row IS the tenant.
  Every other table is tenant-owned (RLS ENABLE + FORCE). `business_entities` is account-owned:
  its policy admits every academy of the same account.
- A node's path never changes on rename; it changes only on a move or a level migration, and
  each change is published so denormalised copies follow.
- Tenant and scope come from AuthData (`tenantCaller()`), never from input.
- Organizations (BL 2.12, ADR 0011): `account_members` is global like `accounts` — every read is
  keyed on the caller's own user id or an organization they belong to; anything else is
  `not_found`. An organization role reaches an academy only as that academy's grant
  (`org-access.ts` → `iam.syncOrganizationGrant`, AuthData bound per academy); never add a
  cross-tenant policy or query for it. The roll-up (`academy_rollups`, `rollup_concerns`) is
  tenant-owned and read per academy; safeguarding is a count of `concern_raised` alerts, never a
  read of safety's cases.

## PII

| Data                                            | Table                                                       | Class                                                                 | Notes                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Business legal name, address, VAT / CR numbers  | `business_entities`                                         | internal (company data; an individual sole trader's name is personal) | owners / admins only; mask tax numbers with `maskTaxNumber` in any list view |
| Account and academy names, slugs, brand colours | `accounts`, `tenants`                                       | public                                                                | shown in switchers                                                           |
| Organization members (user id, role, reach, who added them) | `account_members` | internal | the member themself (switcher); the organization's owners / admins (member list, with name + email read from identity at request time, never stored here) |
| Academy roll-up figures (athlete count, overdue / collected amounts, safeguarding concern count) | `academy_rollups` | internal | counts and integer minor units only — no names; the organization's members for academies in reach; the safeguarding count to owners / admins only |
| Safeguarding concern alerts (alert dedupe key + time) | `rollup_concerns` | internal | ids and time only — no child, case or detail; only counted |
| Academorix subscription: Stripe customer / subscription ids, status, period and trial dates, last payment failure time | `tenant_subscriptions` | internal | ids and dates only — no card or bank data (the card lives on Stripe, changed in its hosted portal); owners / `settings.billing.manage` |
| Academy theme (logo refs, colours, radius, font id, default mode) — spec 043 | `tenants.theme` | public | any member reads (`GET /tenancy/theme`); `settings.tenant.edit` writes; audited; no personal data |
| Academy country, starting language, plan        | `tenants.country`, `tenants.default_locale`, `tenant_plans` | internal                                                              | owners / admins; the plan is tenant-owned (RLS)                              |
| Scope node names                                | `scopes`                                                    | public                                                                |                                                                              |
| Staff name, title, work e-mail, login id        | `structure_staff`                                           | pii                                                                   | published on `staff-changed` (safety, calendar-sync, scheduling, reports)    |
| Team profiles, seasons, settings pages          | `structure_teams`, `structure_seasons`, `scope_settings`    | public / internal                                                     | coach names travel in `team-changed` snapshots                               |
