# competition — agent notes

- Rules are `@academorix/domain`'s `competition/*` (read through `sport(key).competition`);
  never branch on a sport's name here.
- Standings are never stored — `standingsOf()` computes them from fixtures on every read.
- The schedule is scheduling's: publish `fixture-changed`, never write an event directly.
- `test-world.ts` is for tests only.

## PII

| Data                       | Table                 | Class    | Notes                                             |
| -------------------------- | --------------------- | -------- | ------------------------------------------------- |
| Athlete names              | `comp_athletes`       | pii      | read model; scorers and gala swimmers             |
| Guardian ↔ athlete links   | `comp_guardians`      | internal | which fixtures a family sees                      |
| Other clubs' swimmer names | `fixtures.swims`      | pii      | as entered from the gala results sheet; name only |
| Other clubs' names         | `competition_entries` | public   |                                                   |
| Ladder places and results  | `ladder_players`, `ladder_challenges` | internal | athlete ids only (names from `comp_athletes`); staff, and families / athletes on that ladder |
