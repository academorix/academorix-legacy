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

## Team coaches (row 2.38, 2026-10-17) — `team-coaches.ts`

The team page's coach list (tenancy `upsertTeam` → `team-changed` v1) is the **single source of
truth** for `coach` / `head_coach` grants on a team node; coach-scope reads (`lib/coach-scope.ts`
in people, scheduling, attendance) only ever see grants. Subscription `iam-team-coaches`: a listed
coach with a login gets a grant on the team node (head coach → `head_coach`, assistant → `coach`);
a coach removed from the list loses every coach-role grant on that node (an invite's too); an
archived team revokes them all. A grant for someone the list never named (an invite's team grant)
is left alone. Ordered by snapshot `revision` in `team_coach_sync` (RLS ENABLE + FORCE), applied in
one transaction with the grants, so redeliveries and stale snapshots are no-ops. Coaches without a
login are skipped until the next team save.

## Staff invites (BE-2, 2026-09-30) — `invites.ts`

`GET /iam/invites` · `POST /iam/invites` · `PUT /iam/invites/:inviteId/revoke` ·
`POST /iam/invites/accept`. Owners / admins (`iam.grants.manage` on the root) invite a coach /
head coach (on teams) or front desk by email; the email (notifications' transactional email:
Resend, Mailpit locally) links to `/invite/accept?token=…` on the console. Accepting needs the
signed-in account's email to match; it adds the membership (identity), the grant(s) and the staff
record (tenancy `joinStaff`). Open invites count against the plan's staff logins. Only a SHA-256
of the token is stored (`staff_invites`, RLS ENABLE + FORCE). Local only: `devInviteToken(email)`.

## Permission holders (OPS, 2026-10-03) — `holders.ts`

`POST /internal/iam/holders { permission, coversPath? }` — console users holding the permission
through an active console-role grant in the caller's tenant (ids + role only). Used for case
assignees. With `coversPath`, only grants at that path or an ancestor (the record's scope): the
staff push recipients of spec 054 B5 (expenses, registrations, incidents).

## Ownership transfer (ACA-2774) — `ownership-transfer.ts`, `ownership-grants.ts`

An owner hands the academy to someone else, so an owner can step down or delete their account
without leaving it ownerless. The rule is `@academorix/domain` `ownership-transfer.ts` (pure); the
grant facts are `ownership-grants.ts` (pure); an organization's transfer is tenancy's
`org-ownership-transfer.ts` (the same rule).

`GET /iam/ownership` · `GET /iam/ownership/candidates` · `POST /iam/ownership/transfers` ·
`POST /iam/ownership/transfers/:id/accept` · `…/decline` · `…/cancel` ·
`POST /internal/iam/ownership/release` (tenancy, an organization's transfer).

- **Offer.** A direct owner (an owner grant on the root given here; one who owns it through the
  organization hands the organization over instead) picks an admin over the whole academy who is an
  active member with a verified address, and confirms with a fresh **strong** step-up (an
  authenticator code, a backup code or a passkey; never the emailed code; `requireFreshStrongSecondFactor`).
  Nothing changes. One open offer per academy (`ownership_transfers`, a partial unique index); it
  lapses after 7 days (read from the clock; the next offer marks it `expired`). The admin is told
  (`account.ownership_transfer`, in-app + email); the owner gets a security mail on their own account.
- **Accept.** Only the admin offered it, from their own session, with their own strong step-up. Both
  people are re-read at that moment (the offerer still owns it directly; the admin is still an
  admin, a member, verified). One transaction with the offer row locked: the new owner grant; the
  old owner's direct owner grant and their direct `settings.billing.manage` /
  `settings.ownership.transfer` grants revoked (the billing contacts are the holders of
  `settings.billing.manage`, so they move with the owner role); then `admin` (default: they keep
  admin) or `leave` (every role they hold here directly goes; a family persona is not a grant and
  stays). Both get a security mail and event (identity `ownership-change.ts`); the audit log gets
  `ownership.accepted` plus each `grant.given` / `grant.revoked`.
- **Decline / cancel.** The admin says no, or the offerer withdraws it; the other person is told.
  No step-up: saying no hands nothing over.
- **The owner role on the ordinary grant paths** (`api.ts`). Only an owner gives the owner role (a
  co-owner), edits an owner grant or takes one away; never with an end date or conditions; never the
  academy's last owner (`iam_last_owner`). The owner-only permission `settings.ownership.transfer`
  is never a grant of its own, never in a custom role and never reaches an API key
  (`@academorix/iam` role-only.ts `OWNER_ONLY_PERMISSIONS`; a direct grant given before is dropped at
  resolve). Before, an admin (who holds `iam.grants.manage`) could give themself the owner role or
  that permission, or take the owner's grant away. Giving, editing or removing an owner grant asks
  what a transfer asks: a person signed in as themself (never a support session, an API key or a
  job: `iam_ownership_person_only`) with a fresh strong step-up (`step_up_required`, or
  `step_up_authenticator_required` for an account with no authenticator or passkey). AuthData the
  server built itself (a seed, a test world: a session method with no session id, which the
  authHandler never produces) has no person to prove a factor and passes, as for the enrolment rule.
  A given or removed owner grant is told by security mail (identity `ownership-change.ts`): the
  person (`ownership.received` / `ownership.removed`) and every other owner of the academy
  (`ownership.owners_changed`).
- **Account deletion** (identity `account-deletion.ts`) is refused only for the SOLE owner of an
  academy (`rootOwners`) or an organization (tenancy `soleOrganizationOwner`).

**Threat model.** A stolen session, or a mailbox alone, hands the academy away: refused (a strong
step-up on both sides; never in a support session, with an API key or a job's AuthData). The same
stolen session adds an owner through the grant form and then, from that owner's own session,
removes the real one: refused (the owner-role grant paths ask the same strong step-up), and the real
owners are told by security mail of any owner given or removed. An admin makes themself owner:
refused on every grant path. The offerer approves their own offer, or a
stranger takes it: only the person offered it, by the session's own user id; anyone else is told
not found. A replay or a race: the idempotency key answers a replay; the offer row is locked and
must still be pending in the deciding transaction; one open offer per academy. A guest receives
ownership: only an admin may, and an admin is a role a guest of an organization that requires single
sign-on never holds (ACA-2676's guest rule refuses it at grant time and at sign-in). One academy
reads or decides another's offer: RLS ENABLE + FORCE on `ownership_transfers`, every read under the
caller's tenant (`ownership-transfer.test.ts` isolation case).

Behind `identity.ownershipTransfer` (a kill switch: off, or unreadable, and the exposed endpoints
answer not_found; the owner-role guards hold whatever it says). On in development and staging; OFF in
production until the console's offer and accept screens exist (design first, ACA-2786 item 2: no
board yet, so this wave built no screen) and the staging run.

