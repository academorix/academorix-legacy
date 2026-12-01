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
- Live scoreboard links (L-C1, ACA-1452, `scoreboard-links.ts`): behind `match.scoreboardLink` (off
  everywhere) on top of `match.eventLog` + `match.live` and the module. A coach or scorer
  (`competitions.match.score`) makes an unguessable link (32 random bytes, only the SHA-256 kept, in
  `scoreboard_links` and the global `scoreboard_tokens`), expiring within 48 hours, revocable by the
  maker or a coach or scorer. The public read (`GET /public/scoreboard/:token`, auth: false, misses
  rate-limited per address) is built by the domain's `publicScoreboard` from side, minute and period
  only: never a name, id, shirt number, card, substitution, injury or note; the other club only when
  chosen. Counts follow the website's rule (`scoreboardAllowed` = `siteScoresHidden` with the
  team's `comp_team_site` switches, read by `scoreSwitches`): none for a team under 9, a team with
  its scores switched off, or an unreadable age group ("2019", "Year 3") not shown by hand; no
  link is made for such a team. Every read re-checks the switches, the flags,
  the module, expiry and revocation, and answers null for all of them alike. Tenant erasure deletes
  the academy's global token rows (`erasure.ts`, written by hand for that).
- Internal reads for L-C1 (`season-reads.ts`): `athleteSeasonMatches` (video-analysis' season reel:
  one child's completed results, their own goals) and `receptionScores` (front-desk's reception
  screen: today's counts and club names, by the same website rule). No session: the caller names the academy
  after its own checks.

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
| Live scoreboard link: fixture id, expiry, opponent switch, maker's user id, the token's SHA-256 | `scoreboard_links` (RLS ENABLE + FORCE), `scoreboard_tokens` (global, hash + ids) | internal | the team's coaches and scorers; the public page gets counts and team names only, never a person |
| A team's website switches and its fixtures as public terms (show results, hide scores; opponent name, competition, venue, time, our score) | `comp_team_site` (migration 5, RLS ENABLE + FORCE); the public payload is composed per request in marketing `site-results.ts` | public (opponent names) | public only for teams chosen on the site and switched on; never a player, note or injury; an under-9 team's scores never show; the topic `team-site-changed` carries ids only |
