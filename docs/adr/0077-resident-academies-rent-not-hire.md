# 0077 — Resident academies, "rent not hire"

- Status: Accepted (owner rule, 20 Nov 2026; CTO decision, 26 Nov 2026, on ACA-1497: "the owner's three-point rule
  stands as written; the agent takes the next free ADR number; the tenancy-isolation reviewer runs the isolation
  review with an isolation test")
- Date: 2026-11-28
- Deciders: the owner (the rule); the CTO (numbering, review, sequencing after the 4 Dec Oryx start); Claude (the
  write-up and the first slice)
- Source: ACA-1497 (LV11, idea A15); venue income plan slice 6 (`docs/plans/venue-income-backend-2026-11-17.md`)
- Code: `services/platform/tenancy/resident-academies-rule.ts` (the rule, pure), `resident-academies.ts` (endpoints),
  migration 68, `resident-academies.test.ts` (the isolation test)

## Context

A venue academy often has another academy training on its pitches all season: a resident, who rents, rather than a
one-off hirer. Both academies are on the platform. That is the first time two tenants share a fact: a booking at the
host's venue made for the resident. Tenant isolation is the platform's strongest promise (ADR 0014, every
tenant-owned table RLS ENABLE + FORCE), so the owner set the rule before any code:

1. The **host academy sees only the booking**: the slot, the pitch and the resident academy's public name.
2. **Each academy keeps its own members.** No member, guardian or athlete data crosses between academies.
3. An **athlete's record is shared with another academy only with that athlete's guardian's consent for that
   academy**. The consent is recorded with who, when and the wording version.

## Decision

1. **One agreement, two rows, no cross-tenant policy.** A resident agreement is a row in each academy
   (`resident_agreements`, tenant-owned, RLS ENABLE + FORCE) under the same `rag_` id. Each row holds its own role
   (`host` or `resident`), the other academy's tenant id and public name, and the status. The server writes the other
   academy's row under that academy's own tenant context; no policy, view or query ever reads two tenants at once.
   `changed_by` names only a user of the row's own academy.
2. **Lifecycle.** The host invites by the resident's public workspace address; the resident accepts or declines;
   either side ends. Declined and ended agreements never reopen (a new invitation is a new agreement). At most one open
   agreement per pair. Unknown, inactive, sandbox and demo-mismatched academies answer `not_found` (no existence
   leak); different data regions are refused. Managing agreements needs `facilities.manage` on the academy root.
3. **Rule 1 in code.** `hostBookingView` is the only projection of a resident's booking the host receives:
   `startsAt`, `endsAt`, `pitchId`, `pitchName`, `residentName`. Any booking path built later passes through it.
4. **Rule 2 in code.** Nothing about members is read for, or written to, the other academy. `memberDataIn` (member
   public ids `ath_` `usr_` `per_` `stf_` `mem_` `gst_` `psp_` `led_` `rgn_`, or fields that hold a person's details)
   is the check the isolation test runs on both academies' answers.
5. **Rule 3 in code.** `resident_record_consents` lives in the resident academy (where the child belongs): the
   guardian (`usr_`), the child (`ath_`), the ONE host academy, the wording version and exact words, when, and a single
   withdrawal (when, by whom). A trigger forbids any other change. Only an active guardian of the child gives it; any
   active guardian of the child may withdraw it. `residentRecordShareAllowed` (internal) is the gate every sharing path
   asks first: the agreement is active and the newest complete consent for this child and this academy stands. A
   consent for another academy or another child never counts.
6. **Audit.** Each academy records its own fact (`resident.invited`, `.accepted`, `.declined`, `.ended`,
   `.record_consent_given`, `.record_consent_withdrawn`): ids, statuses and the wording version only, never a name.
7. **Isolation review.** The tenancy-isolation reviewer reviews the pull request against
   `resident-academies.test.ts`: a third academy lists and changes nothing; neither answer carries member data; the
   consent sits in the resident academy only; RLS fails closed on both tables.

## Consequences

- The booking itself (a facilities booking for a resident, rent through Pay) and the console screens build on this
  record; they reuse `hostBookingView` and the share gate instead of re-deciding the rule.
- A guardian's account erasure deletes their consent rows (sharing stops). Erasing an academy deletes its own rows;
  the other academy keeps its row with the last public name it saw.
- Personal data added: the consent ledger (guardian user id, athlete id, the host academy, wording, times) is in the
  root `AGENTS.md` PII table.
