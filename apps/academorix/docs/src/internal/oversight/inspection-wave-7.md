# Inspection spine, wave 7: close and after (web)

Source: `INSPECTION-END-TO-END.md`, spec `apps/academorix/docs/src/internal/specs/oversight-api.md` sections 12.4 and 12.5. Branch `feat/oversight-beta-demo`.
Wave 7 is the office's side after a visit closes: the review queue and the report card. (The integrity line asked at the sign-off
was built in wave 3.) Nothing was run: the tests are written for the final pass and the checks done are static.

## 1. What was built

| Piece | What | Where |
| --- | --- | --- |
| 1. Review queue | A tab under Inspections (`/inspections/reviews`) for officials with `can.reviewVisits`: closed visits the app flagged (started off site, answers too fast, evidence missing, a tamper signal, a long absence) come first, then clean ones picked at random; waiting and decided tabs, filter by flag, cursor paged. A visit is decided ONCE (accepted, needs a follow-up, escalated) in a sheet named in the address (`?decide=`), with a reason of 10 to 500 characters unless it is accepted, screened for a person on the phone and by the server; one intent key per decision | `screens/visit-reviews.tsx`, `components/visit-mode/review-sheet.tsx`, `lib/visit-reviews.ts` |
| 2. Report card | On the closed visit (phone, tablet and the officials' page): the integrity line the inspector gave (a declaration that would name a person is never printed), the time on site (the inspector's own read; for the office the timeline's analysis with the time the app was out of sight), and for officials who review visits what the app flagged and what the review decided, with a link to the queue | `components/visit-mode/report-card.tsx`, `lib/visit-report-card.ts` |

Words in en and ar; the queue route is in the accessibility scan; pure tests: `lib/visit-reviews.test.ts`,
`lib/visit-report-card.test.ts` (written, not run, each expectation traced by hand).

## 2. Assumed answers used (owner, still to confirm)

- Answer 8: one clean visit in ten is sampled and the same inspector does at most two visits in a row at one academy (the
  sampling share is the contract's `reviewSamplePct`, set in Settings, Visits; the in-a-row rule is wave 2's planning).

## 3. Rules that held

- A report card is facts and times, never a judgement of the inspector or the academy; nothing says where anyone was.
- Who reads what is the server's answer on the session (`can.reviewVisits`, the visit's own `canAnswer`); nothing is recomputed.
- The review of a visit is looked up in the first page of the queue (100 rows); when it is not there the card says it is not
  among those rows and links to the queue.

## 4. Open items

1. The queue has no filter by visit, so the report card's lookup reads one page; a contract read of one visit's review would make it exact.
2. No component tests for the new screens; their pure rules are tested.
3. The report card's integrity line shows what the closed report carries (`report.integrity`); the phone's offline report (a visit
   closed on the device and not yet sent) shows it only after it has been sent.

## 5. What the final pass looks at

In en and ar, light and dark, phone and tablet: the queue with a flagged visit and a sampled one, the decision sheet for each of the
three decisions (reason required except for accepted, a person refused), the decided tab, the empty states; the report card for
the inspector, for a reviewer and for an official with neither right (no card); RTL of every new string.
