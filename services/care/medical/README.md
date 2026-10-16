# medical

Special-category health data in its **own database** (`SQLDatabase("medical")`) — nothing joins
to it; other services get status words and an alert flag through events / `statusFor` only.

| Endpoint               | Method | Path                            | Access                                                                                                          |
| ---------------------- | ------ | ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `medicalCard`          | GET    | `/medical/cards/:athleteId`     | guardian; medical staff; a coach of the athlete's team inside the session window (30 min before → 30 min after) and with the guardian's `medical_sharing` consent |
| `updateMedicalCard`    | PUT    | `/medical/cards/:athleteId`     | guardian                                                                                                        |
| `medicalProfile`       | GET    | `/medical/profiles/:athleteId`  | full (guardian / medical staff), emergency (on-duty coach), status (`medical.status.read`)                      |
| `updateMedicalProfile` | PUT    | `/medical/profiles/:athleteId`  | `medical.profile.edit` (restricted)                                                                             |
| `recordClearance`      | POST   | `/medical/clearances`           | `medical.clearance.manage` (restricted)                                                                         |
| `recordInjury`         | POST   | `/medical/injuries`             | `medical.clearance.manage`                                                                                      |
| `medicalRoster`        | GET    | `/medical/roster`               | status holders; clinical columns for medical staff                                                              |
| `teamMedicalStatus`    | GET    | `/medical/teams/:teamId/status` | coaches of the team / console                                                                                   |
| `statusFor`            | POST   | `/internal/medical/status`      | internal                                                                                                        |

- **Consent + window (on-duty coach).** The coach path needs both: a session with the athlete
  (`scheduling.sessionsBetween`, window = start − 30 min → end + 30 min) and the guardian's
  `medical_sharing` consent for that athlete, read from `safety.careContext` (`medicalSharing`, the
  latest decision in the append-only consent ledger) on **every** read, so a withdrawal closes the
  card at once. Opt-in: no decision means not granted. Without it the coach gets the status words and
  a reason naming the consent (`access.reason`; no window is reported because it is open); the card and profile
  stay `null` and never leave the server. Guardians, an adult athlete and `medical.profile.read`
  staff never need the consent. Rules: `medicalAccess` / `medicalProfileAccess` in `@academorix/domain`.
- **Every read is audited** (`record.viewed` on the chain); non-guardian content reads also
  publish `medical-accessed`, which safety appends to the family's access log.
- **Clinical notes** sit behind a RESTRICTIVE RLS policy (`app.medical_clinical = 'on'`, set
  only after `medical.profile.read`), so owner / admin — who never hold a restricted key — can't
  read them even through a raw query.
- Status changes (clearance, injury, card) publish `medical-status-changed` v1 (status words,
  eligibility `clearance`, `hasAlert`) for eligibility, Studio and safety's roster flag.
- Athlete names / guardians / teams come from `safety.careContext`; sessions from scheduling.

Tests: `medical.test.ts` (7, incl. consent + window), `isolation.test.ts` (4), `migrations.test.ts` (3).
