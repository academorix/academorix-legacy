# community — agent notes

- Rules live in `@academorix/domain` (`community/`). The service loads facts and asks the domain;
  never re-derive who may see, post, comment or moderate here or in a client.
- Children use this. Never add: a private reply or direct message; a public or unsigned URL; a
  share link out of the academy (the one way out is CD-22 below: staff, text only); a way to publish media without the photo-consent gate; a hard
  delete of a post or comment by a person (remove sets a state; purges and erasure delete).
- Tenant, user and reach come from AuthData, safety's care read model and `athlete_facts` only.
  A guardian's or athlete's role grant (on the academy root) never widens what they see: their
  reach is their own athletes' nodes and the nodes above.
- Never copy a caption, a comment or an athlete's name into audit, logs, notifications or
  analytics: ids, counts and enums only. Notification wording is fixed per kind
  (`communityNotice`).
- Photos: purpose `community_media`; members only ever get the derived EXIF-free variant, signed
  by this service after its own checks (`files.ownedFileUrls`). Clips, streams and replays: the
  `VideoProvider` only; a stream key is never stored, logged or audited.
- Video is Cloudflare Stream (ADR 0034), configured by the one secret `CloudflareStream` (read only
  through `readAppSecret`; unset or `off` = video off). Everything is created with signed URLs
  required. The fake runs in test and development only; tests never reach Cloudflare.
- Automated image moderation (COM-13, ACA-987, CTO decision 26 Nov): `image-scan.ts` behind the
  neutral `ImageModerationProvider` (`image-scan/`). Google Cloud Vision SafeSearch on GCP (signed
  with the service's own GCP identity: no key, no secret), AWS Rekognition replaces it after the AWS
  move by adding an adapter and a registry line; the fake in test and local work. A scan **only
  holds** (`holdReason: "image_scan"`) for a moderator: never remove, delete or ban from a scan.
  SafeSearch holds at LIKELY or VERY_LIKELY adult, violence or racy (`SAFESEARCH_HOLD_AT`). A
  scan that can't finish holds too (no provider here, or no verdict 30 minutes after posting).
  The Vision API is enabled in the app project by `infra/gcp-app` (`vision-api.tf`, applied by CI),
  never by hand.
  A photo held by files for a staff photo notice (ACA-683 #8d d2) answers `notice_held`: the post
  is held at the deadline as before, but `sweepNoticeHeldPosts` checks it again every sweep and
  lifts the image check's own hold once the photo hold lifted and the check passed (audited
  `community_post.released`, ids only); any other hold reason is never touched, and a notice
  hold never takes over a pre-moderation hold's reason (`image-hold-lift.ts`).
  Until a published post's photos pass, they are signed for nobody (`imageScanPending`). Only the
  derived EXIF-free copy is sent, as bytes, to the EU endpoint; audit, logs and notices carry
  value-free codes (`adult`, `no_provider`, `http_403`), never a provider label, score or message.
- Live ingest is RTMPS only. Never read, return or hand out the live input's WebRTC (WHIP)
  publish URL: Cloudflare does not record a WHIP input or play it over HLS, so it would have no
  evidence recording and no replay (ADR 0034 §7, decisions.md CD-21).
- Every exposed handler starts with `await gatedCaller()` (the flag gate) and then goes through
  `run()` (the gate again, cached, and `community.view`). Nothing — input checks, rate counters,
  cross-service calls, the video provider — runs before the gate; `gate.test.ts` enforces it and
  lists every endpoint, so a new endpoint must be added there.
- A child-safety report pauses a live stream (`live_sessions.paused_at`): no playback, comments or
  reactions for anyone but a `community.oversee` holder, who alone resumes or removes it (the
  academy owner may also end it). A stream ever paused or reported for child safety keeps its
  recording, never as a public replay, until the lead closes the review (decisions.md CD-18).
  Resuming is not closing: a resumed stream stays in the lead's queue (`review_closed_at` empty)
  and, once it ends, offers "Close review" (ACA-988).
- Sharing to the academy's own public social channels (decisions.md CD-22, `api-external.ts`,
  `external/`): off by default (`community.externalPublishing`), restricted
  `community.publish_external` (owner / admin), one post at a time, never automatic. The server
  asks `communityExternalRefusals` (domain) before every send: every tagged athlete needs photo
  consent and an explicit Consent Centre Marketing "yes" (`communityMarketingConsent`). **Text
  only**: never send a photo or clip to the provider (Buffer needs a public, long-lived link). The
  academy's Buffer key is the write-only settings secret `community.externalPublishing.buffer.token`,
  read per request through `settings.readSecret` (`external/registry.ts`), never returned, cached,
  logged or audited; the provider's error text never travels (codes and fixed sentences only).
  Each send is an `external_publications` row written before anything leaves; a Photo / Marketing
  / (clip) Video "no", or the athlete being archived, marks it `consent_withdrawn` and tells
  owners / admins (`withdrawExternal` in `lifecycle.ts`). The fake publisher runs in test and
  local development; tests never reach Buffer.
- The records after a send live in `external-records.ts`. Rules that must hold:
  - **The text is part of the gate.** An athlete the text names in full (`communityNamesInText`
    against `athlete_facts`) must be tagged, and every send needs the sender's `textConfirmed`
    (recorded on the row). The consent check and every withdrawal follow the tags only.
  - **The record outlives the post**: no foreign key to `posts`, never deleted by a purge or an
    account erasure (the text is still on the channel). It goes with the academy's erasure.
  - **States**: `sending` → `sent` | `unconfirmed` (no answer: a timeout, a dropped connection, a
    5xx, `ExternalPublishError.outcomeUnknown`) | `failed` (a definite refusal: nothing left).
    `sending`, `sent` and `unconfirmed` are "still out" (`COMMUNITY_EXTERNAL_OPEN_STATES`): every
    withdrawal filter uses that set, never a literal list. A `sending` row older than 10 minutes
    becomes `unconfirmed` (`resolveStaleSending`, the 15-minute job). One standing (`sending` /
    `sent`) row per post and channel (`external_publications_standing_uq`); an `unconfirmed` one is
    sent again only with `resend`.
  - **Take-downs**: `consent_withdrawn` (consent) and `take_down` (`markTakeDown`: the post was
    removed, or reported / held / escalated for child safety). A new path that removes a post or
    puts it under child-safety review calls `markTakeDown` in its transaction and
    `sendTakeDownNotices` after it.
  - **The notice is durable**: `notified_at` is set only after notifications took it. A
    subscription sends with `must: true` (a failure throws, the message is redelivered); the
    15-minute job (`reconcileExternal`) sends what is left. Never mark a row notified first.
  - **The key**: `externalToken()` is called only after `community.publish_external`, `postFor`
    and every refusal have passed.
- `Ctx.factsMissing`: the facts copy is not there for this request (the academy is off and a
  member was still let in, or the flag could not be read). "No fact" is then not "no consent":
  tagged items are hidden for the request and **nothing is held or written for it** (`views.ts`);
  sharing outside is refused. A real withdrawal while off still holds posts (the subscriptions)
  and deletes the child's team replays (`audienceFromPeople` in `lifecycle.ts`).
- `athlete_facts` is a copy of people's children (names, dates of birth, consents, team paths):
  copied only while the community is on for the academy and **deleted when it is switched off**
  (`onFlagOverrideChanged` in `lifecycle.ts`, on `config.flag-override-changed`: tenant layer,
  value off or removed, and `communityOnForAcademy(…, { fresh: true })` now off; a failed flag
  read throws, never purges). Posts and evidence stay; `facts_synced_at = NULL` makes the next
  request after it is back on copy them again (`syncFactsOnce` copies only when the academy's own
  answer, read afresh, is on). While off, a withdrawal still holds posts without copying facts:
  people's photo consent and a Consent Centre Photo or Video "no" alike (`applyConsentDecision`).
  Never make a facts copy for an academy that is off: a new facts row is made only under
  `lockFacts` with the academy's answer read afresh (an athlete event, the first request's copy),
  and the switch-off purge takes the same lock (review 2026-11-12, L1 / F7). An academy not in
  `known_tenants` costs a facts event one local read and no flag lookup (F8).
- Lost events: the 15-minute `reconcileConsents` re-reads people's photo consent and status
  (`reconcileAthleteFacts`, `people.athleteFacts`) and the Consent Centre (`safety.mediaConsents`)
  and applies what differs through the same code as the events (`applyAthleteFacts`,
  `applyConsentDecision`). A new consent source gets a re-read there too.
- Consent Centre answers (ACA-2584 D-A): keep the answer IN FORCE (`inForce`, `mediaConsents`'
  `granted`), ordered by (`decisionsThrough`, `resolvedAt`) in `cc_*_at` / `cc_*_resolved_at`
  (`consent-order.ts`, as people's mirror does), never by the standing decision's own time: a
  guardian's own no can be older than a second guardian's yes it outranks.
- The blocked-words filter (`screenCommunityText`, domain) has built-in English, Arabic and
  Russian lists; the Arabic and Russian ones are a DRAFT for a native speaker's review
  (decisions.md CD-23). Never put a person's or child's name in a list, and never log or audit a
  matched term (the hit count only).
- After the independent review of 2026-11-12 (keep these true):
  - **The author is never told about a child-safety review** (B1): `postViews` / `commentViews`
    answer no `holdReason` and no `removedReason` to the author of an item held for child safety,
    under an open child-safety report or escalated (`authorReasonHidden` in `review.ts`); a
    moderator's own such item is left out of their queue.
  - **Account erasure never deletes evidence or a minor's comment** (B2): a post with a comment
    under it that is held, reported or escalated, or a minor's inside its 7 years, is kept,
    anonymised and removed from sight (`onAccountErased`).
  - **A photo belongs to one post for good** (H1): `mediaFor` refuses a file that is already
    attached (`files.fileOwners`), and `files.attachFiles` refuses to re-own `community_media`.
  - **Every child-safety report and escalation opens a safeguarding case** (M1, CD-26):
    `handOffConcern` in `concerns.ts` calls `safety.raiseCommunityConcern` as the system, with
    ids only; `reconcileConcerns` (15-minute job) raises what failed. Never call
    `safety.raiseConcern` (the reporter's own right) from here.
  - **Consent withdrawn = no replay** (M4): `live_sessions.no_replay` is set for every session
    of the child's audience first; every read checks it and the hourly purge deletes from it.
  - **Followers are checked when the notice goes** (M5): `followersOf` keeps current staff
    (iam), athletes in the audience and guardians with an active link only.
  - **Contact details hold a comment or a family post** (M6, CD-25): pass
    `{ contactDetails: … }` to `screenCommunityText`.
  - **Switched off = nothing running** (F6): `onFlagOverrideChanged` ends every live stream
    (`endLiveSessions`) and closes the academy's stream connections (`hub.closeTenant`).
- Spaces, pins and posters (ACA-881, CTO ruling 26 Nov, `api-spaces.ts`): a **space is a scope
  node the member can already see** (academy, branch or team), never an entity with its own
  membership. The list and the header open only nodes inside `communitySpaceVisible` (the feed's
  audience rule); anything else is `not_found`. A space's feed and album are `communityFeed` /
  `communityAlbum` with `scopePath` — the feed's own read, so a space never returns a post the
  feed would not. Node names come from `tenancy.scopeNodes` (RLS-confined to the caller's academy).
  Pins: `community.moderate` on the post's own node, published posts only (no story, no share), at
  most `COMMUNITY_PINS_PER_SPACE` in force per node, counted under `lockPins` (a per-node advisory
  lock); an end date is at most 30 days ahead; a removed post drops its pin (`removePost`). Poster
  headline: staff posts only, screened with the body by `screenCommunityText` and kept in
  `post_versions` on an edit; never in audit (a boolean only). The blocked list names each member by
  the name they were last shown under in this academy (`author_name` of their newest post or
  comment), for the caller's own list only — never a lookup in identity.
- The stream (`stream.ts`) sends ids only, never text, a name or an emoji; who hears a frame is
  decided per connection with `communityVisible`, the same rule as the lists.

## PII

| Data | Table | Class | Notes |
| --- | --- | --- | --- |
| Post / story text, poster headline, author name, audience, tagged athlete ids; pin (who pinned, when, until) | `posts` | pii / **safeguarding evidence** | members in the audience and the tagged child's guardians; removed items kept 7y (minor involved) / 2y; stories gone after 24 h; the pinner's id is internal (shown to nobody) |
| Photos (file slots), clip and replay references | `posts.media`, `live_sessions`; bytes in files / the video provider | pii (images of children) | photo consent required; derived EXIF-free copy, 5-minute signed URL; removed media purged after 30 days unless a report is open |
| Automated image check (state, value-free code, when) | `posts.image_scan`, `image_scan_code`, `image_scanned_at`; the derived copy's bytes go to Google Cloud Vision SafeSearch (EU endpoint, not kept by Vision) | internal | the verdict only holds a post for a moderator; no label, score or provider message is stored, logged or audited |
| Comment text, author name | `comments` | pii / **safeguarding evidence** | same audience as the item; no private replies; kept like posts |
| Reactions (member, emoji) | `reactions` | internal | counts shown, never who |
| Reports (reporter, reason, note, safety concern reference) | `reports` | **special** (safeguarding) | moderators see reasons and notes, never the reporter; the reporter can't read the outcome |
| Moderation trail (actor, action, reason) | `moderation_actions` | internal | moderators and the DSL; actor name anonymised on account erasure |
| Blocks, follows, story views, rules acceptance | `blocks`, `follows`, `story_views`, `rules_acceptances` | internal | the member's own; a story's view count to its poster only; the blocked list shows each blocked member's last shown `author_name` to the blocker only |
| Athlete facts (name, date of birth, node, team enrolments, photo consent, own login, Consent Centre photo / community video (ACA-3163: `community_video`, in force; the old coaching `cc_video` is no longer read) / marketing answers) | `athlete_facts` | pii | from `people.athlete-updated` and `safety.consent-changed` (backfill `people.athleteFacts` + `safety.mediaConsents`; both re-read every 15 minutes); the strictest answer wins (`communityMediaConsent`); names shown to staff tagging and to the child's own family only; copied only while the community is on and deleted when the academy's flag is switched off |
| Live session (title, starter, camera confirmation: who + when + count) | `live_sessions` | pii | no stream key is ever stored; starter name anonymised on account erasure |
| Previous versions of an edited post (text, poster headline, tagged athlete ids, state, who replaced it, when) | `post_versions` | pii / **safeguarding evidence** | the safeguarding lead only (oversight); a restrictive RLS policy refuses a read without `app.community_oversight` (set only by `communityOversightPost` and tenant erasure; review S4); deleted with the post, never before |
| Posts shared to social channels (post id, provider, channel id + name, mode, state, tagged athlete ids at send time, sender id + name and their "names no untagged athlete" confirmation, when, when the take-down notice went; no text, media or token) | `external_publications` | pii (sender name) | owners / admins (`community.publish_external`) and settings viewers; sender name anonymised on account erasure; **kept after the post is deleted** (the text is still on the channel, and a later consent withdrawal must find it), deleted on academy erasure |
| The academy's Buffer API key | `services/platform/settings` `secret_values` (sealed under the academy data key) | **secret** | write-only: never returned, logged or audited; read by this service only, per request |
| Issued clip uploads (provider video id, uploader, issued / used, post) | `clip_uploads` | internal | binds a clip to its uploader and academy, once; unposted uploads deleted at the provider after a day and on erasure |
