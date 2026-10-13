# iam

Grants (a role or one permission on a scope path; a grant covers every descendant), the
grants cache behind the authHandler, and `check()` through `@academorix/iam` — the catalog,
roles and conditions live there.

| Endpoint       | Method | Path                     | Auth     | Notes                                                                                        |
| -------------- | ------ | ------------------------ | -------- | -------------------------------------------------------------------------------------------- |
| `listGrants`   | GET    | `/iam/grants`            | yes      | `iam.grants.view`; cursor; limited to the caller's granted paths                             |
| `getGrant`     | GET    | `/iam/grants/:id`        | yes      | not_found across tenants / outside grants                                                    |
| `createGrant`  | POST   | `/iam/grants`            | yes      | `iam.grants.manage` on the node; subject is an active member (else `not_found`); no escalation of restricted permissions; `Idempotency-Key` |
| `updateGrant`  | PATCH  | `/iam/grants/:id`        | yes      | expiry, note, conditions; `Idempotency-Key`                                                  |
| `revokeGrant`  | PUT    | `/iam/grants/:id/revoke` | yes      | soft, idempotent                                                                             |
| `check`        | POST   | `/iam/check`             | yes      | the server's answer for the caller                                                           |
| `resolve`      | POST   | `/internal/iam/resolve`  | internal | grants + grantedPaths + version for AuthData                                                 |
| `grantFounder` | POST   | `/internal/iam/founder`  | internal | self-serve sign-up: `owner` on the root for the caller, only while the academy has no grants |

**Plan limit.** `createGrant` of a staff role (anything but guardian / parent_guardian / athlete)
to a user who holds none yet counts a new staff login against the academy's plan
(`tenancy.planLimits`; Free: 1) — `failed_precondition` + `plan_limit` past it (`founder.ts`).

**Cache.** `grants_cache` (Redis) per (tenant, user) holds the grants with the version they
were read at. Every write bumps `grant_versions`; `resolve` reads the version row (one PK
lookup) and uses the cache only while it matches.

Subscribes to `scope-changed` (`moved`) and rewrites `scope_path` of affected grants.
Publishes `audit-recorded` (`grant.given`, `grant.changed`, `grant.revoked`).

`scope-predicate.explain.test.ts` pins the plan of the scope predicate (BitmapOr over GiST).

## Staff invites (BE-2, 2026-09-30) — `invites.ts`

`GET /iam/invites` · `POST /iam/invites` · `PUT /iam/invites/:inviteId/revoke` ·
`POST /iam/invites/accept`. Owners / admins (`iam.grants.manage` on the root) invite a coach /
head coach (on teams) or front desk by email; the email (notifications' transactional email:
Resend, Mailpit locally) links to `/invite/accept?token=…` on the console. Accepting needs the
signed-in account's email to match; it adds the membership (identity), the grant(s) and the staff
record (tenancy `joinStaff`). Open invites count against the plan's staff logins. Only a SHA-256
of the token is stored (`staff_invites`, RLS ENABLE + FORCE). Local only: `devInviteToken(email)`.

## Permission holders (OPS, 2026-10-03) — `holders.ts`

`POST /internal/iam/holders { permission }` — console users holding the permission through an
active console-role grant in the caller's tenant (ids + role only). Used for case assignees.

