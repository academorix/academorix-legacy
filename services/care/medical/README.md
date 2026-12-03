# medical

Special-category health data in its **own database** (`SQLDatabase("medical")`) — nothing joins
to it; other services get status words and an alert flag through events / `statusFor` only.

| Endpoint               | Method | Path                            | Access                                                                                                          |
| ---------------------- | ------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `medicalCard`          | GET    | `/medical/cards/:athleteId`     | guardian; medical staff; a coach ASSIGNED to a session with the athlete, inside its window (30 min before → 30 min after; ACA-2202) |
| `updateMedicalCard`    | PUT    | `/medical/cards/:athleteId`     | guardian                                                                                                        |
| `medicalProfile`       | GET    | `/medical/profiles/:athleteId`  | full (guardian / medical staff), emergency (on-duty coach), status (`medical.status.read`)                      |
| `updateMedicalProfile` | PUT    | `/medical/profiles/:athleteId`  | `medical.profile.edit` (restricted)                                                                             |
| `recordClearance`      | POST   | `/medical/clearances`           | `medical.clearance.manage` (restricted)                                                                         |
| `recordInjury`         | POST   | `/medical/injuries`             | `medical.clearance.manage`                                                                                      |
| `addInjuryEntry`       | POST   | `/medical/injuries/:injuryId/entries` | diagnosis / treatment / scan: `medical.profile.edit`; restriction / recovery update: `medical.clearance.manage` |
| `medicalRoster`        | GET    | `/medical/roster`               | status holders; status words and counts only, medical staff included (CTO ruling R1)                            |
| `teamMedicalStatus`    | GET    | `/medical/teams/:teamId/status` | coaches of the team / console                                                                                   |
| `statusFor`            | POST   | `/internal/medical/status`      | internal                                                                                                        |

- **Every read is audited** (`record.viewed` on the chain); non-guardian content reads also
  publish `medical-accessed`, which safety appends to the family's access log.
- **Read reasons** (ACA-3500, flag `care.medicalReadReason`, guarded by default in every environment,
  ACA-4005; a stored global OFF is the only kill switch): a medical
  staff read of someone else's child (`medicalProfile` and `medicalCard`, basis `medical_staff`,
  not the child's guardian or the adult athlete themself) carries a listed `reasonKind` (`@academorix/domain`
  `MEDICAL_READ_REASONS`). The audit line and the family's access log read "Medical staff ·
  Pre-session check" (the server's words, never free text). ACA-4042: the reads are GETs, and a GET
  query carries ids and the listed `reasonKind` only: no free-text note travels in a URL (free text
  goes in a POST body), pinned by `get-query-no-free-text.test.ts`.
  With the flag on, such a read without a code is refused `medical_read_reason_required` before
  anything is read or logged, and the phone asks for the reason on that refusal; a code that is
  not listed is `medical_read_reason_unknown` for everyone. The answer's `readReason` is the code
  logged (null for any other read). Off (as read from the store), a read without a code is
  answered as before. A flag store that cannot be read fails closed: the reason is asked for
  (`readReasonRequiredFrom`, CTO 3 Dec). The phone asks on the profile, the card and the
  checklist; the console's session card asks too (`medical.reason` namespace); the console's
  profile drawer sends a code from ACA-3465. Then an operator turns the flag on in staging, and in
  production after the staging run.
- **A write is never a reasonless read** (ACA-3500 rule-4 review): `updateMedicalProfile`,
  `recordClearance`, `recordInjury` and `addInjuryEntry` answer `MedicalWriteAckWire` (the athlete,
  the record made, the status words without a diagnosis), `view` null and no `record.viewed`, a
  no-op resave and a replay included. With a listed `reasonKind` the answer also carries the
  profile, logged with that reason like a profile read. An unlisted code is refused before the write.
- **Roster** (CTO ruling R1, 3 Dec): `medicalRoster` rows are status words and counts only
  (`rosterRow`); no allergy, immunisation or diagnosis for anyone, so the roster is no record read.
  Each read of the roster or of `teamMedicalStatus` leaves ONE internal audit entry
  (`medical_status_list.viewed`, `listReadAudit`, ACA-3500 f6): the reader, the team or the
  roster's reach, the athlete count and the time; no name, no id list, no search text, and no line
  in a family's access log.
- **Emergency numbers** (ACA-3195, CTO ruling R2): the on-duty coach gets each contact's full
  number (for the call button) plus `phoneMasked` for the screen, inside the session window only;
  outside it, another coach and staff who are not on duty get no card at all (`cardPartFor`).
- **Clinical notes** sit behind a RESTRICTIVE RLS policy (`app.medical_clinical = 'on'`, set
  only after `medical.profile.read`), so owner / admin — who never hold a restricted key — can't
  read them even through a raw query.
- Status changes (clearance, injury, card) publish `medical-status-changed` v1 (status words,
  eligibility `clearance`, `hasAlert`) for eligibility, Studio and safety's roster flag.
  `hasAlert` is the emergency information only (ACA-2151, D6: `hasEmergencyAlert` — a severe /
  anaphylaxis allergy or an emergency plan; never a condition or medication, which coaches see
  only with the guardian's Medical sharing consent).
- **Alert flag republish** `medical-alert-flag-republish` (hourly, `jobs.ts` → `alert-flag.ts`):
  a card or profile still marked with an older `alert_rule` gets its flag republished once, then
  marked; nothing to do once every record is on the current rule.
- Athlete names / guardians / teams come from `safety.careContext`; sessions from scheduling.
- **Clearance cron** `medical-clearance-lifecycle` (04:30 daily, `jobs.ts` → `lifecycle.ts`):
  reminders at 30 / 14 / 7 / 0 days before the latest pre-participation clearance expires
  (medical staff each time, kind-only copy; the family on the day), then on the first expired
  day `medical-status-changed` is republished (cause `clearance`) so eligibility flips without a
  write. Each step runs once (`clearance_reminders`). Run one day by hand:
  `runClearanceLifecycle({ day })` (internal).

Tests: `medical.test.ts` (6), `lifecycle.test.ts` (1), `isolation.test.ts` (4), `migrations.test.ts` (3).
