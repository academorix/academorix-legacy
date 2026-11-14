# competition

Competitions (league, cup, gala, tournament), generated fixtures (round robin by the circle
method, seeded knockout brackets, gala sessions), results validated by the sport's rules
(`@academorix/domain` `competition/*`), standings computed on read (points rule +
tie-breakers, head-to-head mini-tables, gala placing points), and gala times → personal
bests through development.

| Endpoint             | Method | Path                                             | Auth     | Notes                                                                                                                                                          |
| -------------------- | ------ | ------------------------------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `competitions`       | GET    | `/competition/competitions`                      | yes      | `?status&sportKey`; families / coaches: competitions of their teams                                                                                            |
| `competition`        | GET    | `/competition/competitions/:id`                  | yes      | rounds, table (null for a cup), rules in words                                                                                                                 |
| `createCompetition`  | POST   | `/competition/competitions`                      | yes      | `competitions.manage`; generates fixtures; ours → `fixture-changed`                                                                                            |
| `fixtures`           | GET    | `/competition/fixtures`                          | yes      | `?competitionId&teamId&when=upcoming                                                                                                                           | results&oursOnly`; byes left out |
| `fixture`            | GET    | `/competition/fixtures/:id`                      | yes      | scorers, gala placings (PB flags), squad for staff only, lineup                                                                                                |
| `enterFixtureResult` | POST   | `/competition/fixtures/:fixtureId/result`        | yes      | `competitions.results.enter` (own teams); optimistic `version`; cup draws need a decider; scorers ≤ score; gala times → development; next knockout round drawn |
| `rescheduleFixture`  | PUT    | `/competition/fixtures/:fixtureId/schedule`      | yes      | managers; played fixtures can't move                                                                                                                           |
| `cancelFixture`      | PUT    | `/competition/fixtures/:fixtureId/cancel`        | yes      | managers; unplayed league / tournament / gala fixtures (not a cup tie); → `fixture-changed` cancelled; idempotent                                              |
| `archiveCompetition` | PUT    | `/competition/competitions/:id/archive`          | yes      | managers; hides it, cancels unplayed fixtures; idempotent                                                                                                      |
| `addCompetitionEntry` | POST  | `/competition/competitions/:id/entries`          | yes      | managers; running league / tournament / gala; new rounds appended against every active entry; cups refuse                                                      |
| `withdrawCompetitionEntry` | PUT | `/competition/competitions/:id/entries/:entryId/withdraw` | yes | managers; only while none of the entry's fixtures is played; the rest are cancelled, the table marks it; idempotent                                     |
| `syncMatchEvents`    | POST   | `/competition/fixtures/:fixtureId/events/sync`   | yes      | Match Day (`match.eventLog`): a batch from the coach's device, idempotent on `clientEventId` per fixture; `competitions.match.score` (coaches on their teams, or a scorer grant) |
| `matchEventLog`      | GET    | `/competition/fixtures/:fixtureId/events`        | yes      | the log with names; the team's staff and scorers; `noteText` for staff only                                                                                     |
| `voidMatchEvent`     | POST   | `/competition/fixtures/:fixtureId/events/:eventId/void` | yes | scorer or results permission; the score follows; audited (kind only)                                                                                     |
| `confirmFullTime`    | POST   | `/competition/fixtures/:fixtureId/full-time/confirm` | yes  | `competitions.results.enter`; the log's score + scorers into the result once, under `version`                                                                  |
| `matchLive`          | GET    | `/competition/fixtures/:fixtureId/live`          | yes      | `match.live`; role-shaped: staff (log, fair minutes with `match.fairMinutes`), family (score, minute, own child; no opponent, no injuries), medical (injury flags) |
| `matchFacts`         | POST   | `/internal/competition/match-facts`              | internal | ids, kinds and minutes for notifications, development and the assistant; never a note                                                                           |
| `linkFixtureEvent`   | POST   | `/internal/competition/fixture-events`           | internal | scheduling links its match event (+ Studio lineup) to a fixture                                                                                                |
| `sync*`              | POST   | `/internal/competition/{teams,squads,guardians}` | internal | read-model backfill (no auth; the caller names the tenant)                                                                                                     |

**Events.** Publishes `fixture-changed` v1 (scheduled / moved / result / cancelled, for
fixtures involving our teams — scheduling turns them into `match` events and calls
`linkFixtureEvent`) and `audit-recorded`. Subscribes to `athlete-registered`,
`enrollment-changed`, `guardian-linked` (people) and `scope-changed`.
Calls `development.recordGalaTimes` synchronously (the result screen shows the PBs).
Match Day publishes `match-events` v1 (ids + kind: recorded, voided, full time confirmed) while
`match.eventLog` is on — notifications (goal / full-time / injury alerts) and development
(real-time profiles) subscribe — and a live `match` notice per channel (family / staff / medical)
while `match.live` is on.

## Ladders (2.34)

A ladder is a standing order of players (`ladders`, `ladder_players`, `ladder_challenges`; rules
in `@academorix/domain` `competition/ladders`). A player challenges someone a few places above
them inside the ladder's window (`challengeRange`, `responseDays`, `rematchDays`, `maxOpen`); the
result goes through the sport's scoring strategy (challenger = home, cup rules so there is
always a winner) and a challenger's win swaps the two (or leapfrogs, per `onWin`). Head-to-head
sports only.

| Endpoint                  | Method | Path                                                  | Notes                                                                                   |
| ------------------------- | ------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `ladders`                 | GET    | `/competition/ladders`                                | `?status&sportKey`; staff see all, families / athletes the ladders they are on          |
| `ladder`                  | GET    | `/competition/ladders/:id`                            | order, open challenges, latest results, who each player may challenge                   |
| `createLadder`            | POST   | `/competition/ladders`                                | `competitions.manage`; starting order                                                   |
| `updateLadder`            | PUT    | `/competition/ladders/:id`                            | managers; name and window rules; optimistic `version`                                   |
| `archiveLadder`           | PUT    | `/competition/ladders/:id/archive`                    | managers; withdraws open challenges; idempotent                                         |
| `addLadderPlayer`         | POST   | `/competition/ladders/:id/players`                    | managers; joins at the bottom                                                           |
| `removeLadderPlayer`      | PUT    | `/competition/ladders/:id/players/:playerId/remove`   | managers; withdraws their open challenges, closes the gap                               |
| `reorderLadder`           | PUT    | `/competition/ladders/:id/order`                      | managers; re-seed with a reason; refused while a challenge is open                      |
| `challengeLadderPlayer`   | POST   | `/competition/ladders/:id/challenges`                 | a manager for anyone; a player / guardian for themselves; window rules enforced         |
| `enterLadderResult`       | POST   | `/competition/ladder-challenges/:challengeId/result`  | `competitions.results.enter` or managers; scoring strategy validates; moves the order   |
| `forfeitLadderChallenge`  | PUT    | `/competition/ladder-challenges/:challengeId/forfeit` | defender forfeits once overdue (result enterers); any other walkover is a manager's     |
| `withdrawLadderChallenge` | PUT    | `/competition/ladder-challenges/:challengeId/withdraw`| the challenger, their guardian or a manager; no places move                             |
