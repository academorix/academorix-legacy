# community

The academy's members-only community (spec 055): a feed (posts, status posts, shares inside the
academy), 24-hour stories, comments with one level of replies, emoji reactions, follows, report /
block / moderation, safeguarding oversight and live sessions behind a video-provider interface.

Off unless the `community` module flag is on for the academy (`gate.ts`); the flag is off in
production until the conditions in `docs/specs/055-academy-community/decisions.md` (CD-9) are met.

| File | What it holds |
| --- | --- |
| `context.ts` | who the caller is in the community (staff / guardian / athlete, under 18, reach, blocks) — from AuthData, safety's care read model and `athlete_facts`, never from input |
| `views.ts` | rows → wire: visibility, read-time photo-consent check, signed media, masked names |
| `api-posts.ts` | home, feed, post, stories, taggable athletes, create / edit / delete, clip upload |
| `api-social.ts` | comments and replies, reactions, follows, blocks, rules acceptance |
| `api-moderation.ts` | report, moderation queue, decisions, DSL oversight (logged) |
| `api-live.ts` | live sessions: preflight, start, watch, end |
| `lifecycle.ts` | consent withdrawal, leavers, purges (stories, removed media, retention, replays), account erasure |
| `erasure.ts` | tenant erasure |
| `video/` | `VideoProvider`, the Cloudflare Stream adapter, the fake provider, the registry (ADR 0034) |

Rules live in `@academorix/domain` (`src/community/`) and are unit-tested there.

## Test

```bash
pnpm --filter @academorix/domain test                  # the rules (no database)
cd services && encore test comms/community             # the service (needs Docker for Postgres)
```
