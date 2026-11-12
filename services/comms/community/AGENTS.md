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
  / (clip) Video "no" marks it `consent_withdrawn` and tells owners / admins
  (`withdrawExternal` in `lifecycle.ts`). The fake publisher runs in test and local development;
  tests never reach Buffer.
- The stream (`stream.ts`) sends ids only, never text, a name or an emoji; who hears a frame is
  decided per connection with `communityVisible`, the same rule as the lists.

## PII

| Data | Table | Class | Notes |
| --- | --- | --- | --- |
| Post / story text, author name, audience, tagged athlete ids | `posts` | pii / **safeguarding evidence** | members in the audience and the tagged child's guardians; removed items kept 7y (minor involved) / 2y; stories gone after 24 h |
| Photos (file slots), clip and replay references | `posts.media`, `live_sessions`; bytes in files / the video provider | pii (images of children) | photo consent required; derived EXIF-free copy, 5-minute signed URL; removed media purged after 30 days unless a report is open |
| Comment text, author name | `comments` | pii / **safeguarding evidence** | same audience as the item; no private replies; kept like posts |
| Reactions (member, emoji) | `reactions` | internal | counts shown, never who |
| Reports (reporter, reason, note, safety concern reference) | `reports` | **special** (safeguarding) | moderators see reasons and notes, never the reporter; the reporter can't read the outcome |
| Moderation trail (actor, action, reason) | `moderation_actions` | internal | moderators and the DSL |
| Blocks, follows, story views, rules acceptance | `blocks`, `follows`, `story_views`, `rules_acceptances` | internal | the member's own; a story's view count to its poster only |
| Athlete facts (name, date of birth, node, team enrolments, photo consent, own login, Consent Centre photo / video / marketing answers) | `athlete_facts` | pii | from `people.athlete-updated` and `safety.consent-changed` (backfill `safety.mediaConsents`); the strictest answer wins (`communityMediaConsent`); names shown to staff tagging and to the child's own family only |
| Live session (title, starter, camera confirmation: who + when + count) | `live_sessions` | pii | no stream key is ever stored |
| Previous versions of an edited post (text, tagged athlete ids, state, who replaced it, when) | `post_versions` | pii / **safeguarding evidence** | the safeguarding lead only (oversight); deleted with the post, never before |
| Posts shared to social channels (post id, provider, channel id + name, mode, state, tagged athlete ids at send time, sender id + name, when; no text, media or token) | `external_publications` | pii (sender name) | owners / admins (`community.publish_external`) and settings viewers; sender name anonymised on account erasure; deleted with the post and on academy erasure |
| The academy's Buffer API key | `services/platform/settings` `secret_values` (sealed under the academy data key) | **secret** | write-only: never returned, logged or audited; read by this service only, per request |
| Issued clip uploads (provider video id, uploader, issued / used, post) | `clip_uploads` | internal | binds a clip to its uploader and academy, once; unposted uploads deleted at the provider after a day and on erasure |
