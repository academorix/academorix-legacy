# DPIA note: shift handover, training hours, mileage claims (F2, ACA-1507)

Date: 29 Nov 2026. Status: owner decision of 28 Nov 2026 (FIG-88: every pending privacy review is
agreed); the privacy lead records the owner's sign-off. Parent documents: `dpia-pilot-child-data.md`
and the workforce, safety and finance rows of the PII table in `AGENTS.md`. Every piece is behind
its own flag, off in every environment until an operator turns it on for one academy.

## 1. Shift handover at clock-out (`workforce.handover`, needs the `workforce` module)

- **What:** at the end of a shift a staff member leaves the next person four checks (keys returned,
  pickups all done, an issue to report, equipment back in store) and a short note (at most 1,000
  characters). One per person per shift.
- **Whose data, who sees it:** the author's words about the venue and the shift. The author, the
  recipient and `workforce.view` holders whose venue reach holds the venue. The recipient is another
  active staff member of the academy, or the venue's next shift: everyone with a live (not released)
  assignment on a shift that is not cancelled at the same venue, starting from an hour before the
  handed-over shift ends until 12 hours after; the first of them to open it marks it read. Nobody at
  another venue or outside that window sees it. Families never see it.
- **A child's health:** never in a handover. The server refuses a note that names a child's health or
  an injury (a short word list in English, Arabic and Russian); the screen sends the person to an
  incident report. A note may name a child for a pickup fact ("waited until 17:50, bay 4").
- **Audit:** ids, the four checks and whether a note was written; never the note's words.
- **Retention:** 90 days, then the daily purge (`workforce-handover-retention`) deletes it.
- **Erasure:** the author's account erased deletes their handovers; on a recipient's or reader's,
  their link is cleared. Erasure never widens who reads a handover: only one the author sent with
  no recipient goes to the venue's next shift (recorded as `to_next_shift` when sent), so one
  written to a named person whose account is erased stays with its author and `workforce.view`
  holders. Closing the academy deletes every row.
- **Notification:** none is sent; the staff app's Today shows a handover waiting to be read.

## 2. Training hours against a credential (`safety.trainingHours`)

- **What:** minutes of a course logged toward the staff credential it renews, with a short course
  title, the day and an optional certificate file; the academy may set the minutes a credential needs.
- **Whose data, who sees it:** the staff member (for their own credential) and `safety.manage`. The
  credential keeps the last 4 of its reference only; a certificate is a private `staff_credential`
  file (signed URL, the uploader and safety staff), never a public URL or a number in a field.
- **Audit:** minutes, the day and ids; never the course title or the file.
- **Retention and erasure:** with the credential (kept as part of the academy's safety record, as
  credentials are); deleted with the credential and with the academy.

## 3. Mileage claims (`finance.mileageClaims`, behind the `expenses` module)

- **What:** a journey from one place to another, one way or there and back, claimed by a staff member
  for themself at the academy's rate a km. The amount is the server's, in integer minor units.
- **Location:** two place names (an academy venue's id when picked) and the road distance in whole
  metres. No coordinate, no route and no trail is ever read or stored.
- **Whose data, who sees it:** the claimant (their own claims only) and `expenses.view` holders in the
  claim's branch, as every reimbursement. Four-eyes approval applies (never the claimant).
- **Audit:** the distance, the trip, the rate and the amount; `expense.submitted` as for any claim.
- **Retention and erasure:** as the expense (finance records); the journey row is deleted with it.

## Residual risks

- A note is free text: the word list stops the obvious health words, not every phrasing. The screen
  says it plainly under the note, and the audit never copies the words.
- A claimed distance is the claimant's figure; the approver sees both places and the distance, and the
  claim follows the academy's approval threshold.
