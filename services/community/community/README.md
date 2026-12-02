# community

The academy's members-only community (spec 055): a feed (posts, status posts, shares inside the
academy), 24-hour stories, comments with one level of replies, emoji reactions, follows, report /
block / moderation, safeguarding oversight and live sessions behind a video-provider interface.

Off unless the `community` module flag is on for the academy (`gate.ts`); the flag is off in
production and staging until the conditions in `apps/academorix/docs/src/internal/specs/055-academy-community/decisions.md`
(CD-9) are met. Every exposed handler starts with `gatedCaller()`, so nothing runs while it is off
(`gate.test.ts` calls every endpoint with the flag off). The subscriptions copy no athlete facts
for an academy that never had it on.

| File | What it holds |
| --- | --- |
| `context.ts` | who the caller is in the community (staff / guardian / athlete, under 18, reach, blocks) — from AuthData, safety's care read model and `athlete_facts`, never from input |
| `views.ts` | rows → wire: visibility, read-time photo-consent check, signed media, masked names |
| `api-posts.ts` | home, feed, post, stories, taggable athletes, create / edit / delete, clip upload |
| `api-social.ts` | comments and replies, reactions, follows, blocks, rules acceptance |
| `api-moderation.ts` | report, moderation queue, decisions, DSL oversight (logged) |
| `api-live.ts` | live sessions: preflight, start, watch, end |
| `api-external.ts` | sharing one post's text to the academy's own public social channels through Buffer (CD-22): status, per-post check (every reason it can't go out), publish, list of what was sent |
| `external-records.ts` | the records after a send: marking them for taking down (consent withdrawn, post removed or under child-safety review), the durable take-down notice to owners / admins, and resolving a send nobody answered |
| `gate.ts` | the module flag through the shared gate (`lib/module-gate.ts`), per tenant and user (cached 30 s): a stored off refuses; while config can't be read, the academy's last-known answer, then the catalogue default (off in production); `fresh` reads the store itself and throws rather than fall back; `gatedCaller()` |
| `stream.ts`, `hub.ts`, `fanout.ts`, `events.ts`, `signals.ts` | `GET /community/stream`: ids-only frames (`hello`, `post`, `comment`, `reaction`, `live`, `ping`). A connection takes a viewer snapshot when it opens and hears a frame only when `communityVisible` holds on the item's audience path, author and tagged athletes; a held item is announced to its author only; a viewer who blocked the actor hears nothing. A connection lasts 30 minutes (grants re-read on reconnect). Topic `community-fanout`; relay entries (audience, author, tags) live 60 s in the cache and never reach a client |
| `lifecycle.ts` | consent withdrawal (events and the 15-minute re-read of people and the Consent Centre), leavers, the athlete-facts purge when the academy's flag is switched off, purges (stories, removed media, retention, replays), account erasure |
| `erasure.ts` | tenant erasure |
| `external/` | `ExternalPublisher`, the Buffer adapter (GraphQL, injected `fetch`, text only), the fake, the registry (the academy's write-only Buffer key via `settings.readSecret`) |
| `video/` | `VideoProvider`, the Cloudflare Stream adapter, the fake provider, the registry (ADR 0034) |
| `image-scan.ts`, `image-scan/` | automated image moderation (ACA-987): the check at posting and the 2-minute sweep (`community-image-scan`); `ImageModerationProvider`, the Google Cloud Vision SafeSearch adapter (GCP identity, no key), the fake, the registry. A scan only holds a post (`image_scan`) for a moderator |

Rules live in `@academorix/domain` (`src/community/`) and are unit-tested there.

## Test

```bash
pnpm --filter @academorix/domain test                  # the rules (no database)
cd services && encore test community/community             # the service (needs Docker for Postgres)
```
