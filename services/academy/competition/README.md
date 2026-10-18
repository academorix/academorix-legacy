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
| `linkFixtureEvent`   | POST   | `/internal/competition/fixture-events`           | internal | scheduling links its match event (+ Studio lineup) to a fixture                                                                                                |
| `sync*`              | POST   | `/internal/competition/{teams,squads,guardians}` | internal | read-model backfill (no auth; the caller names the tenant)                                                                                                     |

**Events.** Publishes `fixture-changed` v1 (scheduled / moved / result / cancelled, for
fixtures involving our teams — scheduling turns them into `match` events and calls
`linkFixtureEvent`) and `audit-recorded`. Subscribes to `athlete-registered`,
`enrollment-changed`, `guardian-linked` (people) and `scope-changed`.
Calls `development.recordGalaTimes` synchronously (the result screen shows the PBs).
