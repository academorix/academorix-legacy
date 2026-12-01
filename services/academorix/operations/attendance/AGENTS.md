# attendance — agent notes

- Attendance sheets belong to a session; marks are per athlete.
- RSVP state machine: pending → confirmed/declined.
- Check-in methods: manual (coach), qr, nfc, self (adult athlete).
- Optimistic locking via version field; stale updates are `aborted`.
- `GET /attendance/today` (safety-read): the caller's registers today (sessions starting today in
  their own time zone whose register they may take), with state; scheduling's read is narrowed to
  the academy's local day and the caller's own grants (`startingToday`, `mine`), so a busy academy
  avoids loading unrelated sessions; the internal read pages through every match; the register read carries
  `session` (name, time, venue, team) and `settings` (default status, close-after hours), so the
  coach's screens work where scheduling's event reads are closed (a suspended academy).
- Read-only academy: taking and correcting a register is child safety (owner rule) and stays open
  — `saveAttendance`, `markAthlete`, `correctMark` and the gate `checkIn` carry
  `tags: ["safety-always"]` (`lib/read-only.ts` SAFETY_ALWAYS), and so do `reportCredentialLost` /
  `revokeCredential` (a lost band stops working at once; owner decision 2026-11-14). Send-back /
  lock, issuing / activating / replacing credentials, gates and the history import stay refused. A suspended academy refuses them all. A write-scoped
  academy API key and a support session acting as a member get the same reach as that person while
  read-only. Commerce creates no NEW charge for these marks while the academy is paused: units are
  consumed as usual, but no extra or pay-as-you-go invoice is raised (`academorix/money/commerce/billing-pause.ts`);
  releases and credits still happen (an excused mark or a correction may void or credit a
  pay-as-you-go invoice and grant a make-up).
- Per-athlete marks (`markAthlete`, the offline queue's unit) carry `observedAt`, the device's time
  for the mark. `marks.observed_at` keeps the newest observation; an older mark that says something
  else is `aborted` (no write, no outcome published), one that agrees is a no-op. A register save
  moves `observed_at` only on the marks it changes; `correctMark` and a gate tap always do.
- Publish `attendance-submitted`, `attendance-rejected` (send-back, 2.61), `consecutive-absence-detected` (unexcused streak at `attendance.absenceAlertAfter`, count + team only), `rsvp-changed`, `checked-in` events.
- Publish `attendance-submitted`, `rsvp-changed`, `checked-in` events.
- Spec 058 E.13: once a register is submitted, each athlete's mark is published once as
  `attendance-recorded` v1 (id = hash(event, athlete, revision), so offline replays map to the
  same id). A later status change bumps the mark's `revision` and publishes `attendance-corrected`
  v1 with `supersedesEventId` — `correctMark` (`attendance.correct`, reason mandatory, audited;
  the reason never leaves this service) or a coach's edit of a submitted, unconfirmed register.
  No outbox yet: publish happens after commit.
  Both carry (additive, billing day 1) `billingPaused` — the academy's billing pause when the mark
  was published (`lib/billing-pause.ts`, read once per publish), so commerce bills by the state at
  the mark — and `sessionStartsAt` (a parent may approve an extra only before it, D7).
- Spec 058 E.31: the mobile offline queue sends `recordedAt` (the tap time) with each mark. When
  another device recorded a different mark after that tap, or the register was confirmed before
  the mark arrived, `markAthlete` keeps the register as it is (so units move once, AC-09), answers
  the sheet without an error (the device's entry is synced once) and publishes
  `attendance-conflict-detected` v1 (`offlineConflict`); commerce queues ONE exception per athlete
  and session for staff. A mark without `recordedAt` keeps last-write-wins.
- Consumes `session-changed` from scheduling to create/update sheets.

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `pnpm academorix gen service academorix/operations/attendance` writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`,
  `audit-publish.ts`, `support-recorder.ts` and `erasure.ts`; `--check` exits 1 when one is stale, missing or edited by
  hand. **Never edit those seven files**: change the declaration and run the command.
- No endpoint is generated: all 24 `api(` exports stay hand-written where they are (`api.ts`, `credentials.ts`,
  `history-import.ts`, `missed.ts`, `demo-data.ts`, `demo-purge.ts`) and are listed under `handWritten`, so a new
  undeclared endpoint fails `--check`. Why: the register and credential writes use `durable()` (a row of this service's
  own database, taken under an advisory lock and committed with the write; replays work for days), not the cache
  `idempotent()` the wrapper writes; they read scheduling / people / settings BEFORE the key is looked at and decide the
  permission from what scheduling answered; and `services/platform/service-kit/__tests__/read-only.test.ts` pins the file of each tagged endpoint.
  `order.test.ts` pins the order of the writes, the topics and the audit lines.
- The topics and their payload types stay in `events.ts`. The gate tap debounce keyspace (`attendance/tap/...`) lives in
  `tap-debounce.ts`, not in the generated `cache.ts`, which holds only `idempotencyStore`.

## PII

| Data                                                         | Table                  | Class    | Notes                                                                                                                                                                                                                                            |
| ------------------------------------------------------------ | ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Athlete attendance marks                                     | `attendance_marks`     | internal | coaches + guardians see their children's marks                                                                                                                                                                                                   |
| Guardian user id (RSVP)                                      | `attendance_rsvps`     | internal | who responded                                                                                                                                                                                                                                    |
| Check-in codes (QR/NFC)                                      | `attendance_check_ins` | internal | one-time codes                                                                                                                                                                                                                                   |
| Access credentials (band / card / QR UID, holder id, status) | `access_credentials`   | internal | **the UID is not a secret** (§13.7: any reader can read a band) — stored only as SHA-256 + last 4 for lookup and display, never returned whole; desk staff (`reception.checkin`) issue / activate / report lost / revoke / replace; academy-wide |
| Gate taps (gate, credential, holder id, outcome, session)    | `checkin_logs`         | internal | append-only; a lost / revoked band's taps stay as history; ids only — `member-checked-in` v1 carries no name or UID                                                                                                                              |

## Gate check-in (blueprint §13.7)

- `credentials.ts`: credentials `issued → active → lost / revoked → replaced` (`credential-rules.ts`);
  gates belong to a branch; `POST /attendance/check-in { uid, gateId }` (staff session or an academy
  API key holding `reception.checkin`, `Idempotency-Key`) marks the holder present on the session
  open for check-in (30 min before → end) at that branch, `method` = the credential's kind.
- Repeat taps within 60 s are debounced in the `attendance/tap/…` cache keyspace (best-effort).
- Another academy's UID is `not_found` (RLS + `withTenant`).
- Readers (owner decision D-8): the staff phone (`apps/academorix/mobile/src/app/front-desk/gate.tsx` — Core NFC on
  iOS, `NfcAdapter` reader mode on Android via the local module `apps/academorix/mobile/src/build/modules/nfc-reader`,
  QR fallback by camera) and fixed gate readers, which send `Authorization: Bearer amx_…` (an academy
  API key, identity/api-keys.ts) scoped to the
  gate's branch and "Front desk: Full" (that group carries `reception.checkin`). All three paths
  are this one endpoint.

## Tests

```bash
pnpm --filter @academorix/attendance test
```

Target: 25+ test cases (RSVP state machine, check-in, sheet submission).
