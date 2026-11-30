# competition — agent notes

- Rules are `@academorix/domain`'s `competition/*` (read through `sport(key).competition`);
  never branch on a sport's name here.
- Standings are never stored — `standingsOf()` computes them from fixtures on every read.
- The schedule is scheduling's: publish `fixture-changed`, never write an event directly.
- `test-world.ts` is for tests only.
- Match Day (plan ai-full-scope §16, `match-events.ts`, `match-view.ts`): the match log is the
  source of truth for the score; never store a score beside it. Every endpoint answers not_found
  while `match.eventLog` is off (and `/live` while `match.live` is off) and publishes nothing.
  Opponents are never recorded by player or name; `/live` is shaped per role in `match-view.ts`
  (families: score, minute, own child; medical: injury flags; staff: the log). The
  `match-events` topic carries ids and the kind only, never a name, note or score.

- `videoFixture` (internal, `video-fixture.ts`, ACA-2831): the fixture of our team on a recorded session (the match
  event scheduling linked to it), which video analysis files the session's video against, for a server-built caller of
  the same academy (no person asks). Our side, sport, start, venue and the squad's ids with shirt numbers only: never a
  name. No fixture of our team on the session, a bye or another academy: not_found.

## PII

| Data                       | Table                 | Class    | Notes                                             |
| -------------------------- | --------------------- | -------- | ------------------------------------------------- |
| Athlete names              | `comp_athletes`       | pii      | read model; scorers and gala swimmers             |
| Guardian ↔ athlete links   | `comp_guardians`      | internal | which fixtures a family sees                      |
| Other clubs' swimmer names | `fixtures.swims`      | pii      | as entered from the gala results sheet; name only |
| Other clubs' names         | `competition_entries` | public   |                                                   |
| Match events (goal, substitution, card, injury flag, minutes; ids only) | `match_events` | internal | staff of the team and scorers; families see only the score, minute and their own child; an injury flag reaches staff, medical staff and the child's guardians only |
| Coach's match note (`note_text`) | `match_events` | pii | staff of the team only; never on a family view, a notification, the topic or a model prompt |
| Ladder places and results  | `ladder_players`, `ladder_challenges` | internal | athlete ids only (names from `comp_athletes`); staff, and families / athletes on that ladder |
| A team's website switches and its fixtures as public terms (show results, hide scores; opponent name, competition, venue, time, our score) | `comp_team_site` (migration 5, RLS ENABLE + FORCE); the public payload is composed per request in marketing `site-results.ts` | public (opponent names) | public only for teams chosen on the site and switched on; never a player, note or injury; an under-9 team's scores never show; the topic `team-site-changed` carries ids only |
