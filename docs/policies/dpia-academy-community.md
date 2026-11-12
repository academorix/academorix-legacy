# DPIA note: academy community (spec 055, row 15.41)

Status: **draft, needs owner sign-off before the `community` module is turned on for any academy
in production.** The feature is built behind a flag that is off. Video (clips, live, replays) is
processed by Cloudflare Stream (ADR 0034) and stays off until the `CloudflareStream` secret is set.

## Processing

| Item | Answer |
| --- | --- |
| Purpose | A members-only space for one academy: posts, 24-hour stories, comments, reactions, shares and live match streams |
| Data in | Text, photos and (once a provider is chosen) video posted by staff, and by guardians / athletes where the academy allows it; comments; reactions; reports; who follows which team; who blocked whom |
| Copied from people | Each athlete's first and last name, date of birth, team / branch node, photo consent and own login (`athlete_facts`), to decide who may be tagged and who sees what. Copied only for an academy with the community switched on; an academy that never had it on holds no copy. **Deleted when it is switched off** for the academy (the operator's `community` override set to off or removed, and the academy's effective answer off): `config.flag-override-changed` → `onFlagOverrideChanged` in `lifecycle.ts`; posts, comments, reports and evidence stay, and a consent withdrawal while off still holds the academy's posts. Copied again by the first request after it is switched back on. People's photo consent and status are re-read every 15 minutes (`reconcileAthleteFacts`), so a lost `people.athlete-updated` can't leave a withdrawn child's posts up |
| Subjects | Athletes (mostly minors), guardians, staff |
| Special risk | Images and video of children; comments from adults on content showing children; live video |
| Recipients | Members of the same academy inside the post's audience (team, branch or academy); the child's guardians; moderators; the DSL rota (oversight). **Cloudflare, Inc. as processor of video** (Cloudflare Stream, ADR 0034): clips, live streams and replays, all private (signed playback only). **Buffer (Buffer Inc.), only for an academy that switches `community.externalPublishing` on and connects its own Buffer account** (CD-22): the text of a post a staff member chooses to send to the academy's own public social channels, and through Buffer the public on those channels; no photo, clip, tag list or name the text doesn't already carry |
| Lawful basis | Photo consent of every linked guardian (adult athlete: their own) for any media showing an athlete, and for video (clips, live, replays) also an explicit Video "yes" in the Consent Centre — no decision is no (CD-20); legitimate interest of the academy for text-only posts. Sending a post to the academy's public social channels (CD-22): every tagged athlete's photo consent **and** an explicit Consent Centre Marketing "yes" (no decision is no), plus Video "yes" for a post with a clip |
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
  blocked-words filter; an automatic hold at the report threshold and at any child-safety report,
  which also reaches the DSL rota through the safeguarding service; per-member rate limits; rules
  accepted before the first post or comment.
- **Under-18 authors.** Off unless the academy allows athlete posting; then held for a moderator's
  approval by default. Under-18 authors are shown by first name and last initial.
- **Exposure outside the academy.** No public page, no share link, no cross-academy feed. Photos
  are private objects served only as EXIF-free derived copies through 5-minute signed URLs.
- **Names leaking.** Push previews, analytics and logs carry fixed sentences, enums and ids only.
  Tagged athletes' names are shown to staff and to that child's own guardians only.
- **Oversight.** The DSL rota can read any item in any state; each read is written to the audit log.
- **Erasure.** Academy erasure deletes everything. Account erasure removes the member's posts and
  media, anonymises their comments and deletes their reactions, follows and blocks.

- **Residual risks accepted for now.** "No athletes are shown" on a post and "the camera will not
  show them" on a live session are the poster's declarations: the system records who made them and
  when, and cannot check a picture. A playback link for a clip or stream works for anyone who has
  it until it expires (15 minutes): the video provider cannot bind a link to one viewer. Both are
  covered by report, removal and the safeguarding lead's oversight.
- **Consent withdrawn while a stream is live.** The stream is not cut automatically: the broadcaster
  already confirmed the camera keeps away from athletes without video consent, and the replay is
  deleted when the stream ends (the withdrawal deletes the team's replays). A child-safety report
  pauses it at once (CD-18).
- **Very large academies.** The first-use copy of athlete facts reads up to 5,000 athletes; above
  that, athletes enter as people's update events arrive.

## Owner decisions still open

1. Cloudflare as processor of children's video: confirm the data-processing addendum covers Stream, where Stream stores and delivers video, and add it to the privacy notice — or leave video off.
2. Who moderates, in what time, and the published contact.
3. Whether guardians and athletes may post at launch (default: staff only).
4. The retention numbers above.
5. Sharing to social channels through Buffer (CD-22): confirm Buffer as a recipient the academy chooses (the academy's own account and terms; Academorix holds only its API key, write-only), add it to the privacy notice as "the academy's own social media tools, only if it connects them", and confirm text only in v1.

---

## Residual risk: for the signer

*Drafted on 2026-11-11 for spec 055 (PR 874), in the form of section 10 of the Academorix AI DPIA
draft. It is a proposal until the sign-off block below carries a signature. Code read: branch
`feat/community` at `c6f7ab156`, plus uncommitted work in the same worktree on the live-stream
review (migration `10_live_review.up.sql`, `review.ts`, `api-live.ts`, `api-moderation.ts`,
`lifecycle.ts`). Where a row depends on that uncommitted work it says so. Nothing was run; this is
from reading the code.*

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
    (`DEFAULT_COMMUNITY_SETTINGS` in `packages/academorix/domain/src/community/rules.ts`);
  - under-18 posts and comments are held for a moderator by default (`communityPublishState`,
    `communityCommentState` in `rules.ts`); under-18 comments are off by default;
  - the blocked-words filter holds a matching post or comment for a moderator
    (`packages/academorix/domain/src/community/filter.ts`, `screenCommunityText`);
  - Report on every post, story, comment and live stream (`canReport` in
    `services/comms/community/views.ts` and `api-live.ts`); three open reports hold a post, story
    or comment (academy setting 1 to 20, `communityReportOutcome` in `rules.ts`); any
    child-safety report holds it at once and alerts the safeguarding lead rota
    (`reportContent` in `api-moderation.ts`);
  - members accept the community rules before their first post or comment; rate limits per member
    (`COMMUNITY_RATE_LIMITS` in `rules.ts`);
  - no private reply or direct message exists in the community.
- **What is left:** the built-in lists cover English, Arabic and Russian (insults, sexual terms,
  and contact-seeking and grooming phrases such as asking a child for a number, a photo, to talk
  privately, to meet alone or to keep a secret); the Arabic and Russian lists and the English
  contact-seeking phrases are a **draft** awaiting a native speaker's review (decisions.md CD-23).
  Other languages rely on the academy's own list. A word list misses new spellings and slang, and
  can hold an innocent post (a moderator then approves it). The filter reads text, never a picture or a video. Harmful content is
  visible to the audience until someone reports it or a moderator acts. In the mobile live room,
  single live comments have no Report or Block of their own (the stream has Report; the console
  has Report per comment) (`apps/mobile/app/community/live/[id].tsx`).
- **Condition the signer accepts:** staff-only posting stays the default at launch; an academy that
  opens posting to guardians or athletes does so knowingly; the academy fills its blocked-words list
  in its own languages, and the native-speaker review of the Arabic and Russian lists is done
  before the community is switched on for an Arabic- or Russian-speaking academy.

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
    the purges in `lifecycle.ts`, migration `10_live_review.up.sql` — **uncommitted at the time of
    drafting**);
  - a stream nobody ended is ended after 12 hours; replays last the academy's window (0 to 30 days,
    default 7).
- **What is left:** live video can't be checked before it is seen. Pausing stops our server issuing
  links; it does not cut the broadcaster at Cloudflare (the recording goes on, as evidence), and a
  link already issued keeps working for up to 15 minutes (risk 5). In the uncommitted work the
  academy owner may also end (never resume) a paused stream (`endLiveSession` in `api-live.ts`);
  CD-18 says only the lead does.
- **Condition the signer accepts:** live video is the highest-risk part of the feature; the academy
  is told that a live match can't be moderated in advance; the uncommitted evidence work is merged
  before video is switched on; the owner decides whether the academy owner may end a paused stream.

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
- **Condition the signer accepts:** a 15-minute window is acceptable; a shorter token, or disabling
  the live input at Cloudflare on pause, is a later change if the signer wants it.

#### 6. Cloudflare as processor of video

- **Likelihood:** low. **Impact:** high.
- **What can happen:** Cloudflare, or someone with access to it, exposes or keeps children's video.
- **Mitigation in code:** Cloudflare receives the video and ids only: the metadata on each upload and
  live input is the academy id and a kind, never a name or a caption (`cloudflare.ts`); all video is
  private (signed URLs); our purges delete clips, replays and live inputs at Cloudflare; a provider
  error never logs the response body; the API token and signing key live in one secret,
  `CloudflareStream`, set by a human; with the secret unset or `off`, video is off.
- **What is left:** Cloudflare's data processing terms have not been read for Stream; where Stream
  stores and delivers video is not confirmed; how long Cloudflare keeps a deleted video is not
  known. The public sub-processor list names Cloudflare for website hosting only
  (`apps/web/lib/marketing/content/docs/legal.ts`), not for video. No call has yet been made to a
  real Cloudflare account from this code (ADR 0034).
- **Condition the signer accepts:** video stays `off` in production until the owner confirms the
  Cloudflare terms cover Stream, the privacy notice names Cloudflare as processor of video, and the
  real-account smoke test in `docs/runbooks/cloudflare-stream-setup.md` has passed.

#### 7. Moderation response

- **Likelihood:** medium. **Impact:** high.
- **What can happen:** a report sits in the queue and nobody acts.
- **Mitigation in code:** a held item is hidden at once (threshold, filter, under-18 hold,
  child-safety report), so a slow response delays a decision rather than leaving harm on show;
  moderators are notified when an item is held (`moderation_needed`); every child-safety report and
  escalation sends an urgent notice to the lead rota (`safety_review`); the queue shows each item
  with the decisions the caller may make.
- **What is left:** the code sets no response time. An item reported once or twice (under the
  threshold) stays visible to everyone but the reporter until a moderator acts.
- **Condition the signer accepts:** each academy names who reviews the queue and in what time
  before it is switched on. **Owner decision to fill: response time ______. Recommended: within 24
  hours, and a child-safety alert the same day.**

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
  lead is named: safe, but slow. The daily notice goes to `community.moderate` holders; the code
  comment and CD-9 say owners and admins.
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
  answer, read afresh, is on, so a member's 30-second cached "on" can't bring it back). While it is off, a consent withdrawal still holds
  the academy's posts and marks posts shared to social channels for taking down, without copying
  any facts; a post that fails the consent check when it is back on is held at read time. A lost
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
- **Condition the signer accepts:** academies are told, when they switch it on, to tag every child
  a post names; the privacy notice names the academy's own social media tools as a recipient.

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
- No data protection lawyer has reviewed this assessment.

Conditions attached to going live:

1. The `community` module stays off in production and staging; a Platform Operator switches it on
   one academy at a time, and only after that academy has a moderation contact and at least one
   person on the safeguarding lead rota (enforced in code).
2. Staff-only posting and the under-18 hold stay the defaults.
3. Each academy names who reviews the queue and the response time (risk 7) before it is switched on.
4. Video (clips, live, replays) stays `off` until risk 6's condition is met and the uncommitted
   live-review work (risk 3) is merged.
5. The store answers in `docs/runbooks/store-ugc-answers.md` are submitted before the first release
   with the community on.
6. This assessment is reviewed by a data protection lawyer within 60 days of launch, with the AI
   assessment.
7. Review after the first 30 days of real use: reports, holds, child-safety reports, pauses and any
   complaint.

Is consultation with a regulator, or further advice from counsel, needed before going live?

- [ ] No  [x] Yes, with: a data protection lawyer (not yet engaged; condition 6). No regulator
  consultation is planned.

Review date for this assessment: 30 days after the community is first switched on for a pilot
academy, and on any change of video provider, of who may post, of the data copied, or of what may be sent to social channels (CD-22: media would need a new assessment).

---

## Sign-off

By signing, the signatories confirm they have read this assessment, accepted the residual risks
and conditions above, and decided or accepted in writing each owner decision still open.

| Role | Name | Signature | Date |
| --- | --- | --- | --- |
| Manager of record, Figentra Technologies FZ-LLC (RAKEZ licence 47034892) | Qossai A A Alqawasmi | | |
| Product owner, who read this assessment and instructed its completion | Abdelrhman Kouta | | |
| Privacy contact | none engaged yet (see condition 6) | n/a | n/a |

Names and company details are copied from the sign-off block of the Academorix AI DPIA draft of
2026-11-11. The signature and date cells are left for each person to complete themselves.
