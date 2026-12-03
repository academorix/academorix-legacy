# DPIA note: academy community (spec 055, row 15.41)

Status: **draft, needs owner sign-off before the `community` module is turned on for any academy
in production.** The feature is built behind a flag that is off. The owner's rollout (decisions.md,
2026-11-12): the community launches off everywhere and opens for one pilot academy only. Video
(clips, live, replays) is processed by Cloudflare Stream (ADR 0034) and stays off
(`CloudflareStream` = `off`) until the Cloudflare checklist and a real-account smoke test are done.
The owner wants all data kept in the UAE (Encore environments `staging-aws` and `production-aws`, AWS
me-central-1). Stream keeps video on Cloudflare's own global network, not in the UAE, so for an
academy whose data must stay in the UAE video stays off unless Cloudflare confirms in writing that
Stream video can be kept in-region. **Changed by the addition of 3 Dec 2026, signed by the owner
(FIG-88), at the end of this note:** the owner accepts that Cloudflare Stream processes and serves
children's live video and recordings outside the UAE, with that addition's controls as conditions
for switching `community.video.available` on. It changes risks 6 and 11.

## Processing

| Item | Answer |
| --- | --- |
| Purpose | A members-only space for one academy: posts, 24-hour stories, comments, reactions, shares and live match streams |
| Data in | Text, photos and (while `CloudflareStream` is set) video posted by staff, and by guardians / athletes where the academy allows it; comments; reactions; reports; who follows which team; who blocked whom |
| Copied from people | Each athlete's first and last name, date of birth, team / branch node, photo consent and own login (`athlete_facts`), to decide who may be tagged and who sees what. Copied only for an academy with the community switched on; an academy that never had it on holds no copy. **Deleted when it is switched off** for the academy (the operator's `community` override set to off or removed, and the academy's effective answer off): `config.flag-override-changed` → `onFlagOverrideChanged` in `lifecycle.ts`; posts, comments, reports and evidence stay, and a consent withdrawal while off still holds the academy's posts. Copied again by the first request after it is switched back on. A new copy is made only under a per-academy lock with the academy's own answer read afresh, and the switch-off purge takes the same lock (`lockFacts`). People's photo consent and status are re-read every 15 minutes (`reconcileAthleteFacts`), so a lost `people.athlete-updated` can't leave a withdrawn child's posts up |
| Subjects | Athletes (mostly minors), guardians, staff |
| Special risk | Images and video of children; comments from adults on content showing children; live video |
| Recipients | Members of the same academy inside the post's audience (team, branch or academy); the child's guardians; moderators whose grant covers the item; the DSL rota (oversight). The academy's safeguarding records: every child-safety report and escalation opens a safeguarding case, with ids only (CD-26). **Cloudflare, Inc. as processor of video** (Cloudflare Stream, ADR 0034): clips, live streams and replays, all private (signed playback only). **Stream stores and serves video from Cloudflare's own global network, not in the UAE.** Posts, photos, comments and every other community record stay in the Academorix backend, which for `staging-aws` and `production-aws` is AWS me-central-1 (UAE). So for an academy whose data must stay in the UAE, video stays off (`CloudflareStream` = `off`) unless Cloudflare confirms in writing that Stream video can be kept in-region. **Buffer (Buffer Inc.), only for an academy that switches `community.externalPublishing` on and connects its own Buffer account** (CD-22): the text of a post a staff member chooses to send to the academy's own public social channels, and through Buffer the public on those channels; no photo, clip, tag list or name the text doesn't already carry |
| Lawful basis | Photo consent of every linked guardian (adult athlete: their own) for any media showing an athlete, and for video (clips, live, replays) also a `community_video` "yes" in force in the Consent Centre (ACA-3163, CTO ruling 2 Dec, FIG-88: its own consent kind and wording version, naming Cloudflare Stream; the coaching "Video" consent for venue cameras and analysis is not the basis and nothing was carried over from it; families are asked the first time they open community video; a yes to older wording is asked again) — no decision is no (CD-20). **The community video consent text is signed by the owner, 3 Dec 2026 (FIG-88)** (wording version `2026-12-03.1`; the signed words are in section 4 of the addition at the end of this note; a guard test fails if the placeholder marker returns or a copy drifts from the signed words; community video stays off until the owner switches it on); legitimate interest of the academy for text-only posts. Sending a post to the academy's public social channels (CD-22): every tagged athlete's photo consent **and** an explicit Consent Centre Marketing "yes" (no decision is no), plus a `community_video` "yes" in force for a post with a clip |
| Retention | Stories: 24 hours, media deleted within a day. Removed items: media 30 days, text record 7 years with a minor involved, 2 years otherwise. Live replay: 7 days (academy setting, 0–30), deleted earlier when a child of that team or branch loses consent. Media held for withdrawn consent: deleted after 30 days. Items under an open report, a child-safety hold or an escalation keep their media until the review is closed, then 30 days. Edits keep the previous version for as long as the post |

## Risks and controls

- **A child shown without consent.** Publishing media requires tagging the athletes shown or
  confirming none are; each tagged athlete must have photo consent (one guardian refusing wins).
  Withdrawing consent holds every post and story tagging the child within minutes and tells the
  poster. The check runs again on every read.
- **An adult contacting a child privately.** There is no direct message or private reply in the
  community; replies are public to the post's audience, and the child's guardians can always read
  comments on posts featuring their child. Direct contact stays in messaging, where a guardian is
  copied.
- **Harmful content.** Report, block and a published moderation contact on every item; a
  blocked-words filter in English, Arabic and Russian (the Arabic and Russian lists are drafts for
  the owner's native-speaker review, CD-23) plus the academy's own words; a phone number, email
  address, link or @handle holds a comment, and a guardian's or athlete's post, for a moderator
  (CD-25); an automatic hold at the report threshold and at any child-safety report, which also
  reaches the DSL rota and opens a safeguarding case (CD-26); per-member rate limits; rules
  accepted before the first post or comment. The academy commits to act within 24 hours, and the
  same day for a child-safety report (CD-24).
- **Under-18 authors.** Off unless the academy allows athlete posting; then held for a moderator's
  approval by default. Under-18 authors are shown by first name and last initial.
- **Families post to their child's teams only.** A guardian or athlete allowed to post reaches
  their own child's teams, never the whole branch; a child on no team gives no place to post
  (CD-27, confirmed by the owner 2026-11-12).
- **Exposure outside the academy.** No public page, no share link, no cross-academy feed. Photos
  are private objects served only as EXIF-free derived copies through 5-minute signed URLs.
- **Names leaking.** Push previews, analytics and logs carry fixed sentences, enums and ids only.
  Session replay is off on every community route, and the moderation queue is never kept in the
  client cache. Tagged athletes' names are shown to staff and to that child's own guardians only.
- **Oversight.** The DSL rota can read any item in any state; each read, and each playback of a
  stream under review, is written to the audit log (`record.viewed`). The database itself refuses
  a read of a post's earlier versions outside oversight (migration 14).
- **Erasure.** Academy erasure deletes everything. Account erasure removes the member's posts and
  media, anonymises their comments and deletes their reactions, follows and blocks. An item that is
  evidence (under an open report, held or escalated) or a removed item inside its retention is
  kept anonymised and out of sight instead, and so is a post carrying such a comment (CD-19). The member's name also leaves the moderation trail and the live sessions they
  started; the rows stay.

- **Residual risks accepted for now.** "No athletes are shown" on a post and "the camera will not
  show them" on a live session are the poster's declarations: the system records who made them and
  when, and cannot check a picture. A playback link for a clip or stream works for anyone who has
  it until it expires (15 minutes): the video provider cannot bind a link to one viewer. Both are
  covered by report, removal and the safeguarding lead's oversight.
- **Video outside the UAE.** Cloudflare Stream keeps and serves video from its global network.
  For an academy whose data must stay in the UAE, video stays off unless Cloudflare confirms in
  writing that Stream video can be kept in-region (risk 11).
- **Consent withdrawn while a stream is live.** The stream is not cut automatically: the broadcaster
  already confirmed the camera keeps away from athletes without video consent, and the replay is
  deleted when the stream ends (the withdrawal deletes the team's replays). A child-safety report
  pauses it at once (CD-18).
- **Very large academies.** The first-use copy of athlete facts reads up to 5,000 athletes; above
  that, athletes enter as people's update events arrive.

## Owner decisions

Still open: 1 to 6 and 10. Decided by the owner on 2026-11-12: 7, 8, 9 and 11.

1. Cloudflare as processor of children's video: confirm the data-processing addendum covers Stream and add it to the privacy notice — or leave video off. Stream stores and delivers video from Cloudflare's global network, not the UAE: for an academy whose data must stay in the UAE, video stays off unless Cloudflare confirms in writing that Stream video can be kept in-region.
2. Who moderates each academy and the published contact. The response time is decided: within 24 hours, the same day for a child-safety report (CD-24).
3. Whether guardians and athletes may post at launch (default: staff only).
4. The retention numbers above.
5. Sharing to social channels through Buffer (CD-22): stays off until a lawyer has read the marketing consent wording (owner, 2026-11-12). Then confirm Buffer as a recipient the academy chooses (the academy's own account and terms; Academorix holds only its API key, write-only), add it to the privacy notice as "the academy's own social media tools, only if it connects them", and confirm text only in v1.
6. The Arabic and Russian blocked-word lists and the English contact-seeking phrases are drafts: the owner reads them before the community is switched on for an academy writing in that language (CD-23).
7. A safeguarding case for every child-safety report (CD-26): the community opens it as the system and may name no athlete. The case reads "raised by: Academy community". The safeguarding lead rota, and only the rota, sees who reported when it opens the case (never a reader the lead adds, never in a list or a notification); each such read is audited as `record.viewed` with ids only, and an erased account shows no name. Confirmed by the owner, 2026-11-12.
8. A family posts only to their child's teams; a child on no team gives no place to post (CD-27). Confirmed by the owner, 2026-11-12.
9. No per-member cap on what a child-safety report holds or pauses (CD-28). Confirmed by the owner, 2026-11-12.
10. Live playback after a child-safety pause (M3): a token already issued stays valid for up to 15 minutes. Whether to shorten live tokens is decided after the real-account smoke test.
11. The App Review academy (C-12): the owner approved, 2026-11-12, switching `community` on for the review academy on production only, after this DPIA is signed, so App Review can test the community before 1.1.0 goes live. It holds sample content posted by hand by staff and no real child; nothing is seeded. Every other academy stays off until the pilot.

---

## Residual risk: for the signer

*Drafted on 2026-11-11 for spec 055 (PR 874), in the form of section 10 of the Academorix AI DPIA
draft, and refreshed on 2026-11-12. It is a proposal until the sign-off block below carries a
signature. Code read: branch `feat/community` at `b539853d8` (the live-stream review work,
migration `10_live_review.up.sql`, is committed), plus the 13 low-severity fixes on
`feat/community-lows` (`cf04d9353` to `ea1453a82`), which are being cherry-picked onto
`feat/community` and are described here as done. Owner decisions: `decisions.md` CD-18 to CD-28
and the 2026-11-12 list. Nothing was run; this is from reading the code.*

Likelihood and impact are the drafter's first estimate on a low / medium / high scale. The signer
should change them where they disagree.

### Risk by risk

#### 1. User content about children

- **Likelihood:** medium. **Impact:** high.
- **What can happen:** an adult posts or comments something harmful, unkind or sexualised about a
  child; a child posts something they later regret.
- **Mitigation in code:**
  - members of one academy only; every endpoint needs sign-in and refuses while the `community`
    module is off (`services/comms/community/gate.ts`, `gatedCaller`);
  - staff post by default; guardians and athletes only when the academy switches each on
    (`DEFAULT_COMMUNITY_SETTINGS` in `packages/academorix/domain/src/community/rules.ts`), and
    then only to their own child's teams, never the whole branch (`context.ts`; CD-27, confirmed by the owner
    2026-11-12);
  - under-18 posts and comments are held for a moderator by default (`communityPublishState`,
    `communityCommentState` in `rules.ts`); under-18 comments are off by default;
  - the blocked-words filter holds a matching post or comment for a moderator
    (`packages/academorix/domain/src/community/filter.ts`, `screenCommunityText`); a phone
    number, email address, link or @handle holds every comment and a guardian's or athlete's post
    (`communityContactDetails`, called from `api-posts.ts` and `api-social.ts`; CD-25; staff posts
    are exempt);
  - Report on every post, story, comment and live stream (`canReport` in
    `services/comms/community/views.ts` and `api-live.ts`); three open reports hold a post, story
    or comment (academy setting 1 to 20, `communityReportOutcome` in `rules.ts`); any
    child-safety report holds it at once, alerts the safeguarding lead rota and opens a
    safeguarding case (`reportContent` in `api-moderation.ts`; `handOffConcern` in `concerns.ts`;
    CD-26);
  - members accept the community rules before their first post or comment; rate limits per member,
    edits of a post included (30 an hour), and no edit while the academy is read-only
    (`COMMUNITY_RATE_LIMITS` in `rules.ts`; `updatePost` calls `requireReady` in `api-posts.ts`);
  - no private reply or direct message exists in the community.
- **What is left:** the built-in lists cover English, Arabic and Russian (insults, sexual terms,
  and contact-seeking and grooming phrases such as asking a child for a number, a photo, to talk
  privately, to meet alone or to keep a secret); the Arabic and Russian lists and the English
  contact-seeking phrases are a **draft** awaiting a native speaker's review (decisions.md CD-23).
  Other languages rely on the academy's own list. A word list misses new spellings and slang, and
  can hold an innocent post (a moderator then approves it). The filter reads text, never a picture
  or a video. Harmful content is visible to the audience until someone reports it or a moderator
  acts. In the mobile live room a single live comment is reported by a long press; it has no Block
  of its own (Block is on posts, stories and comments elsewhere) (`apps/academorix/mobile/src/app/community/live/[id].tsx`).
- **Condition the signer accepts:** staff-only posting stays the default at launch; an academy that
  opens posting to guardians or athletes does so knowingly; the academy fills its blocked-words list
  in its own languages, and the owner's native-speaker review of the Arabic and Russian draft lists
  is done before the community is switched on for an Arabic- or Russian-speaking academy (CD-23).

#### 2. A child shown without consent

- **Likelihood:** medium. **Impact:** high.
- **What can happen:** a photo or clip shows a child whose guardian refused, or never decided.
- **Mitigation in code:**
  - media can't be published without tagging the athletes shown or confirming that none are
    (`communityCheckTags` in `rules.ts`);
  - **two consent sources, strictest wins:** people's photo consent (every linked guardian said
    yes, so one refusing wins) and the Consent Centre's latest Photo and Video answers; an explicit
    no in either is no (`communityMediaConsent` in `rules.ts`);
  - **video needs an explicit Video "yes"** in the Consent Centre as well as photo consent; no
    decision counts as no (CD-20, same function);
  - consent is checked again on every read (`communityConsentHolds`); a withdrawal in either place
    holds every post and story tagging the child and tells the poster (`onAthleteUpdated`,
    `onConsentChanged` in `lifecycle.ts`); a cron re-reads the Consent Centre every 15 minutes in
    case an event was lost (`community-consent-reconcile`);
  - a post held for withdrawn consent shows no photo or clip to anyone, the author, moderators and
    the safeguarding lead included: its media is never signed while it is held that way
    (`consentHeld` in `views.ts`);
  - a withdrawal deletes the replays of the child's team or branch, except a recording kept as
    evidence under a child-safety review (`lifecycle.ts`, `liveEvidenceHeld`).
- **What is left:** the gate depends on the poster tagging correctly. A child who is in the picture
  but not tagged is not detected (there is no face recognition, by design). A photo link already
  issued keeps working for up to 5 minutes, and a video link for up to 15 minutes, after the item
  is held.
- **Condition the signer accepts:** tagging is the poster's job and staff are told so; video stays
  behind the explicit Video "yes".

#### 3. Live video

- **Likelihood:** medium. **Impact:** high.
- **What can happen:** a live match shows a child without video consent, or something harmful
  happens on camera, and members see it as it happens.
- **Mitigation in code:**
  - only staff with `community.live` on their own audience can go live (`startLiveSession` in
    `api-live.ts`);
  - **camera confirmation:** when athletes taking part have no Video "yes", the starter must confirm
    the camera will not show them, and who, when and how many is recorded (`communityCanGoLive` in
    `rules.ts`; `api-live.ts`);
  - **a child-safety report pauses the stream at once** for every viewer: no new playback link,
    no comments, no reactions; the lead rota is alerted; only a `community.oversee` holder resumes
    it (`reportContent` and `decideModeration` in `api-moderation.ts`; CD-18);
  - **evidence is kept until the lead closes the review:** a stream paused or reported for child
    safety keeps its recording, never becomes a public replay, and no job deletes it until the lead
    closes the review; the 30-day deletion window starts then (`liveEvidenceHeld` in `review.ts`,
    the purges in `lifecycle.ts`, migration `10_live_review.up.sql`);
  - the safeguarding lead's playback of a paused stream, or of a replay under review, is written
    to the audit log (`record.viewed`, ids only, in `liveSession` in `api-live.ts`);
  - consent withdrawn for a child of the audience while a stream runs means no replay: the
    recording is deleted when it ends (`noReplay`, `endLiveSession` in `api-live.ts`);
  - a stream nobody ended is ended after 12 hours; replays last the academy's window (0 to 30 days,
    default 7).
- **What is left:** live video can't be checked before it is seen. Pausing stops our server issuing
  links; it does not cut the broadcaster at Cloudflare (the recording goes on, as evidence), and a
  link already issued keeps working for up to 15 minutes (risk 5). Besides the lead, the academy
  owner may end (never resume) a paused stream (`endLiveSession` in `api-live.ts`), as CD-18 says.
  There is no in-app phone broadcasting: a broadcaster uses a separate streaming app over RTMPS
  (CD-21).
- **Condition the signer accepts:** live video is the highest-risk part of the feature; the academy
  is told that a live match can't be moderated in advance; video stays off until risk 6's and risk
  11's conditions are met.

#### 4. Declarations that can't be checked

- **Likelihood:** medium. **Impact:** high.
- **What can happen:** a poster ticks "no athletes are shown" on a photo that shows athletes, or a
  starter confirms "the camera will not show them" and it does.
- **Mitigation in code:** both are recorded with who and when (`posts.no_athletes_confirmed`;
  the camera confirmation on `live_sessions`); report, removal and the safeguarding lead's
  oversight apply (`community.oversee`, each read audited).
- **What is left:** the system can't check a picture. A false declaration is found only by a report
  or a moderator.
- **Condition the signer accepts:** these two statements are the poster's responsibility; the
  academy treats a false one as a conduct matter.

#### 5. Playback links not bound to a viewer (15-minute tokens)

- **Likelihood:** low. **Impact:** medium to high.
- **What can happen:** a member copies a video link and passes it on; anyone who has it can watch
  until it expires.
- **Mitigation in code:** every clip and live input is created with signed URLs required
  (`services/comms/community/video/cloudflare.ts`); a token is signed by our service only after its
  own audience check (`views.ts`, `api-live.ts`) and lasts 15 minutes (`playbackTokenSeconds: 900`
  in `rules.ts`); photos are EXIF-free copies on 5-minute signed links.
- **Note:** a playback link already issued keeps working for up to 15 minutes after a stream is
  paused. Pausing makes no call to Cloudflare (`reportContent` in `api-moderation.ts`); it only stops
  new links being issued (`liveSession` in `api-live.ts`). The same holds for a clip on a post that
  is held or removed.
- **What is left:** Cloudflare can't bind a link to one viewer. A link can be shared for up to 15
  minutes.
- **Condition the signer accepts:** a 15-minute window is acceptable for now. A shorter live token
  (about a minute) makes the player reload every minute; that trade-off is judged on a real
  Cloudflare account before it is chosen (decisions.md, M3, still open). Disabling the live input
  at Cloudflare on pause is a later change if the signer wants it.

#### 6. Cloudflare as processor of video

Changed by the signed addition of 3 Dec 2026 (end of this note).

- **Likelihood:** low. **Impact:** high.
- **What can happen:** Cloudflare, or someone with access to it, exposes or keeps children's video.
- **Mitigation in code:** Cloudflare receives the video and ids only: the metadata on each upload and
  live input is the academy id and a kind, never a name or a caption (`cloudflare.ts`); all video is
  private (signed URLs); our purges delete clips, replays and live inputs at Cloudflare; a provider
  error never logs the response body; the API token and signing key live in one secret,
  `CloudflareStream`, set by a human; with the secret unset or `off`, video is off.
- **What is left:** Cloudflare's data processing terms have not been read for Stream; where Stream
  stores and delivers video is not confirmed; how long Cloudflare keeps a deleted video is not
  known. Stream keeps and serves video from Cloudflare's global network, not in the UAE (risk 11).
  The public sub-processor list names Cloudflare for website hosting only
  (`apps/academorix/landing/src/constants/marketing/content/docs/legal.constant.ts`), not for video. No call has yet been made to a
  real Cloudflare account from this code (ADR 0034).
- **Condition the signer accepts:** video stays `off` in `staging`, `staging-aws`, `prod` and
  `production-aws` until the owner confirms the Cloudflare terms cover Stream, the privacy notice names
  Cloudflare as processor of video, the real-account smoke test in
  `apps/academorix/docs/src/internal/runbooks/cloudflare-stream-setup.md` has passed, and risk 11's residency condition is met.

#### 7. Moderation response

- **Likelihood:** medium. **Impact:** high.
- **What can happen:** a report sits in the queue and nobody acts.
- **Mitigation in code:** a held item is hidden at once (threshold, filter, under-18 hold,
  child-safety report), so a slow response delays a decision rather than leaving harm on show;
  moderators whose grant covers the item are notified when it is held (`moderation_needed`,
  `moderatorIds` in `notify.ts`); every child-safety report and escalation sends an urgent notice
  to the lead rota (`safety_review`) and opens a safeguarding case (CD-26); the queue shows each
  item with the decisions the caller may make.
- **What is left:** the code sets no response time; it is the academy's commitment. An item
  reported once or twice (under the threshold) stays visible to everyone but the reporter until a
  moderator acts.
- **Condition the signer accepts:** each academy names who reviews the queue before it is switched
  on, and commits to the owner's response time: **within 24 hours for every report, and the same
  day for a child-safety report** (CD-24, decided 2026-11-12).

#### 8. Safeguarding lead rota required

- **Likelihood:** low. **Impact:** high.
- **What can happen:** a child-safety report reaches nobody trained to act on it.
- **Mitigation in code:**
  - **the community can't be switched on for an academy without a moderation contact and at least
    one person on the safeguarding lead rota** (Settings → Safeguarding), and never for every
    academy at once (`communityGate` in `services/platform/config/internal.ts`;
    `readinessForSwitch` in `services/comms/community/readiness.ts`);
  - if either goes later, posting, comments, clips and live turn off (reading, reacting, reporting
    and moderation go on) (`requireReady` in `api-posts.ts`, called from `createPost`, `addComment`,
    `requestClipUpload` and `startLiveSession`); a notice goes out once a day per academy;
  - **fallback:** with nobody on the rota, or a rota lookup that fails twice, child-safety notices go
    to the academy's moderators and the gap is logged as an error (`safetyRecipients` in
    `notify.ts`).
- **What is left:** the rota count is cached for up to 60 seconds. In the fallback, moderators are
  told but can't clear a child-safety hold (only the lead can), so the item stays hidden until a
  lead is named: safe, but slow. The daily notice goes to every `community.moderate` holder
  (owners, admins and anyone else the academy gave it; `readiness.ts`); decisions.md CD-9 still
  says "owners and admins".
- **Condition the signer accepts:** each academy keeps at least one trained person on the rota;
  operations treat the "no safeguarding lead" error log as urgent.

#### 9. The athlete-facts copy

- **Likelihood:** low. **Impact:** medium.
- **What can happen:** the community service holds a second copy of children's names, dates of
  birth, teams and consent answers.
- **Mitigation in code:** the copy is made **only for an academy that has switched the community
  on**; an academy that never had it on holds none (`onAthleteUpdated`, `onEnrollmentChanged`,
  `onConsentChanged` in `lifecycle.ts`, gated by `communityOnForAcademy` and `known_tenants`); names
  are shown only to staff tagging and to the child's own family; RLS ENABLE + FORCE; academy erasure
  deletes it (`erasure.ts`); **switching the community off for the academy deletes it**
  (`onFlagOverrideChanged` in `lifecycle.ts`, on `config.flag-override-changed`: the tenant
  override set to off or removed, checked against the academy's effective answer read afresh; a
  failed read deletes nothing and is retried), and the first request after it is back on copies it
  again (`known_tenants.facts_synced_at = NULL`; the copy is made only while the academy's own
  answer, read afresh, is on, so a member's 30-second cached "on" can't bring it back). A new
  facts row is made only under a per-academy lock with the academy's answer read afresh, and the
  switch-off purge takes the same lock (`lockFacts` in `context.ts`), so a cached "on" on another
  instance can't put a child's name back after the purge. Facts events for an academy that never
  had the community on cost one local read and no flag lookup. While it is off, a consent
  withdrawal (people's photo consent, or a Consent Centre Photo or Video "no") still holds the
  academy's posts and marks posts shared to social channels for taking down, without copying any
  facts; a post that fails the consent check when it is back on is held at read time. A lost
  `people.athlete-updated` is caught by the 15-minute re-read of people's photo consent and status
  (`reconcileAthleteFacts`, inside `reconcileConsents`).
- **What is left:** while the community is on, the copy is held for as long as the academy uses
  it. Switching off at the global layer (every academy at once) does not purge; only the academy's
  own switch does. Config announces the switch after it is saved and only logs a failed announce
  (`announce` in `services/platform/config/internal.ts`), so a switch-off whose event was never
  published leaves the copy until the academy is switched off again or erased.
- **Condition the signer accepts:** the copy is needed for the consent gate and is kept while the
  community is on for the academy.

#### 10. Sharing a post to the academy's public social channels (CD-22)

- **Likelihood:** low. **Impact:** high (a child's details on a public channel can't be recalled).
- **What can happen:** a post about a child leaves the academy for a public channel without a
  guardian's agreement, or stays there after consent is withdrawn; the academy's Buffer key leaks.
- **Mitigation in code:** off by default (`community.externalPublishing`); only owners and admins
  (`community.publish_external`, restricted: never through `*`, an API key or support access), one
  post at a time, never automatic; never a story, a share, a held or removed post, anything under
  review, a family member's post or an under-18's post (`communityExternalRefusals`). Every tagged
  athlete needs photo consent and an explicit Marketing "yes"; media with nobody tagged needs the
  "no athletes shown" confirmation. **Only the text is sent**: Buffer needs a public, unsigned,
  long-lived link to fetch a photo, which the community never makes. Each send is recorded
  (`external_publications`, RLS ENABLE + FORCE, ids and channel names only); a Photo, Marketing or
  (for a clip) Video "no" marks the record "consent withdrawn" and tells owners and admins to take
  the post down there. The Buffer key is a write-only settings secret sealed under the academy
  data key, read per request by the community service only, never returned, logged or audited;
  Buffer's own error text is never shown or logged (it can echo the post). Tests use a fake.
  After the independent review (2026-11-12): the text is screened against the academy's athletes'
  full names and a named athlete must be tagged (so consent is checked), and the sender confirms
  for every send that it names nobody else; the record is kept after the post is deleted (author
  erased, retention) until the academy is erased; a send Buffer never answered is kept as
  "unconfirmed" and a withdrawal reaches it; an archived athlete, and a post removed or put under
  child-safety review inside the academy, mark the record for taking down too; the notice to
  owners and admins is sent again until notifications took it; the key is opened only after the
  caller's permission and every rule have passed.
- **What is left:** the text may still name a child by first name or nickname only, which the
  screen does not match: that rests on the sender's recorded confirmation. A post that already went
  out can only be taken down by a person on the channel; the record and the notice make sure they
  are asked. The record (ids, channel name, sender) outlives the post it names. Buffer's terms are
  the academy's own.
- **Condition the signer accepts:** sharing stays off until a lawyer has read the marketing
  consent wording (owner, 2026-11-12); academies are told, when they switch it on, to tag every
  child a post names; the privacy notice names the academy's own social media tools as a recipient.

#### 11. Data residency: video outside the UAE

Changed by the signed addition of 3 Dec 2026 (end of this note): the owner accepts video outside the
UAE on Cloudflare Stream.

Interim EU hosting (3 Dec 2026, ACA-3137; the owner-signed interim EU hosting package, part 4 row 10,
asks for this same change here): the Academorix backend that holds the community's posts, photos,
comments, reports, the moderation trail and the athlete facts copy is hosted on AWS in Milan, Italy
(eu-south-1), for now, while the Gulf locations (the UAE, Bahrain and Saudi Arabia) are paused due to
current circumstances; it returns to the Gulf when service there resumes. Where this risk says the
backend is in me-central-1, read: in the active location (Milan, Italy, for now). This risk is not
signed (sign-off below, blank).

- **Likelihood:** high, if video is switched on. **Impact:** medium to high (children's video held
  outside the region the academy was promised).
- **What can happen:** the owner wants all data kept in the UAE: the Encore environments
  `staging-aws` and `production-aws` run in AWS me-central-1. Cloudflare Stream stores and serves video
  from Cloudflare's own global network, not in the UAE. A clip, a live stream or a replay would
  leave the UAE.
- **Mitigation in code:** posts, photos, comments, reports, the moderation trail and the athlete
  facts copy stay in the Academorix backend (`services/comms/community` and
  `services/platform/files`), which for `staging-aws` and `production-aws` is in me-central-1. Video is
  off whenever the `CloudflareStream` secret is `off` (`services/comms/community/video/registry.ts`),
  and the clients then hide clip upload and Go live. Only video and ids reach Cloudflare (risk 6).
- **What is left:** Cloudflare has not confirmed that Stream video can be kept in the UAE. No other
  video provider is built.
- **Condition the signer accepts:** for every academy whose data must stay in the UAE, video stays
  off (`CloudflareStream` = `off` in `staging-aws` and `production-aws`) unless Cloudflare confirms in
  writing that Stream video can be stored and served in-region. The feed, stories with photos,
  comments and reactions work without video.

### Overall

With the conditions below met, the residual risk of running the academy community for a pilot
academy is assessed as:

- [ ] Low  [x] Medium  [ ] High

Reasons:

- Members post about children, and some of it shows children. The consent gate, holds, reports,
  blocks and the lead rota limit this, but the gate depends on correct tagging and two declarations
  the system can't check.
- Live video can't be checked before it is seen. A child-safety report pauses it at once, and the
  recording is kept for the lead.
- A video link can be passed on for up to 15 minutes, including after a stream is paused.
- Cloudflare's terms for Stream have not been read and the privacy notice does not yet name it for
  video.
- Stream keeps video outside the UAE, so video stays off for an academy whose data must stay
  there (risk 11).
- The Arabic and Russian word lists are drafts not yet read by a native speaker.
- No data protection lawyer has reviewed this assessment.

Conditions attached to going live:

1. The `community` module stays off in production and staging (`staging`, `staging-aws`, `prod`
   and `production-aws`); a Platform Operator switches it on for one pilot academy only (owner,
   2026-11-12), and only after that academy has a moderation contact and at least one person on
   the safeguarding lead rota (enforced in code). The default is off in all four: `staging-aws`
   reads as staging and `production-aws` as production (`selectEnvName` in `services/lib/env-config.ts`,
   `flagEnv` in `services/platform/config/store.ts`).
2. Staff-only posting and the under-18 hold stay the defaults.
3. Each academy names who reviews the queue before it is switched on and commits to act within 24
   hours, the same day for a child-safety report (risk 7, CD-24).
4. Video (clips, live, replays) stays `off` until risk 6's condition is met, and for an academy
   whose data must stay in the UAE until Cloudflare confirms in writing that Stream video can be
   kept in-region (risk 11).
5. Sharing to social channels (`community.externalPublishing`) stays off until a lawyer has read
   the marketing consent wording (CD-22).
6. The owner has read the Arabic and Russian draft word lists before the community is switched on
   for an academy writing in that language (CD-23).
7. The store answers in `apps/academorix/docs/src/internal/runbooks/store-ugc-answers.md` are submitted, and the 1.1.0 build is
   live in both stores, before the community is switched on (owner, 2026-11-12).
8. The role walkthrough has no open launch-relevant defect
   (`cbc6fc6270:docs/history/reviews/community-2026-11-11/README.md`).
9. This assessment is reviewed by a data protection lawyer within 60 days of launch, with the AI
   assessment.
10. Review after the first 30 days of real use: reports, holds, child-safety reports, pauses and any
    complaint.

Is consultation with a regulator, or further advice from counsel, needed before going live?

- [ ] No  [x] Yes, with: a data protection lawyer (not yet engaged; condition 9). No regulator
  consultation is planned.

Review date for this assessment: 30 days after the community is first switched on for a pilot
academy, and on any change of video provider, of where video is kept, of who may post, of the data
copied, or of what may be sent to social channels (CD-22: media would need a new assessment).

---

## Sign-off

By signing, the signatories confirm they have read this assessment, accepted the residual risks
and conditions above, and decided or accepted in writing each owner decision still open.

| Role | Name | Signature | Date |
| --- | --- | --- | --- |
| Manager of record, Figentra Technologies FZ-LLC | Qossai A A Alqawasmi | | |
| Product owner, who read this assessment and instructed its completion | Abdelrhman Kouta | | |
| Privacy contact | none engaged yet (see condition 9) | n/a | n/a |

Names and company details are copied from the sign-off block of the Academorix AI DPIA draft of
2026-11-11. The signature and date cells are left for each person to complete themselves.

---

## Addition, 3 Dec 2026: live video of children on Cloudflare Stream (signed)

Status: **Signed by the owner, 3 Dec 2026 (FIG-88).** Given directly in the 2c session: "I sign the
community_video consent text and the Cloudflare Stream addition, 3 Dec 2026." Counsel reviews after
launch (phase 2). Drafted 2 Dec 2026 by Layla (Privacy, an AI role of the Figentra team); not legal
advice. The signed text follows as signed; only its heading levels are moved down to sit inside
this note, and the engineering record at its end was added after the signature.

This adds to `apps/academorix/docs/src/internal/policies/dpia-academy-community.md` (the community
DPIA). It changes risk 6 (Cloudflare as processor of video) and risk 11 (video outside the UAE). It
does not replace the rest of that assessment.

**Code read:** `hub/development` at `f06503d572` (2 Dec 2026, 22:54 +0200), the newest ref in the
local repo. The build boxes may be newer. No commit naming ACA-3150 or ACA-3154 is in any local ref,
so the controls tied to them are marked "to confirm" below.

### 1. What changes

- **Before:** video stayed off for every UAE academy until Cloudflare confirmed in writing that
  Stream video could stay in the UAE (owner, 12 Nov 2026). The community DPIA, risk 11, and the
  code say so:
  - `packages/academorix/domain/src/core/platform/processors.ts:548-563` (Stream row: "off for UAE
    until Cloudflare confirms in-region processing");
  - `packages/academorix/domain/src/core/platform/data-regions.ts:252` (UAE region policy:
    `cloudflareStream` off).
- **Now:** the owner accepts (2 Dec 2026, as passed to me; the FIG-88 entry is to confirm) that
  Cloudflare Stream may store, process and serve children's live video and recordings from
  Cloudflare's global network, outside the UAE.
- Everything else in the community stays in the Academorix backend, which is hosted on AWS in
  Milan, Italy, for now: posts, photos, comments, reports, the moderation trail and the athlete
  facts copy (community DPIA, risk 11). (Location words from the owner-signed interim EU hosting
  package of 3 Dec 2026, part 4 row 10, FIG-88, ACA-3137.)

### 2. The processing

| Item | Entry |
| --- | --- |
| Purpose | Live streams of training and matches inside one academy's members-only community, and their recordings (replays and safeguarding evidence). |
| Data | Video and audio of children and adults on camera. Stream and recording ids. The academy id and a kind word as metadata, never a name or caption (community DPIA, risk 6). |
| Subjects | Athletes (mostly minors), staff, and anyone else in view. |
| Processor | Cloudflare (Cloudflare Stream). **To confirm:** the contracting entity (likely Cloudflare, Inc.) and that its data processing addendum covers Stream. |
| Where | **Global.** Cloudflare's network, not the UAE. Cloudflare has not confirmed a UAE-only option for Stream. |
| Transfer basis | **For counsel to confirm.** Inputs: Cloudflare's data processing addendum and its transfer clauses; the guardian's `community_video` consent that names Cloudflare (section 4); the owner's acceptance (section 1). |
| Lawful basis | Photo consent of every linked guardian **and** an explicit `community_video` "yes" in the Consent Centre (section 4); no answer is no (community DPIA, CD-20). Today the code reads the coaching Video answer instead (section 4, engineering note). **Counsel to confirm.** |
| Retention | Replays: the academy's window, 0 to 30 days, default 7. A stream ever paused or reported for child safety: kept as evidence until the DSL closes the review, then 30 days. Consent withdrawn for a child of the audience: no replay. (Community DPIA, lines 24 and 196-205.) Cloudflare's own retention after we delete: **to confirm**. |

### 3. Controls

Each control is listed with its status at `f06503d572`.

| # | Control | Status and evidence |
| --- | --- | --- |
| C1 | **The child-safety pause disables the live input at Cloudflare (ACA-3150).** A report stops the broadcast at the source, not just our playback links. | **To confirm.** At `f06503d572` a report sets `paused_at` and stops new playback links (`services/community/community/src/modules/moderation/actions/api-moderation.action.ts:228-229`; `services/community/community/src/database/migrations/7_live_pause.up.sql`). It makes **no** call to Cloudflare. The community DPIA says the same (risk 3 and risk 5). The Cloudflare provider has no disable call (`services/community/community/src/modules/live/functions/cloudflare.function.ts`). Check the build box for ACA-3150. |
| C2 | **Playback tokens last 2 minutes at most.** | **To confirm.** At `f06503d572` a token lasts 15 minutes: `playbackTokenSeconds: 900` (`packages/academorix/domain/src/core/community/rules.ts:77`), used at `services/community/community/src/modules/live/actions/api-live.action.ts:205`. The provider clamps any token to between 60 and 3,600 seconds (`cloudflare.function.ts:111-112`). Every video and live input requires signed URLs (`cloudflare.function.ts:130`, `:182`). Check the build box for the 120-second value. |
| C3 | **The DSL reviews recordings through a logged, DSL-only signed URL.** | **Built, with one point to confirm.** While a stream is under review, only a `community.oversee` holder gets a playback token, live or replay (`api-live.action.ts:183-197`). Each such playback is audited as `record.viewed`, ids only, reason "Safeguarding oversight" (`api-live.action.ts:209-216`). The token is the same Cloudflare signed token as other playback (C2 sets its life). **To confirm:** that `community.oversee` is held by the DSL rota only and not implied by owner or admin. |
| C4 | **The guardian's consent names Cloudflare.** A new `community_video` consent kind, separate from coaching `video`. | **Not built.** No consent text in the code names Cloudflare for video, and no `community_video` kind exists. The public sub-processor list names Cloudflare for website hosting only (community DPIA, risk 6). The text is in section 4. |
| C5 | **The community live flag stays off until the paused-stream proof passes (ACA-3154).** | **Built (off); the proof is to confirm.** `community.video.available` is off in development, staging and production and cannot be set per academy (`packages/academorix/api/src/core/flags.ts:2639-2646`). Video needs both this flag and the `CloudflareStream` secret (`services/community/community/src/modules/live/services/registry.service.ts:40-48`, `:80-84`). Cleanup (deleting recordings) works on the secret alone, so video already stored can always be removed (`registry.service.ts:71-78`). The ACA-3154 proof: no local commit. |
| C6 | Existing controls kept: members of one academy only; only staff with `community.live` go live; the starter confirms the camera keeps away from athletes without a video "yes"; a stream nobody ended stops after 12 hours; RTMPS ingest only, never WHIP. | Community DPIA, risk 3; `services/community/community/AGENTS.md:37-48`. |

**Register and region policy must change too.** When the owner signs, engineering updates:

- the Stream row note in `processors.ts:559`;
- the UAE policy line in `data-regions.ts:252`;
- the public sub-processor list, so Cloudflare is named for video.

Until then the code and the public pages still say "off for UAE".

### 4. New consent kind: `community_video`

A new, separate consent kind for the Consent Centre. It covers the child appearing in community live
streams, clips and replays, shown to members of the same academy, delivered through Cloudflare
Stream. It is separate from the existing coaching `video` consent. The text goes through the legal
agent's draft and the owner's sign-off; counsel reviews after launch (2 Dec rule).

**English (126 words, title included)**

> **Community video**
>
> I agree that my child may appear in live streams, clips and replays in the academy's community.
> Only signed-in members of this academy can watch. Cloudflare, our video provider, handles the
> video and may process and serve it outside the UAE. Replays are kept for the academy's replay
> period, 30 days at most. If I say no, staff must keep my child out of the camera's view. I can
> withdraw at any time in the Consent Centre. Clips tagged with my child are hidden within
> minutes and deleted within 30 days, except items kept as evidence for an open safety review,
> which are deleted 30 days after the review closes. Replays that may show my child are deleted.
> This is separate from coaching video.

**العربية**

> **الفيديو في مجتمع الأكاديمية**
>
> أوافق على ظهور طفلي في البث المباشر والمقاطع والإعادات داخل مجتمع الأكاديمية. ولا يشاهدها إلا
> أعضاء هذه الأكاديمية بعد تسجيل دخولهم. تتولى شركة Cloudflare، مزوّد الفيديو لدينا، التعامل مع
> الفيديو، وقد تعالجه وتعرضه خارج دولة الإمارات العربية المتحدة. تُحفظ الإعادات طوال مدة الإعادة
> التي تحددها الأكاديمية، وأقصاها 30 يومًا. إذا لم أوافق، يلتزم طاقم الأكاديمية بإبقاء طفلي خارج
> مجال الكاميرا. يمكنني سحب موافقتي في أي وقت من مركز الموافقات، وعندها تُخفى المقاطع التي أُشير
> فيها إلى طفلي خلال دقائق وتُحذف خلال 30 يومًا، باستثناء ما يُحتفظ به دليلًا في مراجعة مفتوحة
> تتعلق بالسلامة، إذ يُحذف بعد 30 يومًا من إغلاق تلك المراجعة. وتُحذف الإعادات التي قد يظهر فيها
> طفلي. هذه الموافقة منفصلة عن موافقة فيديو التدريب.

**Where each sentence comes from**

| Sentence | Source |
| --- | --- |
| Members of this academy only | Community DPIA, "Recipients" and risk 1 (members of one academy, inside the post's audience). |
| Cloudflare, outside the UAE | Section 1 of this addition; owner acceptance, 2 Dec. |
| Replays 30 days at most | Community DPIA, "Retention" (academy setting 0 to 30, default 7). |
| Camera kept away on a "no" | Community DPIA, risk 3 (starter's camera confirmation). The system can't check a picture (risk 4). |
| Clips hidden within minutes, deleted within 30 days | Community DPIA, risk 2 and "Retention" (media held for withdrawn consent: 30 days). |
| Replays deleted on withdrawal | Community DPIA, "Retention" (replay deleted earlier when a child of that team or branch loses consent). |
| Evidence for an open safety review: deleted 30 days after the review closes | Community DPIA, risk 3 and "Retention" (a stream paused or reported for child safety is kept as evidence until the DSL closes the review, then 30 days). Wording set by the CTO on 3 Dec 2026 (FIG-88) to match the code (ACA-3163 retention check). |

**Engineering note.** At `f06503d572` the community reads the Consent Centre's existing Video answer
(`ccVideo` in `communityMediaConsent`, `packages/academorix/domain/src/core/community/rules.ts:396-416`).
No `community_video` kind exists in the code. Engineering adds the kind and switches the community
rule to it. Because no answer counts as no, every guardian is asked afresh: an existing coaching
Video "yes" does not carry over. Photo consent is still needed as well.

**Consent text sign-off**

| Item | Entry |
| --- | --- |
| Consent kind and version | `community_video`, version 1.0 (draft) |
| Approved by the owner, for Figentra Technologies FZ-LLC | Signed by the owner, 3 Dec 2026 (FIG-88). Given directly in the 2c session: "I sign the community_video consent text and the Cloudflare Stream addition, 3 Dec 2026." |

### 5. Residual risk for the signer

- Children's video leaves the UAE and sits on a global network. Likelihood high once on. Impact
  medium to high.
- Until C1 is in, a paused stream keeps reaching Cloudflare and keeps recording (this is also the
  evidence).
- Until C2 is in, a link already issued works for up to 15 minutes after a pause.
- Cloudflare can't bind a link to one viewer. A copied link works until it expires.
- How long Cloudflare keeps a video after we delete it is unknown.

### 6. To confirm

1. ACA-3150 (disable live input on pause) and the 2-minute token: neither is in `f06503d572`.
2. ACA-3154 proof: no local commit.
3. Cloudflare's contracting entity, its DPA covering Stream, and its retention after delete.
4. That `community.oversee` is DSL-only.
5. The FIG-88 entry for the 2 Dec acceptance.

### 7. Owner decisions needed

1. Settled by the new kind: `community_video` starts with no answer, so every guardian is asked before
   their child can appear (section 4). The owner signs the consent text in section 4.
2. Whether video stays off until C1 and C2 are proven on the build box (recommended), or goes on
   with the 15-minute token and no Cloudflare-side pause.

### Sign-off

By signing, the owner accepts that Cloudflare Stream processes and serves children's live video and
recordings outside the UAE, accepts the residual risks in section 5, and confirms the controls in
section 3 (including the `community_video` consent of section 4) are conditions for switching
`community.video.available` on.

| Role | Name | Signature | Date |
| --- | --- | --- | --- |
| Owner, for Figentra Technologies FZ-LLC | | Signed by the owner (FIG-88) | 3 Dec 2026 |

Counsel review: after launch (phase 2). DPO row: added once the DPO is named (FIG-84).

### Engineering record (ACA-3163, after the signature)

- The `community_video` consent kind is built (control C4). The signed words of section 4 are in
  the code word for word, as wording version `2026-12-03.1`
  (`COMMUNITY_VIDEO_CONSENT_TEXT_VERSION`, `packages/academorix/domain/src/core/safety/consent.ts`):
  English in `COMMUNITY_VIDEO_CONSENT_SIGNED_TEXT_EN` and the `en` locale namespaces, Arabic in the
  `ar` locale namespaces (console `community`, phone `community.phone`). Every other language shows
  the signed English with the "translation pending review" line. A yes given to the placeholder
  wording (`2026-12-02.1`) is asked again.
- The guard test `packages/academorix/api/src/core/__tests__/community-video-placeholder.test.ts`
  fails if the placeholder marker returns, the version falls back, or an English copy drifts from
  the signed words.
- `community.video.available` stays off in development, staging and production and can't be set per
  academy. The owner switches it on, with the controls of section 3 as conditions.
- Not changed yet (section 3, "Register and region policy"): the Stream row note in
  `processors.ts`, the UAE line in `data-regions.ts` and the public sub-processor list. They follow
  in their own change.
