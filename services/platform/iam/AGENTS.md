# iam — agent notes

- Decisions are `@academorix/iam`'s. Add a permission to its catalog and a role bundle there;
  this service stores grants and serves decisions.
- Restricted permissions (safeguarding, medical, audit reveals) are never reached by `*`.
  A grant that confers one unconditionally can only be given by someone who holds it there.
- Every grant write bumps `grant_versions` for (tenant, subject) in the same transaction.
- Revocation is soft (`revoked_at`); nothing is deleted.
- Naming the safeguarding lead (ACA-2881, `dsl-nominations.ts`): the ONLY way to give `dsl` to someone
  who doesn't already hold it there. An owner / admin asks another active staff member; the role is
  given only when that person accepts in their own session with a fresh second factor. No self path,
  no round trip (`dsl-nominations-rules.ts`), one open request per academy, 7 days. `createGrant` keeps
  refusing `dsl` to anyone who doesn't hold it, and refuses a round trip even for a lead.
- Safeguarding-lead hardening (ACA-2885): the round trip walks offers AND direct `dsl` grants
  (giver to holder, revoked ones too). Any `dsl` grant (createGrant or an acceptance) to someone who
  asked or cancelled a request in the last 90 days is refused (`iam_dsl_confirm_required`) until a
  DIFFERENT academy-wide owner confirms it (`dsl-confirmations.ts`, `dsl_grant_confirmations`): never
  the giver, the grantee or whoever asked them; one grantee, one giver, one path, used once, 7 days;
  refusal and confirmation audited (ids, rule, outcome). Support sessions are refused on every
  safeguarding-lead write (`iam_dsl_support_session`). The hourly sweep (`dsl-nomination-sweep.ts`)
  closes run-out requests and tells the asker once. Candidates come from identity's active
  membership (`identity.activeMembers`), never from grants alone; notices go to owners and admins on
  the academy root only (`academyNoticeRecipients`), never a branch admin.
- Ops confirms in a one-owner academy (ACA-2885 s2, owner ruling 30 Nov): with exactly ONE academy-wide
  owner there is no different owner, so an Academorix Ops operator confirms the held-back `dsl` grant
  (`dsl-ops-confirm.ts`, internal `/internal/ops/iam/safeguarding-lead/*`, gated first by support's
  `safeguarding-lead-ops.ts`: roster `support`, fresh step-up, a reason). iam re-checks the operator,
  the step-up and the reason (`dsl-ops-gate.ts`), takes the academy from the confirmation record (a
  privileged read of its tenant id only), and refuses an operator in the grant or an owner
  (`iam_dsl_ops_confirmer_in_grant`) and any academy with 0 or 2+ owners
  (`iam_dsl_ops_confirm_not_single_owner`). Audited `dsl_grant.confirmed` / `confirm_refused` with
  `confirmedVia: ops`, the operator id and the reason. The grant counts an Ops confirmation only while
  the academy still has one owner and the operator is on the roster (`dsl-ops-roster.ts`, fail closed).
  The drawer wire carries `confirmedByOps`, `confirmedAt` and the roster name. HIGH, no flag.
- Safeguarding-lead drawer (ACA-2886): a request is for the `lead` or the `deputy`
  (`dsl_nominations.position`, migration 11); both accept the same way into the same `dsl` grant (the
  deputy covers when the lead is away), one open request per position and per person. Only staff with
  in-date safeguarding training (care/safety credentials via `safety.safeguardingTraining`) are
  offered, asked or accept (`iam_dsl_training_required`); `excluded` tells the drawer why the rest are
  left out. "Change": a new request for a held position leaves the holder until the new person
  accepts; the acceptance revokes only the grant the holder's own request gave
  (`replaced_grant_id`, `grant.revoked`, `iam.grant-changed`) and tells them (`replaced`).
- Chain hardening leftovers (ACA-2911): the academy's owner set and the notice recipients are the
  academy-wide owners / admins who are also ACTIVE members (`identity.activeMembers`, `dsl-store.ts`
  `activeMemberIds`): a removed member whose grant is still in force never confirms and is never told.
  An unreadable membership fails the owner read (never an empty owner set) and only empties a notice.
  `idempotent()` stores only successes, so a refusal is never replayed from the cache; a retried
  refusal whose confirmation request is still waiting (`reused`) skips the second owner notice behind
  the flag `iam.dslRefusalReplay` (`dsl-refusal-flag.ts`; on in development and staging, OFF in
  production; a failed read leaves it off).
- Owner rank (ACA-2894, `owner-rank.ts`, flag `iam.ownerRank`: on in development and staging, OFF in
  production until the staging run): a grant that gives owner rank (the `owner` role, a permission only
  the owner role holds, or a custom role holding one) is given only by someone holding the `owner` role
  over that node (in force, unconditioned, at or above it) in their own session; an admin never can,
  at any node. A refusal is `iam_owner_change_needs_owner` and is audited (`grant.refused`). For the
  90-day `dsl` confirmation, an owner whose every academy-wide owner grant was given in the last 90
  days by someone in the grant (giver, grantee, whoever asked them), or by such an owner, is not a
  different owner (`selfMadeOwners`; `iam_dsl_confirmer_self_made`; refusals audited
  `dsl_grant.confirm_refused`). A restricted grant (`dsl`, `owner`, `admin`, `medical`) never gets more
  time: `iam_grant_more_time_refused`, "Revoke this access and grant it again with the new end date"
  (catalogue text in 15 languages; revoke-and-regrant is the only path).
- Restricted grant conditions and who is the lead (ACA-2910): changing the conditions of a grant that
  confers a restricted permission once its conditions are set aside (`dsl`, `owner`, `admin`,
  `medical`) needs the right to give it: the caller holds those permissions at the grant's node
  (`conditionChangeRefusal`), so a non-holder can't swap `own-records` for `own-teams`. No one, holder
  or not, removes or swaps a condition (that widens it; revoke and give a new grant); a holder may add
  one. Refused `iam_you_cannot_give`, nothing written. Only a `dsl` grant on the academy root, in
  force and unconditioned, is the lead or deputy (`isDslHolderGrant`: `holdsDslRole`, `dslHolders`,
  candidates, "already a lead", whether an acceptance gives the grant). HIGH, no flag: it closes an
  escalation in shipped code, and a flag off in production would keep it open.
- Organization grants (BL 2.12, ADR 0030): `origin_account_id` tags a grant materialised from a
  tenancy organization role (`syncOrganizationGrant`, internal, AuthData bound per academy).
  Only that endpoint writes or revokes tagged grants by origin; it never touches a grant with
  `origin_account_id` null.

- Staff under 18 and volunteers (ACA-1372, CTO ruling 27 Nov, final 2 Dec; `staff-limits.action.ts`,
  `platform/service-kit/staff-limits.ts`): care/safety pushes a member's standing (`setStaffLimits`, internal) into
  `grant_versions.volunteer` / `adult_on` (migration 14; the day they turn 18, never a date of birth), bumping the
  version. `resolveGrants` reads it in its one PK read and, while it applies, passes the grants through
  `limitGrantData` AFTER the cache: every medical and payroll key, safeguarding case read / manage and message /
  community oversight and special reveals are dropped, role grants expanded first, so no role implies them; an 18th
  birthday lifts it without a write. `createGrant` refuses a grant that confers one unconditionally
  (`iam_grant_refused_staff_limits`); a coach role is still given (its on-duty medical card is dropped on resolve).
  Per academy: a limit in one academy never touches the member's grants in another. HIGH; the write is behind
  safety's `safety.staffStanding` flag, the strip has none (fails closed once recorded).

## PII

| Data                                     | Table    | Class    | Notes                                                                   |
| ---------------------------------------- | -------- | -------- | ----------------------------------------------------------------------- |
| Who holds which access, and why (`note`) | `grants` | internal | staff with `iam.grants.view`; notes may name people — keep them factual |
| Subject / creator user ids               | `grants` | internal | internal UUIDs never leave the API (public `usr_…`)                     |
| Organization a grant came from           | `grants.origin_account_id` | internal | the organization (`acc_…`) whose role it materialises; no personal data |
| Queued background-job input (ACA-2467): a staff import's CSV rows (names, emails, phones) and options, the starter's AuthData | `job_inputs` (migration 8, RLS ENABLE + FORCE, tenant from `app.tenant_id`) | pii | the owning job's academy only (its worker runs as the starter); never returned, logged or audited (ids and counts only); deleted when the job completes; after a failure kept (resumable) up to 24 h for \"Try again\", then deleted on a successful retry, the member's Discard or the 24 h purge (hourly `iam-job-inputs-sweep`, which also takes orphans; `lib/job-inputs.ts`) |
| Requests to be the safeguarding lead (ACA-2881): who asked whom (user ids), status, when, the `dsl` grant an acceptance gave; the position (lead or deputy) and the holder's grant a Change took back (ACA-2886, migration 11) | `dsl_nominations` (migration 9, RLS ENABLE + FORCE, tenant from `app.tenant_id`) | internal | owners / admins with `iam.grants.view` see the academy's open request with names read from identity per request (never stored); the person asked sees their own; never a case or a child; kept (closed requests feed the round-trip rule) until tenant erasure; audit records ids and the outcome only |
| The 90-day owner confirmations for the safeguarding lead role (ACA-2885): grantee, giver, the person refused, path, the request, status, who confirmed and when, the grant that spent it | `dsl_grant_confirmations` (migration 10, RLS ENABLE + FORCE, tenant from `app.tenant_id`); `dsl_nominations.expiry_noticed_at` | internal | owners / admins with `iam.grants.view` see the open ones with names read from identity per request (never stored); only an academy-wide owner who is not in it may confirm (in a one-owner academy, an Academorix Ops operator not in it, with a reason: ACA-2885 s2); never a case or a child; kept until tenant erasure; audit records ids, the rule and the outcome only |
