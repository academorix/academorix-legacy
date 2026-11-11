# DPIA note: academy community (spec 055, row 15.41)

Status: **draft, needs owner sign-off before the `community` module is turned on for any academy
in production.** The feature is built behind a flag that is off. Video (clips, live, replays) is
processed by Cloudflare Stream (ADR 0034) and stays off until the `CloudflareStream` secret is set.

## Processing

| Item | Answer |
| --- | --- |
| Purpose | A members-only space for one academy: posts, 24-hour stories, comments, reactions, shares and live match streams |
| Data in | Text, photos and (once a provider is chosen) video posted by staff, and by guardians / athletes where the academy allows it; comments; reactions; reports; who follows which team; who blocked whom |
| Copied from people | Each athlete's first and last name, date of birth, team / branch node, photo consent and own login (`athlete_facts`), to decide who may be tagged and who sees what. Copied only for an academy with the community switched on; an academy that never had it on holds no copy. If it is switched off later, existing rows keep following consent changes (so a held post stays held) and no new athlete is added |
| Subjects | Athletes (mostly minors), guardians, staff |
| Special risk | Images and video of children; comments from adults on content showing children; live video |
| Recipients | Members of the same academy inside the post's audience (team, branch or academy); the child's guardians; moderators; the DSL rota (oversight). **Cloudflare, Inc. as processor of video** (Cloudflare Stream, ADR 0034): clips, live streams and replays, all private (signed playback only) |
| Lawful basis | Photo consent of every linked guardian (adult athlete: their own) for any media showing an athlete, and for video (clips, live, replays) also an explicit Video "yes" in the Consent Centre — no decision is no (CD-20); legitimate interest of the academy for text-only posts |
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
