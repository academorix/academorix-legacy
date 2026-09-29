# development — agent notes

- Rules are `@academorix/domain`'s (`development/*`, `player-card`, `card-config`, `wearables`).
  Don't re-implement a norm, PB, trend, promotion, scouting visibility or share rule here.
- The card has one writer: `saveAssessment`. Suggestions (any source) only pre-fill.
- Scouting is restricted: every endpoint calls `viewerOf()` first; the note body is never
  put in an audit event, a log or another service's payload. Athletes and guardians never
  qualify, whatever their grants.
- Read models (`dev_*`) are written only by `internal.ts` (events + sync endpoints), never
  from request input.
- `test-world.ts` is for tests only.
- Goals: `settleGoals` (goals.ts) is the only automatic writer of `achieved` / `missed`. A
  suggestion engine may only pre-fill a goal (`source: "suggested"`, accepted by a coach) —
  never approve, decline or overwrite one. Junior privacy is applied in `goalView` (the data
  layer), never in a screen.

## PII

| Data                                 | Table            | Class    | Notes                                                                |
| ------------------------------------ | ---------------- | -------- | -------------------------------------------------------------------- |
| Athlete names, date of birth, gender | `dev_athletes`   | pii      | read model from people; norms + the minors share rule                |
| Photo consent (effective)            | `dev_athletes`   | internal | read model; gates certificate / card sharing                         |
| Guardian ↔ athlete links             | `dev_guardians`  | internal | own-children visibility                                              |
| Assessments + coach notes            | `assessments`    | internal | notes are staff-only on the wire                                     |
| Test results                         | `test_results`   | internal | families see their own children's                                    |
| Prospects (names, birth year, club)  | `prospects`      | pii      | restricted (scouting); year of birth only                            |
| Parent contact of a prospect         | `prospects`      | pii      | restricted; used once, for the CRM lead of a trial invite            |
| Scouting notes                       | `scouting_notes` | special  | restricted; visibility per note; body never audited                  |
| Awards + certificates                | `awards`         | internal | a minor's certificate leaves the app with consent, first name only   |
| Goals (titles, targets, reasons)     | `goals`          | internal | athlete + guardians + the team's coaches; numbers hidden for juniors |
| Goal check-ins (value / note)        | `goal_check_ins` | internal | never in an event or a notification                                  |
| Guardian cheers (short message)      | `goal_cheers`    | internal | shown to the athlete, guardians and coaches; never in an event       |
