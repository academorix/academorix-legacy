# safety — agent notes

- Rules live in `@academorix/domain` (`safety/*`); this service maps them onto rows. Don't
  re-derive pickup, ratio, RTP or consent logic here.
- Never store or log a pickup code's digits. Compare keyed hashes (`hashCode`).
- `safeguarding_cases` is readable only inside `withCases` / `raiseConcern` after the rota
  check. Never add a view, join or report over it; never widen the RESTRICTIVE policy.
- The read model is written only by the sync endpoints and event handlers — never from a
  public request body.
- Medical data does not live here: only the `medical_alert` flag (from medical's event).
- Read-only academy (trial ended, or unpaid past the dunning threshold): the safety acts carry
  `tags: ["safety-always"]` (`lib/read-only.ts` SAFETY_ALWAYS, owner rule: child safety is never
  locked by a plan or by billing) and keep working: `advanceSession`, `verifyPickup`,
  `reportIncident`, `advanceRtp`, `raiseConcern`, `updateSafeguardingCase`, `recordRtpClearance`,
  `sendEmergencyBroadcast`, `closeEmergencyBroadcast`, `revokePickupPerson`, `issuePickupCode`,
  `cancelPickupCode`, `setConsent`, `signOffIncident`, `acknowledgeEmergency`. Settings, credentials
  and `savePickupPerson` stay refused (the owner hasn't decided on adding collectors). Never tag
  set-up or administration; a new tag is added to the pinned list in `lib/read-only.test.ts`. A
  suspended academy refuses them all.
  - `setConsent` while read-only: a withdrawal of any kind goes through; a new grant only for
    `medical_sharing` (photos, video, marketing, AI, video analysis, data sharing, leaderboard
    names and skills challenges get the read-only answer).
  - `sendEmergencyBroadcast` sends the alert (intents + `safety-alert`) BEFORE any session is
    cancelled, in every state. Cancelling is best effort per session (a refusal is listed in
    `notCancelled` with `cancel_failed`, never thrown), and while read-only no session is cancelled
    at all (`academy_read_only`): cancelling is a bulk administrative act on the schedule, outside
    the safety list, even though a cancel gives units and money back. Remember: an internal call to
    another service's EXPOSED write runs that service's read-only guard with the caller's AuthData.
  - The hand-off goes to notifications in chunks of 500 (`emitIntentsOrThrow`); a failure fails the
    call ("The alert was not sent. Try again.", `safety_alert_not_sent`) and records
    `emergency.send_failed` (ids and counts). `emergency.sent` is recorded only by the hand-off that
    sets `notified_at`.
- Emergency broadcast states (migration 7): `notified_at` null = "Not sent" (stored, nobody told).
  Staff see it with "Send again" (`resendEmergencyBroadcast`, `safety-always`: hands the stored
  recipients off again, keyed per recipient, then runs the "cancel sessions" step the first send
  asked for, stored as `cancel_sessions`) and "Discard" (`discardEmergencyBroadcast`: sets
  `discarded_at` + `closed_at`, `emergency.discarded`; refused once sent; not tagged, so refused
  while read-only). Coaches' active alerts, `emergencyBroadcast` for a coach recipient,
  `myEmergencyAlerts`, `openAlerts`, `acknowledgeEmergency` and the roll-call figures all ignore an
  unsent alert; `closeEmergencyBroadcast` refuses one. `request_key` (unique per academy) lets a
  retry of the send find its broadcast after the idempotency record is gone. Rows stored before
  migration 7 count as notified at their send time.

## PII

| Data                                                    | Table                            | Class                | Notes                                                                                                                                                                                     |
| ------------------------------------------------------- | -------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Athlete names, date of birth, photo                     | `athletes`                       | pii                  | read model from people                                                                                                                                                                    |
| Guardian / staff / athlete names                        | `directory`, `staff`, `dsl_rota` | pii                  | display names only                                                                                                                                                                        |
| Pickup people: name, phone, photo reference             | `pickup_authorisations`          | pii                  | phone never shown to coaches; the photo is a `pickup_photo` file the guardians read, signed for the session coach / desk only inside the duty window (`pickupPersonPhoto`, access-logged) |
| Pickup code hash + last 2 digits                        | `pickup_codes`                   | internal             | the code itself is never stored                                                                                                                                                           |
| Collector name / description at the gate                | `pickup_events`                  | pii                  | append-only (trigger)                                                                                                                                                                     |
| Consent decisions (who, when, wording version for `ai`) | `consents`                       | pii                  | append-only                                                                                                                                                                               |
| Who viewed a child's data                               | `access_log`                     | pii                  | append-only                                                                                                                                                                               |
| Safeguarding cases (summary, notes, readers)            | `safeguarding_cases`             | **special**          | DSL rota only; restrictive RLS                                                                                                                                                            |
| Incident reports, return-to-play plans                  | `incidents`                      | **special** (health) | guardian, coaches of the athlete, console                                                                                                                                                 |
| Credential issuer + last 4 of the reference             | `credentials`                    | internal             | the certificate stays in documents                                                                                                                                                        |
| Emergency recipients + acknowledgements                 | `emergency_recipients`           | pii                  |                                                                                                                                                                                           |
