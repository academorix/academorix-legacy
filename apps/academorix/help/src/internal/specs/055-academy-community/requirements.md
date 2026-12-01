# Requirements Document

## Intake

**Problem:** An academy has no shared place for its own community. Match photos, clips and
"well done U12s" posts go to public Instagram accounts or parent WhatsApp groups that the academy
doesn't control, where a child's photo can be posted without the guardian's photo consent and
nobody can take it down. The owner raised an academy community on 2026-10-10 (the retired
TASKLIST item 5.15, commit `31700694`; open row `cbc6fc6270:docs/history/REMAINING-TASKS.md` 15.41): an academy-scoped
feed, 24-hour stories (match highlights) and live match streaming with live comments and
reactions, for academy members only.

**Risk class:** critical. User-generated content about and around children: photos and video of
minors, comments from adults, live video. It changes the App Store answer on user-generated
content (Guideline 1.2: report, block, filter, moderation contact) and the Google Play content
rating and Families policy answers (UGC = yes). It adds a video provider and video storage.

**Lifecycle path:** full spec. `design.md` was written on 2026-11-11, when the
owner asked for the build to start on its own branch; `decisions.md` records the option taken for
each question and which ones the owner still confirms. Where the 2026-11-11 request widens a
requirement below (replies, emoji picker, guardian / athlete posting, sharing, following),
`design.md` says so and wins.

## Discovery

**Current behaviour:**

- No feed, story, post, reaction or stream code exists in `services/`, `packages/` or `apps/`.
- Photo consent exists per guardian link: `consents.photo` with a consent log
  (`packages/academorix/domain/src/core/people/athletes.ts`, `effectiveConsents()` → `EffectiveConsent`; one
  guardian refusing wins). Safety already exposes it to coaches as `mediaConsent`
  (`services/academorix/care/safety/src/modules/session_safety/actions/coach.action.ts:174`). A `photo_consent` document kind exists
  (`athletes.ts:211`).
- Messaging holds the safeguarding rules for who may talk to whom
  (`packages/academorix/domain/src/core/safety/messaging.ts` `checkMessageThread`, guardian copied on
  every staff ↔ under-18 thread, no staff delete, 7 y / 2 y retention) and already has a report
  path (`services/academorix/comms/messaging/src/modules/messaging/actions/api.action.ts` `reportMessage`, reports classed special /
  safeguarding, the reporter can't read the case).
- Files: `services/platform/files` is a private bucket, keys `<tenant>/<file>`, signed URLs only,
  no CDN. It is sized for documents and photos, not video transcoding or streaming.
- Realtime: `services/platform/live` forwards ids-only `record-changed` notices to **staff**
  grants only (family grants hear nothing); `services/academorix/comms/messaging/src/modules/messaging/actions/stream.action.ts` streams to thread
  members. Neither carries content to families at broadcast scale.
- Notifications: `services/platform/notifications` (inbox, Expo push, delivery log). No community
  kinds.
- `not-built-yet.md`: Cloudflare R2 and any storage SDK are off the list (use Encore object
  storage → S3); no new service without placement and an ADR; no runtime schema engine.
- HeroUI Native / Native Pro have no emoji picker and no video player component (owner note
  in item 5.15).

**Repository topology (expected, design.md confirms):** a new academorix service for posts,
stories, comments, reactions, reports and stream sessions (placement in `decisions.md` CD-1);
`services/platform/files` (image upload path reused); `services/platform/notifications` (new
kinds); `services/academorix/care/safety` (photo consent read, safeguarding concern hand-off);
`packages/academorix/domain` (community rules: who may post, who may comment, consent gate,
retention); `packages/academorix/api` (hooks); `apps/academorix/mobile` (feed, stories, live viewer);
`apps/academorix/console` (moderation queue, community settings, go-live); `packages/figentra/i18n`
(en / ar / ru).

**Dependencies:** ADRs for the streaming provider, video storage and the two client dependencies
(`decisions.md` CD-2…CD-4); spec 050 (mobile routes, push routing); spec 054 (staff persona, for
moderators on mobile); module flag `community` (new, `pilot: false` until launch).

**Ownership:** `architecture-guardian` (ADRs, placement), `service-builder`, `mobile-builder`,
`console-builder`, `security-review` (UGC + minors), `test-engineer`, the owner
(`decisions.md`).

**Constraints:** `AGENTS.md` rules 1–10 and its PII table; `tenancy.md` (two-layer isolation,
`scope_id` + `scope_path`); `http-conventions.md` (prefixed ids, cursor lists, idempotency keys
on writes); `secrets.md` (provider keys are `secret("…")`, values set by a human);
`module-boundary.md`; `apps/academorix/help/src/internal/standards/ui.md`.

## Introduction

The academy community is an academy-scoped, members-only space with three surfaces: a **Feed**
(posts with photos, short clips, reactions and comments), **Stories** (posts that disappear after
24 hours, used for match highlights) and **Live** (a staff-run live stream of a match with live
comments and reactions). It is never public, never indexed and never shared across academies.

**Users:** the Poster (staff with `community.post`), the Member (guardians, adult athletes,
staff), the Minor Athlete (an athlete under 18), the Guardian (consent holder), the Moderator
(staff with `community.moderate`), the DSL, the App Reviewer.

**Business outcome:** families see their academy's news and their child's match in one trusted
place; the academy controls what is posted and can take anything down; no child appears in
community media without photo consent.

**In scope:** feed, stories and live for one academy and its scope tree; posting rules;
photo-consent gating of media; comments and reactions; report, block, hide and the moderation
queue; retention and deletion; notifications; App Store and Play policy answers; analytics with no
personal data.

**Out of scope:** direct messages (messaging owns them); public or cross-academy feeds; reposting
to social networks; paid or ticketed streams; recording a stream to VOD beyond the replay window
in Requirement 7; athlete-to-athlete posting; automated face recognition (Vision's consent rules
apply and it isn't wired here).

**Measurable success:** a coach posts match photos in ≤ 4 taps and the post shows only to
members of that team's scope (1.2, 2.1). A post showing a child without photo consent never
reaches a Member (3.1). A reported post is hidden from the reporter at once and reaches the
moderation queue within 1 minute (6.1, 6.3). A live stream reaches members with ≤ 10 s latency
(7.3).

## Glossary

| Term | Definition |
| --- | --- |
| Community | The members-only space of one academy (tenant). Content belongs to a scope node and is visible to members whose grants sit at or below that node's path, or above it. |
| Post | A Feed item: text (≤ 2,000 chars), up to 10 images or 1 Clip, an audience scope and a tagged-athlete list. |
| Clip | A short video (≤ 60 s, ≤ 200 MB) attached to a Post or Story. |
| Story | A Post with `expiresAt = createdAt + 24 h`, shown in the stories rail; one image or one Clip. |
| Live Session | A staff-started live stream linked to a scheduled event (match), with live comments and reactions. |
| Tagged Athlete | An athlete the Poster marks as shown in the media. Tagging drives the consent gate. |
| Media Consent | `effectiveConsents(links).photo.granted` for the Tagged Athlete at publish time and at read time. |
| Audience | The scope node a Post, Story or Live Session is shown to (team, branch, academy). Never wider than the Poster's grant. |
| Report | A Member's flag on a Post, Comment or Live Session with a reason (`inappropriate`, `child_safety`, `bullying`, `spam`, `other`). `child_safety` also opens a safeguarding concern. |
| Moderation Queue | The console list of reported or held items for Moderators. |
| Hold | A state where an item is visible only to its author and Moderators until approved. |

## Requirements

### Requirement 1: Post to the academy feed

**User Story:** As a coach, I want to post photos and a short clip from today's match to my
team's families, so that they see it without a WhatsApp group.

#### Acceptance Criteria

1. WHEN a caller with `community.post` creates a Post, THE community service SHALL store it with `tenant_id`, `scope_id` and `scope_path` from the chosen Audience, and SHALL reject an Audience outside the caller's grants with `permission_denied`.
2. THE create endpoint SHALL require an `Idempotency-Key`, and a repeated key within 24 h SHALL return the first Post.
3. THE community service SHALL accept images (JPEG, PNG, HEIC, WebP, ≤ 20 MB each, ≤ 10) and at most one Clip (≤ 60 s, ≤ 200 MB), and SHALL reject other types with `invalid_argument`.
4. WHEN media is uploaded, THE service SHALL strip EXIF location data before any Member can read it.
5. IF a caller without `community.post` (guardian, athlete, viewer) tries to create a Post or Story, THEN THE service SHALL answer `permission_denied`.
6. WHERE the academy setting `community.preModeration` is on, THE service SHALL put new Posts in Hold until a Moderator approves.

### Requirement 2: See the feed

**User Story:** As a guardian, I want my academy's feed for my child's teams, so that I follow
the season.

#### Acceptance Criteria

1. WHEN a Member lists the feed, THE service SHALL return only Posts of the Member's active tenant whose Audience path contains, or is contained by, one of the Member's granted paths, newest first, cursor-paginated (`limit` ≤ 50), through `withScope` and RLS (ENABLE + FORCE).
2. THE service SHALL never return a Post of another tenant, and a direct read of another tenant's Post id SHALL answer `not_found`.
3. THE feed SHALL never be reachable without authentication, and no Post, image or Clip SHALL have a public or unsigned URL; media URLs SHALL be signed and expire in ≤ 15 minutes.
4. THE Mobile App SHALL show the feed with HeroUI Native components, pull-to-refresh, RTL layout and all strings in en, ar and ru.
5. WHILE the `community` module flag is off, THE Mobile App and Console SHALL hide every community entry point.

### Requirement 3: Protect children in media (photo consent)

**User Story:** As a guardian who refused photo consent, I want my child never shown in the
community, so that my decision is respected.

#### Acceptance Criteria

1. WHEN a Poster publishes media, THE service SHALL require at least one Tagged Athlete or an explicit "no athletes shown" confirmation, and IF any Tagged Athlete lacks Media Consent, THEN THE service SHALL refuse with `failed_precondition` naming the count of athletes without consent, never their names to others.
2. WHEN a guardian withdraws photo consent, THE service SHALL Hold every Post and Story tagging that athlete within 5 minutes, and SHALL notify the Poster to edit or remove it.
3. THE Mobile App SHALL show the Poster each tagged athlete's consent state before publishing, using the server's answer only.
4. THE service SHALL never show a Tagged Athlete's name, age or team to Members outside the athlete's own guardians and staff; Members see the media and the caption only.
5. IF a Member reports a Post with reason `child_safety`, THEN THE service SHALL Hold it at once and SHALL raise a safeguarding concern to the DSL rota through the safety service, carrying ids only.

### Requirement 4: Stories

**User Story:** As an academy, I want 24-hour match highlights at the top of the app, so that
families see today's moments.

#### Acceptance Criteria

1. WHEN a Poster creates a Story, THE service SHALL set `expiresAt = createdAt + 24 h`, apply Requirements 1 and 3, and show it in the stories rail of Members in its Audience.
2. WHEN a Story expires, THE service SHALL stop returning it at once and SHALL delete its media within 24 h, except while it is under an open Report or safeguarding concern.
3. THE stories rail SHALL show each Audience node's stories in order, mark seen ones per Member, and record a view count for the Poster only (no viewer list).

### Requirement 5: Comments, reactions and the emoji picker

**User Story:** As a guardian, I want to react and comment on a post, so that I can cheer the team.

#### Acceptance Criteria

1. WHEN a guardian, an adult athlete (18+) or a staff member in the Audience comments, THE service SHALL store the comment (≤ 500 chars) with an `Idempotency-Key`; IF a Minor Athlete comments, THEN THE service SHALL refuse with `permission_denied` unless decision CD-6 allows it.
2. THE service SHALL allow one reaction per Member per item from a fixed set of emoji (decision CD-4), and a second reaction SHALL replace the first.
3. THE service SHALL never offer a reply-in-private or DM from a comment; direct contact goes through messaging and its safeguarding rules (`checkMessageThread`).
4. THE service SHALL run every comment through the academy's blocked-words filter before publishing; a match SHALL Hold the comment for a Moderator.
5. THE Poster and Moderators SHALL be able to turn comments off on a Post.

### Requirement 6: Report, block and moderate (App Store 1.2)

**User Story:** As a Member, I want to report and block, and as a Moderator, to act on reports,
so that the community stays safe.

#### Acceptance Criteria

1. WHEN a Member reports an item, THE service SHALL hide it from that Member at once, record the report (reporter, reason, item id), and SHALL not let the reporter read moderation notes.
2. WHEN a Member blocks another Member, THE service SHALL hide the blocked Member's posts and comments from the blocker in every list and live session.
3. WHEN an item reaches the configured report threshold (default 3) or any `child_safety` report, THE service SHALL Hold it, and THE Moderation Queue SHALL show it within 1 minute.
4. THE Moderator SHALL approve, remove (with a reason) or escalate to the DSL; every action SHALL be audited with ids and the reason, never the content.
5. THE Console and Mobile App SHALL show a published contact for moderation questions and the community rules, which every Member SHALL accept once before posting or commenting.
6. THE service SHALL let an author delete their own Post or comment, and SHALL keep a removed item's record for the retention in Requirement 9 for safeguarding evidence.

### Requirement 7: Live match streaming

**User Story:** As a guardian who can't attend, I want to watch my child's match live and
cheer, so that I don't miss it.

#### Acceptance Criteria

1. WHEN staff with `community.live` start a Live Session for a scheduled event, THE service SHALL create a provider stream (decision CD-2), store only the provider's ids (stream key as a provider reference, never in a client log), and show the session to the event's Audience.
2. THE viewer SHALL get a short-lived signed playback token (15 minutes; the provider cannot bind it to one viewer) issued after the Member's audience check; playback without a valid token SHALL fail.
3. THE stream SHALL reach viewers with ≤ 10 s glass-to-glass latency on a 4G connection.
4. WHILE a Live Session is on, THE live comments and reactions SHALL follow Requirements 5 and 6, and a Moderator SHALL be able to remove a comment or end the session.
5. IF any athlete taking part lacks Media Consent, THEN THE service SHALL warn the starter and require them to confirm the camera excludes that athlete, and SHALL record the confirmation with who and when.
6. WHEN the session ends, THE replay SHALL be available to the same Audience for 7 days (decision CD-5), then deleted at the provider.

### Requirement 8: Notifications

#### Acceptance Criteria

1. WHEN a Post, Story or Live Session is published, THE notifications service SHALL notify the Audience's Members who opted in, with a title that never names a child.
2. WHEN someone comments on a Member's Post or replies, THE service SHALL notify that Member, respecting per-kind preferences and quiet hours.
3. THE notification preview SHALL be ≤ 90 characters and SHALL never contain media or an athlete name.

### Requirement 9: Retention, deletion and privacy

#### Acceptance Criteria

1. THE service SHALL keep Posts and comments until deleted by the author or a Moderator, and SHALL purge removed items and their reports after the safeguarding retention (7 y if a minor is involved, 2 y otherwise, `DEFAULT_RETENTION`).
2. WHEN a Member leaves the academy, THE service SHALL keep their posts visible only if the academy setting allows it, else Hold them; WHEN a person is erased, THE service SHALL delete their media and anonymise their comments.
3. THE service AGENTS.md SHALL carry a PII table, and THE community tables SHALL have `tenant_id`, RLS ENABLE + FORCE and an `isolation.test.ts`.
4. THE analytics events (`community_post_created`, `community_story_viewed`, `community_live_joined`, `community_reported`) SHALL carry catalogued props only and no person, athlete or content.

### Requirement 10: Store policy

#### Acceptance Criteria

1. THE App Store submission SHALL describe the UGC controls (filter, report, block, moderation contact, rules acceptance) and give a demo account with sample community content.
2. THE Google Play content rating and Families policy questionnaire SHALL be updated to "users can interact / share content" before the first release with the `community` flag on.
