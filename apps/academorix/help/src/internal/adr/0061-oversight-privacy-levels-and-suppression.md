# 0061 — Privacy levels A to D and suppression: officials never see a child's name

- Status: Proposed
- Date: 2026-11-16
- Deciders: owner (the "never a child's name" rule and the floor of 6 are his; the banding below an office
  awaits the DPO); Claude (design)
- Builds on: ADR 0010 (a pure rule that both sides need lives in a package), ADR 0030 (an organization must
  not become a cross-tenant way in)
- Related: ADR 0060 (the package), ADR 0057 (authority principal), ADR 0065 (audit of openings),
  `apps/academorix/docs/src/internal/policies/dpia-oversight.md`, `apps/academorix/docs/src/internal/specs/oversight-api.md` section 2

## Context

An authority supervises academies whose members are mostly children. It needs figures and, rarely, one record,
but it must never become a second, cross-tenant way into a child's data. The contract (`src/contracts`) and
the fixture already enforce this on sample data; the backend must enforce it on real data, and the academy's
figures job must apply the same rules before a figure leaves the academy. If the rules live only in the
fixture, `services/oversight` and the figures job would each re-write them.

## Decision

1. **Four levels** (spec section 2):

   | Level | What | Who |
   | --- | --- | --- |
   | A | Public register facts | anyone |
   | B | Compliance status, evidence an academy sent, adults by name | officials by role |
   | C | Aggregated counts and rates, suppressed | officials by role |
   | D | One named record, only inside an approved request view | the requester, after a second approval |

2. **Officials never see a child's name.** No response of level A to C has a field that could hold a child's
   identity (a contract test scans every answer). Even at level D a child is a masked reference
   (`ATH-•••• 7731`); the contract has no field for a name, and the identity an academy may show appears only
   in the academy's own secure view. Never at any level: safeguarding cases, medical data, messages, pickup
   people, photos of children.
3. **Named records only in an approved request view.** `createRequest` needs step-up, a second approver
   (never the asker; step-up again) and then the academy's own decision to share. The view opens for the asker
   or approver only, for 1 to 7 days from the first opening, with no download and a server-drawn watermark.
   Each opening is a write, logged three times (ADR 0065), shown to the academy, never cached on a client,
   never in a notification or an export.
4. **Safeguarding only as counts and times.** A count of alerts, never of cases; anyone but the safeguarding
   role sees an alert without its academy. Safety counts that are not counts of children (`SafetyCount`) are exact at an office
   or the whole jurisdiction and banded below that: `none` for 0, `under` for 1 up to the floor minus one
   (1 to 5 at a floor of 6), `atLeast` from the floor. **Pending the DPO** (open question 1 of the DPIA).
5. **Suppression** (`privacyFor`, `src/privacy/suppression.ts`). The floor is the larger of 6 and the
   authority's `minCount`; a rate needs the authority's `rateBase` (default 20).
   - `Count` under the floor is `suppressed` (`floor`, shown as "Fewer than 6" or the authority's number); when
     exactly one cell of a row or column is hidden, the next smallest is hidden too (`secondary`), repeated over
     a table until no row or column has exactly one hidden cell.
   - `Rate` is `tooFew` under the base and whenever it would give a hidden count back (the part or the rest is
     under the floor, but not 0).
   - `BandedCount`, as in point 4. Lists are never ordered by a number about children.
6. **At source and again at read.** The academy's figures job suppresses in the academy's context; the
   authority's store suppresses again when it reads, because secondary and rate suppression need the whole
   table and the official's reach. A figure never leaves the academy unsuppressed, and there is no live query
   into an academy.
7. **One pure module.** `@academorix/oversight-api/privacy` (`src/privacy/`) holds suppression, reach
   (`resolveReach`, `areasInReach`, `inReach`) and the person-in-text refusal. It is pure and
   dependency-free (`privacy/pure.test.ts` holds it to that); the fixture and `services/oversight` import it.
   Nothing copies a rule (ADR 0010).
8. **Words never hold a person.** Every free-text write refuses text that holds a person (`holdsAPerson`): a
   child reference, an email, six or more digits across separators in any script, a date of birth. The answer
   is `invalid_argument` with the stable code `oversight_person_in_text`; the portal's report is refused whole.
   A name cannot be recognised by a rule, so the field's hint and the writer's duty stay.
9. **Withheld results.** A call whose answer holds a named record, a secret or a signed link (`WITHHELD_CALLS`,
   21 calls) is kept out of react-query's mutation cache (`gcTime: 0`); the answer reaches the screen only
   through `mutate`'s callbacks, the promise or the hook's `data`. `useRequestView` has `gcTime: 0`.
10. **Exports carry the same cut.** A file is built from the rows the screen shows, after the same reach and
    suppression; a cut count is the words "Fewer than N", never a number. The guard `assertExportable` fails the
    job with `suppression_violation` and writes no file. Files live 24 hours; the log line 7 years.
11. **A filter that would isolate a suppressed group** is a refusal drawn as an answer, not an error: the
    participation view returns the last view it can show and `refused { reason: "group_too_small", asked,
    widen[] }`, because the screen draws the state and an error cannot carry the ways to widen. No call raises
    an error for it; the reason `suppressed_group` that was registered earlier is removed (16 Nov 2026).

## Consequences

- One implementation of the rules, tested once, run by the fixture, the service and the figures job.
- `assertExportable` (point 10) is in `./privacy` (`src/privacy/exportable.ts`), so the service imports it; the fixture's
  `exports-table.ts` calls it.
- Pattern refusal gives false positives and cannot see a name; accepted, with the field hints.
- Suppression hides real signal in small places; the floor is the authority's to raise, never to lower below 6.

## Alternatives considered

- **Suppression in screens.** Rejected (AGENTS rule 5 spirit; a screen could compute it back).
- **At source only.** Rejected: secondary suppression and reach cut need the whole table.
- **At read only.** Rejected: unsuppressed figures would leave the academy.
- **Noise (differential privacy).** Not chosen: authorities report exact figures above the floor; revisit with
  the DPO.
- **Name-recognition in free text.** Rejected: unreliable in fifteen languages; a false sense of safety.

## Revival trigger

The DPO's answers on banding and on legal basis; a second authority requiring a different rule shape.

## Open questions for the owner and the DPO

1. At which level does banding start, are the bands 0 / 1 to 5 / 6+, and do incident counts need banding?
2. Legal basis for the aggregate use of incident data (study 02, section 7).
3. ~~Move `assertExportable` into `./privacy` now?~~ Done (17 Nov).
