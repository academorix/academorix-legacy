# Spec 055 — Owner and architecture decisions

The owner's 2026-10-10 idea (retired TASKLIST item 5.15; `REMAINING-TASKS.md` 15.41) sets the
scope in `requirements.md`. On **2026-11-11** the owner asked for the build to start now, on its
own branch, and widened the scope: "the next Facebook or Instagram, but for sports" — feed,
24-hour stories, comments and sub-comments, likes and emoji reactions with an emoji picker, sharing
inside the academy, status posts and live match streaming with live comments and reactions. The
owner's standing rule applies: start on the recommendation, ask only for small approvals, skip
nothing.

So every question below is **answered with the safest sensible option and built that way**. The
ones marked **Owner to confirm** are listed at the top of the pull request; changing one later is
a setting or a small change, not a rebuild. Where the 2026-11-11 request overrides an earlier
recommendation in this file, the row says so.

| # | Question | Decision taken (2026-11-11) | Why | Owner to confirm |
| --- | --- | --- | --- | --- |
| CD-1 | Where the community lives | **A new service `services/comms/community`** with its own database (ADR 0033). | Feed content has different retention, audience and moderation from direct messages; messaging stays the only private channel. | — |
| CD-2 | Live streaming provider | **Cloudflare Stream** (owner decision 2026-11-11: "you can use Cloudflare streaming, and you can use any Cloudflare service"). Built behind the provider interface (ADR 0034): `services/comms/community/video/cloudflare.ts`. The fake provider stays for tests and local work. | The owner chose it; signed playback, direct uploads, live inputs and recordings in one product. | Done. Owner steps: `design.md` §9. |
| CD-3 | Clip and replay storage | **Photos: the existing files service** (private bucket, virus scan, signed URLs, EXIF stripped). **Video clips and live replays: Cloudflare Stream**, every asset created with signed URLs required. | The files service takes files up to 10 MB through our own API and has no transcoding. | — |
| CD-4 | Client dependencies | **An emoji picker built in the app from HeroUI components and a data list in `@academorix/domain`** (no new dependency). **`expo-video` for playback** on mobile (ADR 0035), the browser's `<video>` on the console. Any single emoji is a valid reaction; the picker shows six quick reactions first. | The 2026-11-11 request asks for an emoji picker (overrides "fixed set of 6"). Building it from our own components keeps the UI standard and adds no package. | — |
| CD-5 | Live replay window | **7 days**, an academy setting (`community.live.replayDays`, 0–30; 0 = no replay). | Earlier recommendation, unchanged. | Yes (the number). |
| CD-6 | Athletes under 18 | **They can view and react. They can post or comment only if the academy switches that on, and then each post or comment is held for a moderator's approval** unless the academy also turns the hold off. | 2026-11-11 brief: "posts by under-18s held for approval unless the academy turns that off". Reactions carry no text. | Yes. |
| CD-7 | Pre-moderation default | **Off for staff posts**; the blocked-words filter, the report threshold (3) and the under-18 hold are on. Each academy may switch full pre-moderation on. | Earlier recommendation, unchanged. | — |
| CD-8 | Who may post | **Staff and coaches by default. Guardians and athletes only when the academy switches each on** (`community.posting.guardians`, `community.posting.athletes`, both off by default). | 2026-11-11 brief (overrides "staff only"). | Yes (the defaults). |
| CD-9 | Release gate | **The module flag `community` is off in production and in staging** (`pilot: false`, `staging: false`; staging added after the PR 874 review, 2026-11-11, because staging can hold real data) and the server refuses every call while it is off. Subscriptions do nothing for an academy that never had it on: no athlete facts are copied. It is turned on per academy by a Platform Operator only after the four conditions in `design.md` §12 are true. | Critical risk class. | Yes — the owner turns it on. |
| CD-10 | Sharing | **Inside the academy only**: a share is a new post that points at the original and can never reach a wider audience than the original. No share to other apps, no public link. | "Nothing public, no cross-academy content". | — |
| CD-11 | Private replies | **None.** Replies are one level deep and visible to the same audience. Direct contact stays in messaging with its guardian-copy rule. | An adult must never reach a child privately through this feature. | — |
| CD-12 | Names of children | **Members see media and captions only.** The list of tagged athletes is shown to staff and to that child's own guardians. An under-18 author is shown by first name and last initial. | Requirement 3.4. | Yes (the under-18 author name format). |
| CD-13 | Removed media | **Media of a removed post is deleted after 30 days; the text record is kept 7 years when a minor is involved, 2 years otherwise.** An open report or safeguarding escalation keeps the media until it is closed. | Balances "withdrawing consent takes the media down" with safeguarding evidence. | Yes. |
| CD-14 | Notifications | **Opt-in by following** a team, branch or the academy. Titles and previews are fixed sentences: no caption, no child's name, no media. | Requirement 8; no child's name in push previews. | — |
| CD-15 | Live comments transport | **A stream, `GET /community/stream`, built like messaging's (ids-only frames, per-connection visibility check); 3 s polling stays as the fallback while the socket is down.** | Comments and reactions appear at once without polling load; the stream reuses the shared relay, and a frame never reaches a member who can't see the item. | Decided |
| CD-16 | Where the community opens in the app | **A Community strip on each persona's Home** (stories rail, "Live now") plus the Me row; **no tab bar change**. Owner chose this on 2026-11-11. | Every persona already has five tabs; a sixth would push one under "More", and pilot academies' tab bars stay unchanged. | Decided |
| CD-17 | Look and feel | Full-screen swipe feed with an action rail, stories rail, live list and live room, after the owner's references (2026-11-11), in Academorix's own brand. **Not built on purpose**: gifts or coins, streamer rankings, viewer counts per person, follower counts or follow buttons on people, public profiles, people search, showing who reacted. Members follow teams, not people. | Children use this product; these features rank, monetise or expose people. | Decided |
| CD-18 | Who clears a child-safety hold | **Only the safeguarding lead rota** (restricted `community.oversee`) approves or restores an item held, reported or escalated for child safety. **Nobody approves or restores their own item**, and an item its author deleted is never restored. Any moderator may still remove or escalate. **Every child-safety report and escalation notifies the safeguarding lead rota** (mandatory, urgent, fixed wording), with or without a tagged child. **A child-safety report on a live stream pauses it for viewers at once** (owner decision 2026-11-11, replacing the first draft's "does not cut it"): viewers and the broadcaster see "paused for review" and get no video, comments and reactions stop, the lead rota is alerted, and **only a `community.oversee` holder resumes, ends or removes it** — not the reporter, the broadcaster or a moderator. An ordinary report does not pause; a child-safety report on a comment does not pause the stream it sits on. A stream ended while paused never shows a replay. **A moderator's removal of a child-safety or escalated item hides it but leaves the review open**: it stays in the queue until the lead closes it ("Close review"); only then do its reports close and its 30-day media window start. **An author can't delete an item while it is under review.** Each queue item carries the decisions the caller may make (the server's answer). PR 874 review, finding 3. | A moderator could approve their own post or wave through a child-safety report, and reports with no tagged child never reached the lead. | Decided (live stream: owner, 2026-11-11). |
| CD-19 | Evidence and media windows (detail of CD-13) | **Evidence is never lost to a job**: a story, post or comment that is under an open report, held for child safety or escalated is kept (a story stays held past its 24 hours) with its media until a moderator or the safeguarding lead closes it; closing starts the 30-day media window. Account erasure anonymises such items and removed items inside retention instead of deleting them. A post's "a minor is involved" mark is never lowered, and a minor's comment keeps 7 years even on a post that goes at 2. **Media goes on time**: media held for withdrawn consent is deleted after 30 days if the author does nothing; withdrawing consent deletes the replays of the child's team or branch; a stream nobody ended is ended after 12 hours; a replay is deleted when its window ends even if the provider listed the recording late. PR 874 review, findings 7 and 8. | Safeguarding evidence must survive; a child's image must not outlive consent. | Decided (owner, 2026-11-11). |
| CD-20 | What counts as video consent | **A clip or a live stream needs an explicit Video "yes" in the Consent Centre** (and photo consent). **No decision counts as no** for video. Photos keep the existing rule: people's every-guardian photo consent, unless the Consent Centre says no. The composer marks a child without a Video yes as "can't be in a video" and the go-live screen counts them for the camera confirmation. PR 874 re-review, finding B; decided on the launch session's recommendation (2026-11-11), stricter being the default for children. | The Consent Centre shows Video off until a guardian decides; treating "no decision" as yes would put children in video on registration photo consent alone. | Decided |

## What must be true before the flag is turned on (CD-9)

1. App Store Connect and Google Play answers updated: user-generated content = yes, with the
   report, block, filter and moderation-contact controls described, and a demo account with sample
   community content.
2. A moderation process named: who reviews the queue, in what time, and the published contact
   (`community.moderationContact`) filled in.
   **Enforced in code (PR 874 release gate):** an academy also needs at least one person on the
   safeguarding lead rota (Settings → Safeguarding). The operator can't switch the community on
   for an academy until it has both (and never for every academy at once); if either goes later,
   the community turns read-only for posting, comments, clips and live, owners and admins are told
   once a day, and the console's privacy settings show what is missing with a link to each.
   Child-safety notices go to that rota; with nobody on it they fall back to the academy's
   moderators and the gap is logged as an error.
3. The DPIA updated for this feature and signed off (`docs/policies/dpia-academy-community.md`
   holds the draft).
4. The `CloudflareStream` secret set for the environment (or left `off`: the feed, stories with
   photos, comments and reactions do not need video), and the DPIA naming Cloudflare as the
   processor of video.
