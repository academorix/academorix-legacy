# safety — agent notes

- Rules live in `@academorix/domain` (`safety/*`); this service maps them onto rows. Don't
  re-derive pickup, ratio, RTP or consent logic here.
- Never store or log a pickup code's digits. Compare keyed hashes (`hashCode`).
- A code releases only while its issuer is a CURRENTLY linked guardian per people (`people.releasingGuardiansInternal`,
  the source of truth) with their own pickup row unrevoked; people can't be asked = nothing released (ACA-2769).
  A guardian's link ending cancels their live codes and suspends the people they added (`pickup-access-end.ts`).
  The desk answer for such a code is "Code no longer valid" (no reason, no name).
- `safeguarding_cases` is readable only inside `withCases` / `raiseConcern` after the rota
  check. Never add a view, join or report over it; never widen the RESTRICTIVE policy.
- No safeguarding lead (`no-lead.ts`, owner review 2026-11-15): a concern raised while the rota is
  empty reaches no reader. The receipt says so (`noLead`, `ownerTold`; never "routed to the
  Designated Safeguarding Lead"), and the academy's owners and admins (holders of
  `settings.tenant.edit`) get `account.no_safeguarding_lead`: fixed wording, no child, no case, in-app
  and email only, repeated daily by the `safety-no-lead-reminder` cron while a case has no reader and
  at once when the last lead is removed (`onGrantChanged`). The cron runs hourly (ACA-3101 s6): 07:00
  UTC is the daily run for every academy; other hours rerun only academies whose run failed (retry
  mark `noLeadRetries`, 26 h), and each failure alerts Ops (`safeguarding_reminder.check_failed`,
  counts only, at most hourly). When the run can't list academies at all (ACA-3115), Ops gets one
  platform-level `safeguarding_reminder.run_failed` (no academy; run time + error class; at most
  hourly; via support's internal `opsPlatformAlert`) and the run mark `noLeadRunRetry` makes the next
  hour the whole daily run again. A late-pickup or incident notice that falls back to the whole lead
  rota alerts Ops too (`safeguarding_notice.sent_to_whole_rota`, the rota count only). Only a COUNT of open cases is read; owners
  and admins still cannot read a case. The operator console's "No safeguarding lead" attention item
  comes from `leadlessTenants` (ids only).
- The read model is written only by the sync endpoints and event handlers — never from a
  public request body.
- Medical data does not live here: only the `medical_alert` flag (from medical's event).
- Read-only academy (trial ended, or unpaid past the dunning threshold): the safety acts carry
  `tags: ["safety-always"]` (`lib/read-only.ts` SAFETY_ALWAYS, owner rule: child safety is never
  locked by a plan or by billing) and keep working: `advanceSession`, `verifyPickup`,
  `reportIncident`, `advanceRtp`, `raiseConcern`, `updateSafeguardingCase`, `recordRtpClearance`,
  `sendEmergencyBroadcast`, `closeEmergencyBroadcast`, `revokePickupPerson`, `issuePickupCode`,
  `cancelPickupCode`, `setConsent`, `signOffIncident`, `acknowledgeEmergency`, and
  `savePickupPerson` (a guardian naming who may collect their own child; owner decision
  2026-11-14). Settings (pickup rules included) and credentials stay refused. Never tag
  set-up or administration; a new tag is added to the pinned list in `lib/read-only.test.ts`. A
  suspended academy refuses them all.
  - `setConsent` while read-only: a withdrawal of any kind goes through; a new grant only for
    `medical_sharing` (photos, video, marketing, AI, video analysis, data sharing, leaderboard
    names and skills challenges get the read-only answer).
- First-use family consent (owner decision 27 Nov 2026, `family-consent.ts`; domain
  `safety/family-consent.ts`): every guardian gives it once, before using the apps. It lives in
  `consents` as kind `data_processing` (one row per child under 18, by the guardian, with
  `text_version` = `FAMILY_CONSENT_VERSION` and `channel` mobile | console; never the text) and is
  NOT a Consent Centre kind (`consentEntries` reads only those; `familyConsentEntries` reads it).
  The latest decision for a child stands (read in a fixed order, time then id; at the same instant a
  withdrawal stands over a yes, then the greater id); a yes to an older version is "ask again". The
  apps send the version bundled with their words, never the one the status reports, and offer
  "update the app" / "reload" instead of Agree when the two differ. Until it is a
  current yes, `aiConsents`, `videoConsents`, `skillsConsents` and `familyConsents` answer no for
  the child (an adult athlete is never gated), so video analysis, Academorix AI and wearables never
  process the child's data. `GET /safety/family-consent` is the caller's own state (`blocking` is
  the answer the apps rely on); `GET /safety/admin/family-consents` is read-only for console staff
  (`console.access`, scoped by the child's node) and lists the same children the gate counts (every
  child under 18 not archived, pending ones included). A child means a readable birth date under 18
  (`consentAge`, fails closed, ACA-2584): an athlete whose birth date is missing or unreadable is not
  in the gate or the report, gets no row (a guardian with no child to record for is refused,
  `safety_consent_age_unreadable`; adults only, `safety_adult_decides_consent`) and every gated
  feature answers no for them whatever the ledger holds; withdrawing still covers them.
  The block is temporary for every athlete people has a date for (ACA-2584 f2, `dob-resync.ts`):
  `POST /internal/safety/birth-dates/resync` (internal, never exposed, no cron, not a migration)
  fills each EMPTY copy (archived aside) from `people.athleteFacts`, per academy in `withTenant`,
  under the athlete's lock and only `WHERE btrim(date_of_birth) = ''`, so a set value is never
  replaced and a rerun changes 0. `dryRun: true` counts only. A real run that filled anything
  records `consistency.athlete_birth_dates_resynced` (counts only); logs carry tenant ids and
  counts, never a date. Run it per environment after the fail-closed change is deployed there.
  Give and withdraw are not `safety-always`: while
  the academy is read-only they get the read-only answer and the status says `canRecord: false`.
  Consent is the guardian's own act (CTO ruling 28 Nov 2026): inside a support session
  (`actingFor`) give and withdraw are refused (`safety_consent_not_in_support_session`) before
  anything is read or written; reading the state in a session stays allowed.
  - `sendEmergencyBroadcast` sends the alert (intents + `safety-alert`) BEFORE any session is
    cancelled, in every state. Cancelling is best effort per session (a refusal is listed in
    `notCancelled` with `cancel_failed`, never thrown), and while read-only no session is cancelled
    at all (`academy_read_only`): cancelling is a bulk administrative act on the schedule, outside
    the safety list, even though a cancel gives units and money back. Remember: an internal call to
    another service's EXPOSED write runs that service's read-only guard with the caller's AuthData.
  - The hand-off (`emergency-handoff.ts`, ACA-2190) goes to notifications in recipient order, chunks
    of 25 (`HANDOFF_CHUNK`), each keyed per broadcast and recipient. The FIRST chunk of a fresh alert
    (nobody reached yet) is the platform setting `safety.emergency.firstChunkSize` (lead ruling EM-4,
    ACA-911; default 50, 10 to 200, no academy or member override; the default whenever settings
    can't answer), read once per attempt; a resumed hand-off goes on in chunks of 25. Each chunk is
    emitted with `pushesOnlyInline` (ACA-2249): notifications sends its emergency pushes in the call
    and leaves the emails and texts to its dispatch lanes, so 1,200 recipients' pushes are out within
    30 s instead of waiting on the email provider chunk by chunk. The request (send, Send
    again) NEVER hands off: it stores `handoff_requested_at` (with the alert, in the same
    transaction), stages the `emergency-handoff` job and answers at once ("Sending to N",
    `handedOff` 0, `restQueued`). It only runs the "cancel sessions" step with the caller's
    authority when an earlier delivery already made it due; the job runs it once the first chunk
    is confirmed (once; the stored `cancel_sessions` decides). One attempt at a time holds an
    alert (`handoff_lease`; `handoff_started_at` is its heartbeat, moved on by every confirmed
    chunk, stale after 2 minutes): a second job or a Send again while the first is alive answers
    `busy` and sends nothing. The hand-off resumes with the recipients that have no
    `emergency_recipients.notified_at`, so a crash resends only the unconfirmed chunk (the
    notifications dedupe keys keep that harmless). A recipient sees the alert (`myEmergencyAlerts`,
    `familySafety.openAlerts`, acknowledging, the coach's session view and roll-call) from their OWN
    `notified_at`.
  - The sweeper (`emergency-sweeper.ts`, cron `safety-emergency-sweep`, every minute, over
    `known_tenants`): an alert that asked for a hand-off, is not finished, closed or given up, and
    has no live attempt gets the job staged again (`handoff_sweeps` + 1; a confirmed chunk resets
    it). After 5 sweeps with no progress, or 60 minutes after the request, it gives up once
    (`handoff_gave_up_at`): audit `emergency.send_failed` (recipients and handed-off counts) and
    ONE error-level log "emergency alert hand-off gave up" (tenant, broadcastId, handedOff, total,
    sweeps: ids and counts only) that pages on-call, next to ACA-2185's "safeguarding delivery
    interrupted" (notifications). The alert then reads "not sent" (`handoffGaveUpAt`); Send again
    clears the give-up and asks afresh. The give-up and the page are tested through
    `sweepTenant(tenantId, { graceMs, maxIdleSweeps, onlyIds })` (`emergency-sweeper.test.ts`).
  - Not delivered (ACA-2242, CTO ruling 25 Nov): notifications reports a recipient whose emergency
    push failed for good (its one automatic re-send failed too) on `emergency-delivery-failed`;
    `emergency-delivery.ts` sets `emergency_recipients.undelivered_at` (migration 14, first report
    wins). The roll-call shows that recipient `delivery: "not_delivered"` and counts
    `rollCall.notDelivered` until they acknowledge. `emergencyDeliveriesHealthy()` is the emergency
    heartbeat's predicate: false while any recipient of the last 24 h is not delivered and has not
    acknowledged (`ack_at`). Ids and times only; never a name or a child in a log or a notice.
  - Reason and close confirmation (ACA-2251, completes ACA-2242): the report carries `reason`
    "failed" or "no_device" (no working device: no push token, or the provider answered
    "bounced"); `undelivered_reason` (migration 15) keeps it and the roll-call shows
    `deliveryReason`. Only "failed" counts for the heartbeat (`undeliveredUnacknowledged`; a row
    without a reason is "failed"). Closing an alert while anyone is "not delivered" is refused
    (`safety_emergency_close_unconfirmed_undelivered`); staff first confirm, per recipient, that they
    reached them another way (`PUT /safety/emergency-broadcasts/:id/reached`,
    `confirmEmergencyReached`). That is the recipient's acknowledgement: `ack_at` now, `ack_status`
    "reached", `ack_by` / `ack_by_name` the caller, audited as `emergency.reached_otherwise` (user
    ids and a count). The family app never sees "reached" as their own answer (`myAck` null), so
    they can still answer; their answer replaces it. The emergency heartbeat
    (`emergency-heartbeat.ts`, `emergencyPathState`) is unhealthy while an alert is stuck mid
    hand-off or `undeliveredUnacknowledged` is above 0.
- Emergency alert scope (review L5, owner's design-lane decision 2026-11-14): `sendEmergencyBroadcast`
  accepts only sessions inside the sender's own safety scope (`safety.manage` at the session's
  scope path), the same set `emergencyCandidates` shows (`mine`: the sender's own grants). Any other
  session answers `safety_session_not_found`, exactly like an unknown id, and nothing is stored or
  sent. An academy-wide alert needs `safety.manage` on the whole academy (an unscoped grant). Send
  again, Close and Discard follow the same rule (`requireAlertInScope`): `safety.manage` on every
  session of the alert, or on the whole academy; anything else (a session scheduling no longer has
  included for Send again) answers `safety_alert_not_found`, exactly like an unknown alert id.
  Close and Discard pass a session deleted from the schedule when at least one session remains
  and every remaining one is in scope. The console list (`emergencyBroadcasts`) and one alert's
  view (`emergencyBroadcast`, for console callers who aren't a staff recipient) show an alert only
  when it is in reach (`alertInReach`: at least one session under the caller's own grants, or a
  grant on the whole academy); any other alert is absent from the list (no count) and answers
  `safety_alert_not_found` when opened. The list pages by (sent time, id), never by offset. The
  candidates' recipient counts come from the sessions in hand (one guardian and one staff lookup
  for every candidate, `recipientsBySession`), never a session re-read per candidate.
- Staff under 18 and volunteers (ACA-1372, CTO ruling 27 Nov, final 2 Dec; `safety/actions/staff-standing.ts`, rule in
  `@academorix/domain` `safety/staff-standing.ts`): `safety.manage` records a staff member's standing
  (`PUT /safety/staff/:staffId/standing`: volunteer yes / no and a date of birth, kept ONLY as the day they turn 18,
  `staff_standing`, migration 22). The flag `safety.staffStanding` (on in staging, off in development and production)
  gates the WRITE only: a recorded standing keeps limiting after the flag is turned off (fails closed). From it:
  (1) the credential gate is the same for everyone (`requiredCredentialsFor` has no exemption path; never add one);
  (2) `staffClearance` answers `canLead` and scheduling refuses a session or private session whose staff would all be
  under 18 or volunteers (`requireAdultInCharge`, `staff_no_adult_in_charge`); `advanceSession` refuses to start one
  (`safety_session_needs_adult_in_charge`); (3) iam strips medical, safeguarding and payroll permissions from their
  grants (`iam.setStaffLimits`, called inside the write's transaction), and safety never lists, opens or shares a
  safeguarding case with them (`staff-standing.service.ts` `isLimitedUser` / `limitedUsers`). Raising a concern stays
  open to them. Audit `staff.standing_set`: the two yes / no answers, never a date.
- `staffCover` (internal, ACA-1358): for the Workforce insight board, by user id and at most 500 at
  once: a verified in-date first-aid credential (yes / no), a place on the safeguarding lead rota
  (yes / no) and which credentials are expiring or expired (kind, status word, date). Never a
  reference, issuer, document or name; a user not on this academy's staff directory answers false.
- `safeguardingTraining` (internal, ACA-2886, `safeguarding-training.ts`): for iam's safeguarding
  lead drawer, by user id and at most 500 at once: the latest `safeguarding_training` credential's
  status word (valid / expiring / expired / missing / unverified) and end date. Never a reference,
  issuer, document or name; a user not on this academy's staff directory answers `missing`.
- `sessionRosters` (internal): the roster part of `sessionSafety` for up to 300 sessions at once
  (the desk board and the check-in station batch by 300), only sessions the caller may open
  (coach of the team or `reception.checkin` there); one scheduling read (`sessionsInfo`) and one
  read per table. `sessionSafety` builds its roster with the same `rosterViews`.
- Emergency broadcast states (migration 8): The "cancel sessions" step runs after a confirmed
  delivery (`sent_recorded_at`) from whichever path sees it first: the request, Send again, Close,
  or the job (only when the step is due, then acting with the sender's own grants and iam's active
  paths; if those can't be read the step stays pending and the console offers "Cancel the
  sessions", which runs it on Send again). Its claim (`cancel_claimed_at`, `emergency-cancel.ts`)
  is a 5-minute lease: a claim that never wrote `cancel_result` (a crash) is taken again after it,
  and `cancelPending` is "asked, delivered, no result yet". A session whose state scheduling
  can't give (anything but not_found) is listed `cancel_failed`, never skipped. While read-only
  or suspended nothing is cancelled (`academy_read_only` / `academy_suspended`). Discard asks notifications whenever a
  hand-off was requested (or an attempt started) and nobody is recorded as told; an unreadable answer refuses with
  `safety_alert_check_failed` (try again). `GET /safety/athletes/:athleteId/name` (safety-read):
  first name, last initial and team for a concern / incident screen opened for one child, only for
  the child's coaches (any time, as "Concerned" is), owners, admins and any other role with
  `attendance.take` on one of the child's teams, the DSL rota or a guardian; the team is the
  caller's own with the child, else the first by name. This stays inside the caller's academy;
  notices never include the child's name. Today's sessions for the family views
  (`todaysSessions`) are read for the children's teams and the academy's local day only.
  The alert's `notified_at` null = nobody told yet: with `handoff_requested_at` set and no give-up
  it reads "Sending" (0 of N; the console's `alertState`), after a give-up it reads "Not sent"
  (Send again or Discard). `notified_at` is set by the first confirmed chunk, or after a failed
  attempt when notifications holds any of the alert (`deliveredIntents`): live for console staff
  from then on (each recipient from their own `notified_at`). `handoff_completed_at` null with
  `notified_at` set = "Sending: n of N" (the job and the sweeper carry on; Send again pushes the
  rest). Every attempt claims the row under lock and refuses a discarded alert
  (`safety_alert_was_discarded`); `handoff_started_at` is the running attempt's heartbeat. Discard
  (`safety-always`) takes the same lock and is refused once anyone was told
  (`safety_alert_was_sent`) or while an attempt's heartbeat is fresh (`safety_alert_sending`). A
  failed attempt with nobody told records `emergency.send_failed` and throws
  `safety_alert_not_sent` inside the JOB (Pub/Sub retries; the request never sees it);
  `emergency.sent` is recorded once, by the attempt that made it live. Two first sends with the
  same key: the unique `request_key` makes the second a replay. The wire carries `handedOff`,
  `handoffCompletedAt`, `sessionsCancelled` and `notCancelled` (stored `cancel_result`). The
  backfill in migration 8 runs under `app.bypass_rls` (RLS FORCE; `migrations-backfill.test.ts`).

## PII

| Data                                                    | Table                            | Class                | Notes                                                                                                                                                                                     |
| ------------------------------------------------------- | -------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Athlete names, date of birth, photo                     | `athletes`                       | pii                  | read model from people                                                                                                                                                                    |
| Guardian / staff / athlete names                        | `directory`, `staff`, `dsl_rota` | pii                  | display names only                                                                                                                                                                        |
| Pickup people: name, phone, photo reference             | `pickup_authorisations`          | pii                  | phone never shown to coaches; the photo is a `pickup_photo` file the guardians read, signed for the session coach / desk only inside the duty window (`pickupPersonPhoto`, access-logged) |
| Pickup code hash + last 2 digits                        | `pickup_codes`                   | internal             | the code itself is never stored                                                                                                                                                           |
| Guardian-linked version per child (ACA-2769): ids, a seq, a linked flag | `guardian_link_versions`        | internal             | orders people's guardian-linked events; a stale "linked" can't re-link a removed guardian                                                                                                 |
| Collector name / description at the gate                | `pickup_events`                  | pii                  | append-only (trigger)                                                                                                                                                                     |
| Consent decisions (who, when, wording version, `basis` person / paper / paper_legacy) | `consents` | pii | append-only; the one store for every consent kind incl. photo, emergency treatment and transport (ACA-2584); only the guardian (while the athlete is a child) or the adult athlete (from 18, every kind) writes a `person` row; a `paper` row names the staff member who attested, never the guardian; the standing answer follows the CTO rules (domain `standingDecision`): a guardian's own no always wins (R1), paper after it waits for that guardian (`pendingPaper`, R2), every guardian must say yes (R3), an unattributed legacy tick is "not confirmed" and never counted (R4), and for every kind but emergency treatment and medical sharing (both protective, R6) counts only through a 30-day grace from its hand-over (`consent_paper_forms.created_at`), whatever the photo re-ask setting, then as not given until a guardian confirms (CTO 28 Nov); from 18 the athlete decides every kind (R6): a guardian's new decision or paper form answers `safety_adult_decides_consent` (so does one for an athlete with no readable birth date: fails closed, `guardianDecidesConsent` in services/platform/service-kit/adult-consent.ts, as main's hotfix; `canDecide` follows it), the guardian's childhood answer stands until the athlete answers (then only the athlete's own count, `byAthlete`), and the athlete's first own decision records the guardian decision it superseded (`supersedes`, an id only); **the intended exception (CTO ruling (2), ACA-2584 r8, kept on purpose): AI** (`GUARDIAN_ANSWER_ENDS_AT_ADULT_KINDS`, `adultCountedEntries` via `consentEntriesFor`): a guardian's `ai` answer stops counting on the 18th birthday and AI stays off until the adult answers themself; legacy rows (`source_ref` set) dated on or after the athlete's 18th birthday, a guardian's own or staff `paper_legacy`, stay in the history labelled "recorded after 18, not counted" and are never counted (CTO ruling (1), `recordedAfterAdult` from the athlete's date of birth, `countedDecisions`); `consent-changed` carries the resolved answer with `decisionsThrough` / `resolvedAt` and is re-announced for photo when `consent.photo.reaskUnversioned` changes (R5) |
| First-use family consent (guardian, when, version, channel) | `consents` (kind `data_processing`) | pii              | append-only; the guardian (own state), console staff (read-only report); audit lines and events carry ids and versions only, never the text or a child's name                       |
| Paper consent forms (ACA-2584): who attested, when, the academy's form template + version, the scan's file id | `consent_paper_forms` | pii (the scan shows a child's name and a guardian's signature) | append-only (erasure exception), RLS ENABLE + FORCE; photo / medical sharing / emergency treatment / transport only (marketing, AI and every other kind refused); the scan is a private `consent_paper_form` file, never a reader grant, signed for 5 minutes through `paperFormFileUrl` to the child's guardians or `guardians.manage` staff in reach; audit records ids, kind and versions only; legacy rows (`legacy_people_link` / `legacy_guest`) have no file and wait for the guardian to confirm |
| Who viewed a child's data                               | `access_log`                     | pii                  | append-only                                                                                                                                                                               |
| Safeguarding cases (summary, notes, readers)            | `safeguarding_cases`             | **special**          | DSL rota only; restrictive RLS                                                                                                                                                            |
| Incident reports, return-to-play plans                  | `incidents`                      | **special** (health) | guardian, coaches of the athlete, console                                                                                                                                                 |
| Credential issuer + last 4 of the reference             | `credentials`                    | internal             | the certificate stays in documents                                                                                                                                                        |
| Staff standing (ACA-1372): volunteer yes / no, the day they turn 18 while ahead (never the date of birth), who recorded it | `staff_standing` | pii | `safety.manage` reads and writes; pushed to iam as `grant_versions.volunteer` / `adult_on`; audit carries the two yes / no answers only; kept on member erasure (it only narrows access), removed on tenant erasure |
| Training hours against a credential (minutes, course title, day, certificate file ref, who logged) — ACA-1507, flag `safety.trainingHours` | `credential_training` (+ `credentials.training_minutes_required`) | internal | the staff member for their own credential (`workforce.self`) and `safety.manage`; only the newest credential of its kind takes hours; the certificate is a private `staff_credential` file attached to the entry; audit carries minutes, day and ids, never the title; kept with the credential (deleted with it), as credentials are on account erasure |
| Emergency recipients + acknowledgements                 | `emergency_recipients`           | pii                  |                                                                                                                                                                                           |
| Academies that link one user to an athlete (ACA-2020)   | function `safety_tenants_of_user` | internal            | tenant ids only (one bypass statement, bypass off before it returns, `search_path` pinned); read by `memberErasureLinks`, which only medical's erasure handler may call (`member-erasure-callers.test.ts`)                                                                                                                                                                                                                                                   |
