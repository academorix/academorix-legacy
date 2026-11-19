# 0030 — Organizations above academies: members layered on per-academy grants, an event-fed roll-up

- Status: Accepted (billing per organization vs per academy: open, owner decision)
- Date: 2026-10-16
- Amended by: ADR 0050 (2026-11-16, the website revamp: see its sections for this record)
- Deciders: the owner (plan approved 2026-09-30, `docs/LAUNCH-PLAN.md` "Organizations and academies, Stripe-style"); Claude (design)
- Row: `REMAINING-TASKS.md` 2.12

## Context

The data model already had the shape: `accounts` (`acc_…`) is the organization, `tenants` (`ten_…`) are
its academies, and `business_entities` are shared across the academies of one account. What was missing:
who belongs to an organization (not just to one academy), a switcher that lists organizations and their
academies, creating an academy inside an organization (or as a new one), moving an academy between
organizations, and an organization home rolling up headline figures across academies.

The constraint that shapes everything: **the academy is the isolation boundary**. Every tenant-owned table
is RLS ENABLE + FORCE on `app.tenant_id`, and authority inside an academy is that academy's iam grants.
An organization must not become a second, cross-tenant way in.

## Decision

1. **`tenancy.account_members`** (global registry like `accounts` / `tenants`, code-enforced): one row
   per (organization, user) with a role — `owner | admin | viewer` — and a reach (`academy_ids`, null =
   every academy, always null for an owner). Rules (who may do what, reach, never ownerless, admins manage
   viewers only, money never summed across currencies) are `@academorix/domain` `organizations.ts`. The
   caller's role is read by their own user id from AuthData; an organization they don't belong to answers
   `not_found`.

2. **Layered on per-academy grants, not beside them.** An organization role materialises in each academy
   in reach as the academy membership (identity) plus ONE iam grant of the matching role on the root,
   tagged `grants.origin_account_id` (iam migration 3). tenancy drives it through the internal
   `iam.syncOrganizationGrant`, bound by AuthData built for that one academy. Changing or removing the
   organization role revokes exactly the tagged grants; a grant the academy gave directly (founder,
   Access UI, invites) is never touched. So the authHandler, the grants cache, `can()` and RLS work
   unchanged: there is no organization-level permission check inside an academy and no cross-tenant
   policy. The academy's plan still counts an organization member as a staff login; an academy without
   room is reported back (`skipped`), the others apply.

3. **Endpoints** (tenancy `organizations.ts`): `GET /me/organizations` (switcher; members see the
   academies in reach, everyone else sees an organization only through their own academy memberships and
   with no actions), `POST /organizations`, `PATCH /organizations/:id`, `POST /organizations/:id/academies`
   (the sign-up flow inside the organization; members reaching every academy get access), `POST /academies`
   (a new organization + academy, exactly sign-up), `POST /organizations/:id/academies/move` (owner of both
   organizations; the academy's own business entities move with it, refused while an entity is shared with
   another academy of the old organization), members list / add (by email; an unknown address gets an
   unverified account, so no existence leak) / change / remove-or-leave, and `GET /organizations/:id/home`.

4. **The roll-up is an event-fed read model, read per academy.** `tenancy.academy_rollups` (tenant-owned,
   RLS) holds one row per academy: active athletes, overdue invoices and amount, collected in 30 days,
   safeguarding concerns raised in 30 days. Events mark a row dirty (commerce `invoice-changed`, people
   `athlete-registered` / `enrollment-changed`, safety `safety-alert` `concern_raised`); a 10-minute cron
   recomputes dirty and hour-old rows from reports' own event-fed read models (`reports.academyRollupFigures`,
   counts and integer minor units for the bound academy). The home reads each academy under its own tenant
   context and sums with `rollupTotals` (money per currency only).

5. **Safeguarding is a count of alerts, never a read of cases.** safety forbids any report over
   `safeguarding_cases`, so the roll-up counts `concern_raised` alerts (ids + time in `rollup_concerns`)
   of the last 30 days instead of "open cases", and shows the number to organization owners / admins only.

6. **Backfill without widening access.** A 6-hourly sweep makes a user owner of a memberless organization
   only when they own the root of every academy in it — becoming organization owner then gives nothing new.
   Anything else stays memberless (its academies still show in the switcher through memberships).

## Consequences

- A founder's own academy keeps their direct owner grant even if they are later demoted in the
  organization: the academy gave it. Removing it is an academy decision (Access).
- Removing an organization member leaves their academy memberships (as for any revoked staff grant);
  without a grant they see nothing there.
- Each academy created in an organization still starts its own 15-day Pro trial and its own plan
  (`tenant_plans`), because billing per organization is not decided (below).
- Organization-level changes have no single audit stream: grant changes are audited in each academy by
  iam, renames and moves as `settings.updated` / `academy.moved` in each affected academy; organization
  creation and member changes are logged (ids only).
- The console (Stripe-style switcher, the two-option "Create a new academy" dialog, organization home,
  organization members) and the `@academorix/api` hooks are built on these endpoints separately.

## Open

- **Billing (owner):** plan per academy (today) or per organization with per-academy limits
  (recommendation in the plan: per organization). Until decided, per academy — which also means each new
  academy in an organization gets its own trial.

## Revival trigger

Billing per organization is decided, or a regulator / customer needs an organization-level audit stream.
