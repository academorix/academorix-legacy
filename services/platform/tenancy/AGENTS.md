# tenancy — agent notes

- Wiring only; rules live in `@academorix/domain` (scopes, structure, entities). Add a rule
  there, not here.
- `accounts` and `tenants` are the global registry (no RLS): a tenant row IS the tenant.
  Every other table is tenant-owned (RLS ENABLE + FORCE). `business_entities` is account-owned:
  its policy admits every academy of the same account.
- A node's path never changes on rename; it changes only on a move or a level migration, and
  each change is published so denormalised copies follow.
- Tenant and scope come from AuthData (`tenantCaller()`), never from input.

## PII

| Data                                            | Table                                                       | Class                                                                 | Notes                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Business legal name, address, VAT / CR numbers  | `business_entities`                                         | internal (company data; an individual sole trader's name is personal) | owners / admins only; mask tax numbers with `maskTaxNumber` in any list view |
| Account and academy names, slugs, brand colours | `accounts`, `tenants`                                       | public                                                                | shown in switchers                                                           |
| Academorix subscription: Stripe customer / subscription ids, status, period and trial dates, last payment failure time | `tenant_subscriptions` | internal | ids and dates only — no card or bank data (the card lives on Stripe, changed in its hosted portal); owners / `settings.billing.manage` |
| Academy theme (logo refs, colours, radius, font id, default mode) — spec 043 | `tenants.theme` | public | any member reads (`GET /tenancy/theme`); `settings.tenant.edit` writes; audited; no personal data |
| Academy country, starting language, plan        | `tenants.country`, `tenants.default_locale`, `tenant_plans` | internal                                                              | owners / admins; the plan is tenant-owned (RLS)                              |
| Trial attribution: analytics-consent flag, GA4 client id (pseudonymous browser id), pricing-card plan, first-touch `utm_*` codes; activation time, hours to activate; distinct athlete / session / issued-invoice ids seen during the trial; which nurture tips were sent or skipped | `trial_activations`, `trial_activation_signals`, `trial_nurture_sends` | internal | RLS ENABLE + FORCE. Client id + utm kept only with the founder's analytics consent; utm scrubbed (`[a-z0-9._-]`, no 7+ digit run). Sent to GA4 (consent only): plan, hours, utm — never a name, email, phone or Academorix id |
| Scope node names                                | `scopes`                                                    | public                                                                |                                                                              |
| Staff name, title, work e-mail, login id        | `structure_staff`                                           | pii                                                                   | published on `staff-changed` (safety, calendar-sync, scheduling, reports)    |
| Team profiles, seasons, settings pages          | `structure_teams`, `structure_seasons`, `scope_settings`    | public / internal                                                     | coach names travel in `team-changed` snapshots                               |
