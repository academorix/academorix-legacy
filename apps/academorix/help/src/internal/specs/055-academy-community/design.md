# Design Document — Spec 055 Academy community

Requirements: `requirements.md`. Decisions taken and the ones the owner still confirms:
`decisions.md`. ADRs: 0033 (service), 0034 (video provider interface), 0035 (client dependencies).

The 2026-11-11 owner request widens `requirements.md` in four places; where they differ, this
document wins and the requirement number is named:

- comments have **one level of replies** (Requirement 5);
- reactions are **any single emoji**, chosen from quick reactions or an emoji picker (5.2);
- guardians and athletes **may post when the academy allows it**; posts and comments by under-18s
  are **held for approval** by default (1.5, 5.1, CD-6, CD-8);
- **sharing inside the academy** and **following** teams are added (CD-10, CD-14).

## 1. Shape

```
apps/academorix/mobile, apps/academorix/console
        │  hooks from @academorix/api/react (community.tsx)
        ▼
services/academorix/comms/community ── safety.relations / careContext   (who is whose child, which teams)
        │                 ── people.athlete-updated (topic)   (photo consent, date of birth → `athlete_facts`)
        │                 ── files.attachFiles / ownedFileUrl  (photos: scan, EXIF-free variant, signed URL)
        │                 ── notifications.emitIntents        (fixed, name-free previews)
        │                 ── safety.raiseConcern              (child_safety report → DSL rota)
        │                 ── settings.effectiveInternal       (community.* academy settings)
        │                 ── config.effectiveInternal         (module flag `community`)
        │                 ── VideoProvider                    (Cloudflare Stream; fake under test)
        ▼
Postgres `community` (RLS ENABLE + FORCE on every tenant table)
```

All rules that decide **who may see, post, comment, react, share, report or moderate** live in
`@academorix/domain` (`src/community/`), as pure functions with unit tests. The service loads
facts (grants, relations, consent, settings) and asks the domain; it never re-derives a rule.

## 2. Data model (`services/academorix/comms/community/src/database/migrations/1_community.up.sql`)

Every table below carries `tenant_id uuid NOT NULL`, the tenant index, RLS ENABLE + FORCE, the
tenant policy on `app.tenant_id` and the migration-bypass policy (template: `@academorix/db`
`tenantTableSql`). `known_tenants` is global (ids only; crons walk it).

| Table | Holds | Notes |
| --- | --- | --- |
| `posts` | feed posts, status posts, stories, shares | `kind` post · story; `state` published · held · removed; `hold_reason`; audience (`audience_kind`, `scope_path` ltree text, `team_id`, `audience_label`); `tagged_athlete_ids text[]`; `no_athletes_confirmed`; `involves_minor`; `media jsonb`; `shared_post_id`; `comments_off`; `expires_at` (stories); `retain_until`, `media_purge_at` (once removed) |
| `comments` | comments and replies on a post or a live session | `target_type` post · live; `parent_comment_id` (one level, enforced by the service and a CHECK-backed trigger); `state`, `hold_reason` |
| `reactions` | one emoji per member per item | PK (`target_type`, `target_id`, `user_id`) |
| `reports` | a member's flag | reason, note, `concern_ref` (safety's receipt), `state` open · resolved; **special** (safeguarding) |
| `moderation_actions` | approve · remove · restore · escalate | actor, reason; ids only |
| `blocks` | member blocks member | PK (`user_id`, `blocked_user_id`) |
| `follows` | member follows a scope node | PK (`user_id`, `scope_path`); `team_id` when the node is a team |
| `story_views` | seen marks | PK (`post_id`, `user_id`); count shown to the poster only |
| `rules_acceptances` | "I accept the community rules" | PK (`user_id`); rules version |
| `live_sessions` | a live stream | state scheduled · live · ended; provider + provider references (never a stream key); consent confirmation (who, when, count); `replay_until` |
| `athlete_facts` | the athlete facts the rules need | photo consent, date of birth, node, own login, status — from `people.athlete-updated`, never from input |

Ids (`@academorix/domain` `ids.ts`): `cpo_` post, `ccm_` comment, `crp_` report, `cma_`
moderation action, `clv_` live session.

Deletes: a post or comment is never hard-deleted by a member or a moderator. "Delete" and "remove"
set `state = 'removed'` with who and why; the daily purge is the only delete (past
`retain_until`), plus tenant erasure and account erasure (§10).

## 3. Who sees what (`visibleTo`)

A member sees an item when **all** hold:

1. same tenant (RLS + ORM filter);
2. the item's audience reaches the member — **staff**: the audience node is above, at or below
   one of their staff grants; **guardians and athletes**: the audience node is at or above one of
   their own athletes' nodes (team, branch). A guardian's role grant sits on the academy root and
   never widens this, so a U12 parent does not see U14 team posts. **Or** the member is a guardian
   of a tagged athlete, or is the tagged athlete (so comments on a post featuring a child are
   always readable by that child's guardians);
3. `state = 'published'` (the author always sees their own held item, labelled; moderators and
   the DSL see held and removed items through the queue and oversight);
4. a story is inside its 24 hours;
5. the author is not blocked by the member, and the member has not reported the item.

Lists filter in SQL on tenant, state, expiry and a path prefix set, then apply the domain rule
per row (the author block list and report list are small per-member sets).

## 4. Who may write

| Action | Rule (domain function) |
| --- | --- |
| Post, story, share | `checkCanPost`: staff with `community.post` on the audience (coaches: own teams); a guardian or athlete with `community.participate` **and** the academy setting for their kind on; the audience inside the caller's grants; rules accepted. |
| Hold on publish | `publishState`: `held` when the author is under 18 and `community.minors.holdForApproval` is on (`minor_author`), when `community.preModeration` is on (`pre_moderation`), or when the text filter matches (`filter`); else `published`. |
| Media | `checkMedia`: up to 10 photos or 1 clip; a story has exactly one. At least one tagged athlete or the explicit "no athletes shown" confirmation; every tagged athlete has photo consent (`athlete_facts.photo_consent`, fed by `people.athlete-updated`: every linked guardian said yes, so one refusing wins; an athlete with no facts has none). Refusal says how many lack consent, never who. |
| Comment, reply | `checkCanComment`: in the audience, rules accepted, comments not off, not blocked by the post's author; under-18: only with `community.minors.comments` on, and held; replies only to a top-level comment. |
| React | anyone who can see the item; one emoji (`isSingleEmoji`); a second replaces the first. |
| Share | `checkCanShare`: can post to the new audience; the original is a published, non-story post the caller can see; the new audience is **inside** the original's audience (never wider); tagged athletes are carried over and consent re-checked. |
| Report | anyone who can see the item, not on their own item. |
| Moderate | `community.moderate` on the item's audience path. |
| Oversee | `community.oversee` (restricted, DSL rota): any item in any state; each read audited as `record.viewed`. |
| Go live | `community.live` on the audience (coaches: own teams). |

There is **no private reply and no direct message** anywhere in this service.

## 5. Safeguards (each has a test in §13)

| Safeguard | Where enforced |
| --- | --- |
| Members only, never public | every endpoint `auth: true`; `tenantCaller()`; no unsigned URL; no share link. |
| No cross-academy content | RLS ENABLE + FORCE + ORM tenant filter; a foreign id answers `not_found`. |
| Photo consent before a child appears | `checkMedia` at publish, again on every read (`consentStillHolds`), and on `people.athlete-updated` with `photoConsent = false`: every published post or story tagging the athlete is held (`consent_withdrawn`) and the poster is told. |
| Posting defaults | settings default to staff only; under-18 hold on by default. |
| No adult ↔ child private contact | no endpoint exists; replies are public to the audience. |
| Guardians see comments on their child's posts | visibility rule 2. |
| DSL oversight, logged | `community.oversee`, `record.viewed` audit per read; on the support Stripping List. |
| Report, block, moderation contact everywhere | every post, comment, story and live session wire carries `canReport`; `communityHome` carries the contact and the rules. |
| Filter hook | `screenCommunityText` (academy blocked words + a built-in list; `packages/academorix/domain/src/core/community/filter.ts`) behind the `CommunityTextFilter` type, which the service can chain to a provider; a match holds the item. |
| No automated image moderation | there is no image-moderation provider and no hook for one (the filter above is text only). Photos rely on photo consent, the files virus scan and human moderation (reports, the queue, the DSL). |
| Rate limits | per member per window: posts, comments, reactions, reports (`cache.ts` counters). |
| No child's name or media in push, analytics, logs | fixed notification sentences; audit and logs carry ids and counts; analytics events carry enums only. |
| Media | photos through `services/platform/files` (purpose `community_media`, virus scan, private bucket); only the derived EXIF-free variant is ever signed (5 minutes). |
| Flag off | server-side: every exposed endpoint refuses with `failed_precondition` while the `community` module is off for the academy. |

## 6. API (`/community/*`, all `auth: true`)

Reads: `communityHome`, `communityFeed`, `communityPost`, `communityStories`,
`communityComments`, `communityTaggable`, `communityBlocks`, `communityFollows`,
`moderationQueue`, `communityOversight`, `communityOversightPost`, `liveSessions`, `liveSession`,
`livePreflight`.

Writes (all take `Idempotency-Key`): `createPost`, `updatePost`, `deletePost`, `viewStory`,
`addComment`, `deleteComment`, `setReaction`, `reportContent`, `setBlock`, `setFollow`,
`acceptRules`, `decideModeration`, `requestClipUpload`, `startLiveSession`, `endLiveSession`
(starting a stream answers with the stream key once, so it is not replayed from the idempotency
store; a retry finds the session already live and answers without the key).

Tenant, user and scope come from the session. The audience is named by scope path or team id and
checked against the caller's grants. Lists are cursor-paginated (`limit` ≤ 50).

Client contract: `packages/academorix/api/src/core/comms/community.ts`; routes
`http/routes-community.ts`; hooks `react/community.tsx`.

## 7. Settings (`settings-definitions.ts`, spec 049)

`community.posting.guardians` (false) · `community.posting.athletes` (false) ·
`community.minors.comments` (false) · `community.minors.holdForApproval` (true) ·
`community.preModeration` (false) · `community.reportThreshold` (3) ·
`community.blockedWords` ("") · `community.moderationContact` ("") ·
`community.keepLeaverPosts` (false) · `community.live.replayDays` (7).

## 8. Notifications

Category `community` (new), opt-in by following. Kinds: `post_published`, `story_published`,
`live_started`, `comment_on_post`, `reply_to_comment`, `post_held` (to the author),
`consent_withdrawn` (to the poster), `moderation_needed` (to moderators), `safety_review` (to the safeguarding lead rota on every child-safety report or escalation; mandatory and urgent). Titles and bodies are
fixed sentences; `data` carries ids only.

## 9. Video: clips, live and replay

`services/academorix/comms/community/src/modules/live/functions/provider.function.ts` defines `VideoProvider`:

```ts
createUpload(input)  → { assetRef, uploadUrl }             // direct upload from the device
asset(assetRef)      → { status: "processing" | "ready" | "failed", durationSeconds }
playback({ ref })    → { url, expiresAt }                  // signed, 15 minutes
deleteAsset(assetRef)
createStream(input)  → { streamRef, ingestUrl, streamKey } // the key is handed out once
endStream(streamRef) → { replayAssetRef | null }
deleteStream(streamRef)                                    // the stream and every recording
```

**Cloudflare Stream** is the provider (`video/cloudflare.ts`, ADR 0034, owner decision
2026-11-11). Every clip and live input is created with signed URLs required, so nothing plays
with a bare id; the service signs each playback token itself after its audience check. The fake
(`video/fake.ts`) stands in under test and on a developer's machine. With the `CloudflareStream`
secret unset or `off`, `communityHome.video` is false and the clients hide clip upload and
"Go live".

A clip may be posted while Cloudflare is still preparing it: it shows as "preparing" and the
read path asks the provider until it is ready, then remembers.

Broadcasting: the starter is shown the server URL and stream key once and uses a streaming app.
An in-app camera broadcaster is a follow-up (native library, new app build, its own ADR).

Owner steps to switch video on in an environment:

1. Cloudflare dashboard → Stream: subscribe (Stream is billed per minute stored and delivered).
2. Create an API token with **Stream: Edit** on the account.
3. Run `pnpm academorix secrets cloudflare-stream-setup`, paste the clipboard into
   Infisical as `CloudflareStream`, run the sync it prints.
4. Before any of that: `CloudflareStream` must exist (empty or `off`) in every environment, or
   the deploy that carries this code fails.

Live comments and reactions reuse `comments` / `reactions` with `target_type = 'live'`. Clients
follow `GET /community/stream` (CD-15): ids-only frames (`post`, `comment`, `reaction`, `live`) that
say "refetch"; a client polls (3 s for a live session's comments) only while the socket is down.

The stream copies messaging's relay (`community-fanout` topic, tenant = room, 25 s ping, 30 minute
lifetime). Who hears a frame is decided in the hub, per connection: each connection keeps the
viewer snapshot (staff grants, family teams, children, blocks) taken when it opened, and a notice
is delivered only when `communityVisible` holds for that viewer on the item's audience path, author
and tagged athletes, the rule the lists use. A held item is announced to its author only; a viewer
who blocked the actor is not told. A member who can't see an item never hears that it changed.
The snapshot is re-read on every reconnect, so a revoked grant stops frames within 30 minutes.

## 10. Retention and erasure

- Stories: stop being returned at `expires_at`; the hourly purge deletes their media and row
  unless an open report exists (then they follow the removed-item rule).
- Removed items: `retain_until` = removal + 7 y (a minor involved) or 2 y; `media_purge_at` =
  removal + 30 days unless an open report (CD-13). The daily cron purges both.
- Tenant erasure: `handleTenantErasure` deletes every table (`erasure.ts`).
- Account erasure (`identity.account-erased`): for each known tenant, the member's posts are
  removed and their media deleted, their comments are kept with the author name replaced by
  "Deleted user", and their reactions, follows, blocks, story views and rules acceptance are
  deleted.
- Leaving the academy (`iam.grant-changed`, `revoked`, no grant left): the member's published
  posts are held unless `community.keepLeaverPosts` is on.

## 11. Clients

Mobile (`apps/academorix/mobile`): a Community tab (feed with the story tray on top), story viewer,
composer (`formSheet`), post detail, comment sheet with replies, reaction bar + emoji picker,
report / block / hide menu, rules gate, moderation list for staff, live list and viewer. HeroUI
Native / Native Pro, Uniwind tokens, `ListScreen`, haptics on confirmations, en / ar / ru, RTL.

Console (`apps/academorix/console`): Community page (feed + composer), moderation queue (`ResourceTable`,
approve / remove / escalate), settings rows (settings registry), live sessions list. HeroUI v3 /
Pro, platform primitives.

Both read the `community` module flag; with it off no entry point renders.

## 12. Turning it on

The flag stays off in production and staging until all four are true (`decisions.md` CD-9): store answers
updated, a moderation process and contact named, the DPIA signed off, a video provider chosen (or
live and clips left off).

## 13. Tests

Domain (`packages/academorix/domain/src/core/community/*.test.ts`): visibility, posting, hold,
consent gate, comments and replies, reactions, share-never-wider, report threshold, retention
dates, name masking, notification text.

Service (`services/academorix/comms/community/*.test.ts`, Encore + Postgres): `isolation.test.ts` (tenant B
on tenant A: list, get, write, RLS fail-closed, ORM guard), `migrations.test.ts`,
`community.test.ts` (audience rules, safeguards, moderation, stories expiry),
`consent.test.ts` (withdrawal holds posts), `erasure.test.ts` (tenant + account),
`live.test.ts` (fake provider, tokens, consent confirmation, replay purge).
