# 052 — Athlete & family invites (plan)

Tracker: TASKLIST 4.2 / L.22, 4.3, 4.6, BL 2.4. Owner: `services/academorix/academy/people` (+ `services/academorix/academy/onboarding`).
Supersedes the 4.1 pending-membership gate as the _only_ guard: identity's membership still has to be
active (a verified address), and now the guardian link itself has to be `active` too.

## Problem

Staff type a parent's address when they register a child. Until 4.1 that address got access at once;
4.1 held it back until the address was verified. That still lets the owner of a mistyped address
— who verifies _their own_ inbox — see a stranger's child. The person behind an address must claim the
child explicitly, and must be able to say "This isn't me".

## Model

### `guardian_links.status`

| Status                 | Meaning                                                                                   | Family access |
| ---------------------- | ----------------------------------------------------------------------------------------- | ------------- |
| `pending_claim`        | Staff linked an address; an invite is out. Nothing is granted.                            | none          |
| `pending_confirmation` | The guardian asked for the link themselves (registration, offer); waits for a verified address. | none          |
| `active`               | Claimed (invite accepted) or confirmed (address verified).                                | yes           |
| `suspended`            | Staff paused the link (custody dispute, mistaken link). Reactivate restores it.           | none          |

Rules (`services/academorix/academy/people/src/modules/athletes/services/core.service.ts`):

- A new link made by staff (create flow, quick-add, guardian upsert, CSV import) is `pending_claim` —
  unless the same guardian already holds an `active` link in this academy (a sibling of a claimed
  family), when it is `active` at once.
- A link made from the family's own request (registration accepted, offer accepted) is
  `pending_confirmation`; `identity.email-verified` (or a verified address at link time) makes it `active`.
- Only `active` links count anywhere: `access.ts` (`loadViewer` — every family read, consents,
  preferences), the `guardian-linked` event (iam's guardian role grant, safety's pickup read model,
  scheduling's calendar links) and its `childCount`, `athlete-registered.guardians`, marketing audiences.
- Migration backfill: every existing row becomes `active`. That keeps 4.1 semantics for old rows —
  an unverified guardian's identity membership is still `pending`, so they still see nothing.

### `family_invites` (tenant-owned, RLS ENABLE + FORCE)

`id` (`fin_`), `tenant_id`, `kind` (`guardian` | `athlete_self`), `athlete_ids uuid[]`,
`guardian_user_id`, `guardian_email`, `channel` (`email` | `paper`), `token_hash` (SHA-256 of the
token; the raw token is never stored or logged), `expires_at` (now + 7 days), `status`
(`sent` | `accepted` | `revoked` | `expired`), `resend_count`, `paper_reason`, `created_by`,
`created_at`, `updated_at`, `accepted_at`, `revoked_at`.

One open invite per (tenant, guardian): linking a second child to an invited guardian adds the child
to the open invite instead of mailing again.

The token is `<tenant public id>.<32 random bytes, base64url>`, the staff-invite shape (iam): the
tenant part only picks which academy's RLS-bound table is searched.

`family_invite_inbox` is global by design (ids only: invite, tenant, user) so a signed-in invitee with
no membership yet can list and accept their invites across academies (`GET /people/invites/mine`).

## Endpoints (`services/academorix/academy/people/src/modules/family_invites/actions/invites.action.ts`)

| Endpoint                                   | Who                                  | Notes                                                                                                          |
| ------------------------------------------ | ------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `GET /people/invites/preview/:token`       | public (rate-limited per network)    | academy name + logo + masked email, `status`; never a child's data. Expired / revoked / unknown → `not_found`. |
| `GET /people/invites/mine`                 | signed in                            | the caller's open invites across academies (academy name, child first names only — they are the caller's).    |
| `PUT /people/invites/:id/accept`           | the invitee                          | caller's user = invite's user and a verified address (magic-link / OTP sign-in); flips every pending sibling link; optional DOB check. Idempotent. |
| `PUT /people/invites/:id/decline`          | the invitee                          | "This isn't me": revokes the invite, removes the pending links, alerts staff (`people.manage`).                |
| `GET /people/athletes/:athleteId/invites`  | staff `guardians.manage`             | the chip: invited / claimed / suspended per guardian.                                                         |
| `GET /people/invites/to-chase`             | staff `guardians.manage`             | "Families to chase": open invites older than 48 h, or expired, in the caller's scope.                          |
| `PUT /people/invites/:id/resend`           | staff                                | new token (old one dies), new 7 days, max 5 resends / invite / day.                                            |
| `PUT /people/invites/:id/revoke`           | staff                                | invite can't be accepted; links stay `pending_claim`.                                                          |
| `PATCH /people/invites/:id/email`          | staff                                | wrong address: re-points the pending links to the new address's account and re-invites. Audited.              |
| `PUT /people/athletes/:athleteId/guardians/:userId/suspend` / `reactivate` | staff | link `suspended` ↔ `active` (reactivate of a never-claimed link returns to `pending_claim`).                    |
| `PUT /people/invites/:id/paper`            | staff                                | paper-form mode: the guardian signed on paper at the desk (reason required) — links `active`, invite accepted. |
| `POST /people/athletes/quick-add`          | staff `athletes.create`              | child name + DOB + gender + one guardian email → athlete at the caller's home scope, `pending_claim` link, invite. Runs the create flow (plan limit, duplicate check, audit). In `quick-add.ts` (the create flow imports `invites.ts`). Console: Athletes › Quick add (`useQuickAddAthlete`). |

Every write takes `Idempotency-Key`, is audited (ids and counts, never the token; email changes are
`pii`), and honours the caller's scope (the athlete must be visible to the caller at `guardians.manage`).

## Accept flow (web `/join/[token]`, app `join/[token]`)

1. Preview: academy name + masked address ("m•••@example.com").
2. "Continue": the app/web asks identity for a magic link (OTP) to that address — the invitee proves the
   inbox.
3. Signed in → `PUT …/accept`. A different signed-in account → `not_found` (no hint who it was for).
4. On accept: links → `active` (or `pending_confirmation` when the session's address isn't verified —
   the co-guardian rule never lets an unverified address in), membership added, `guardian-linked`
   published, existing active guardians of each child get a "new guardian" alert (name only).

## Onboarding (BL 2.4)

`services/academorix/academy/onboarding` subscribes to iam `grant-changed` (`given`): the subject's personal journey run
is created `not_started` (idempotent: one run per user + journey; replay creates no second run).

## Tests

- `people/family-invites.test.ts`: pending / suspended → zero family reads, no guardian role grant;
  accept (idempotent, sibling claim), decline, foreign account / expired / revoked → `not_found`;
  resend kills the old token; isolation (cross-tenant 404, RLS fail-closed on `family_invites`);
  quick-add (pending_claim link + invite, idempotent, `athletes.create`, valid email).
- `people/migrations.test.ts`: the new tables in the RLS lists.
- `onboarding/runs.test.ts`: the grant subscription creates one run; replay creates none.
