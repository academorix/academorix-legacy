# DPIA: video analysis (phase 5)

Status: **draft for the owner and the privacy contact. Nothing here is built.** Phase 5 starts with
this DPIA, the detector licence decision and a labelled test set (`docs/plans/ai-full-scope-2026-11-11.md`
section 9 and section 12). No camera, stream, GPU job or video provider goes live before the owner
signs this off. Every "proposed" value below is the default work starts on (section 10 of the plan);
the owner can change it.

Related: `docs/AI.md` (the AI engine and its consent rules), `docs/policies/ai-consent-texts.md`
(the consent and notice texts), `docs/policies/dpia-stylised-avatars.md`,
`docs/policies/tenant-erasure.md`, `services/coaching/wearables/AGENTS.md`.

## 1. What it does, in one paragraph

Cameras at the field record a training session or a match. The video goes to private storage in the
UAE. A batch job on a GPU looks at sampled frames, finds the players and the ball, follows each player
across frames and reads shirt numbers. A coach confirms who is who. From the confirmed tracks the
system measures movement (distance, speed, sprints, heatmaps) and finds events (passes, shots,
possession). Where the athlete also shares Footbar data, the two are matched on time. The results are
numbers and short clips, shown to the athlete's coaches, the athlete's guardians and an adult athlete.
The AI engine can write a plain-words summary from those numbers. **It never uses face recognition.**

## 2. Processing

| Item | Answer |
| --- | --- |
| Purpose | Measured performance per athlete, a match summary for a guardian about their own child, match reports and "plan versus how we played" for coaches |
| Controller / processor | The academy is the controller. Figentra is the processor. Sub-processors are listed in section 7 |
| Subjects | Athletes, mostly children. Also in frame: coaches and staff, opponents (often children from another club), referees, spectators |
| Data in | Video of the field (no audio, see section 4); the match or session line-up and shirt numbers (scheduling, people); Footbar session data where consented (`services/coaching/wearables`); the Studio plan (drills, shape, zones) for plan versus actual |
| Data made | Player tracks (box positions per frame, a track id), pitch positions in metres, team by kit colour, shirt number read by OCR, the coach's confirmation of identity, events, per-player time series, clips, summaries |
| Not made | Face templates, face matches, any biometric identifier, a score or rank of a child, any guess about health or injury |
| Lawful basis | Consent: the guardian for a child, the athlete from 18. A new consent kind, "Video analysis", separate from photo, video and AI consent (section 6) |
| Special category | None by design. Movement and workload data is health-adjacent, like the Footbar data (`wearable_sessions` is classed `pii (health-adjacent)`), and is treated with the same care |
| Scale | Every pitch with a camera, every session it records. High volume of images of children |

**Why a DPIA is required:** systematic recording of children, new technology (computer vision), large
volume of images of minors, and outputs that describe a child's performance. This is the highest-risk
processing in the product.

## 3. The pipeline and the data at each step

| Step | What happens | Data kept | Where |
| --- | --- | --- | --- |
| 1. Capture | A fixed wide camera per pitch, or a phone on a tripod for small academies. Records only during a scheduled session or match the coach starts | nothing on the camera after upload | the field |
| 2. Ingest | 5a: the coach uploads a recorded match. 5b: the camera streams (SRT or RTMP) to a managed video service | the raw video file | private object storage, UAE (proposed AWS me-central-1) |
| 3. Frames | ffmpeg samples frames (5–10 per second for analysis; full rate only to cut clips) on a GPU batch worker | frames exist only during the job | GPU worker in the same region |
| 4. Detection | An object detector finds players, ball, referees, goals | boxes per frame | job output |
| 5. Tracking | Multi-object tracking (ByteTrack or BoT-SORT class) gives each player a track id across frames | tracks | structured store |
| 6. Team and number | Team from kit colour clustering. Shirt number by OCR (PaddleOCR class) | team, number read, confidence | structured store |
| 7. Identity | The system proposes "track 12 is number 7" and matches it to the line-up. **A coach confirms or corrects each identity.** Until then the track is "unconfirmed" and nothing reaches a family | the coach's confirmation (who, when) | structured store |
| 8. Pitch | Pitch keypoints map pixels to metres (homography). Pitch size comes from `sport(key)` | pitch model per video | structured store |
| 9. Body | Pose estimation (RTMPose class) for kicking foot and body orientation. Experimental, always shown with its confidence | derived labels only, never the pose stream | structured store |
| 10. Events | Passes, shots, sprints, possession, pressing, from tracks and ball. Rules first; learned models later | events with confidence | structured store |
| 11. Fusion | Match Footbar distance, sprints and speed on time, only for athletes with both the wearable consent and the video analysis consent | fused per-player time series | structured store |
| 12. Language | The existing AI engine writes summaries from the structured numbers, through tools, as today. Only for athletes who also have the AI consent | the draft, per the AI retention rules | Claude API, United States (owner decision) |
| 13. Plan versus actual | Compare the Studio plan with tracked positions and events | blocks and board overlays | coaching services |

**No raw frames in the database.** Video lives only in private object storage, read through signed
URLs. The structured store holds numbers and ids.

**Untrusted content rule:** text read from video (shirt numbers, a scoreboard, a sign in the
background) is untrusted. It never shares an AI turn with write tools or record data (plan, section 1
rule 4).

## 4. What we do not do

- **No face recognition, no face templates, no biometric matching.** Identity comes from the shirt
  number and the coach's confirmation. This is an owner decision and is not configurable per academy.
- **No audio.** Cameras record video only. Audio would capture children's voices and private talk at
  the side of the field and adds nothing to the measurements. (Proposed; see section 11.)
- **No scores or ranks of children.** The system shows measured numbers with confidence. It never
  ranks a child against others in any family view and never selects or drops a child. Selection stays
  a coach's decision (no automated decision-making, `docs/AI.md` section 7.1).
- **No health or injury guesses.** Workload numbers are shown as numbers. The system never says a
  child is injured, tired or at risk. Medical and safeguarding records are never joined to video data.
- **No public video.** No clip is public. Video analysis is not the community live stream (spec 055,
  AWS IVS, separate rules); an analysis stream is never shown on a public page.
- **No model training on academy footage** without a separate owner decision and an update to this
  DPIA. The evaluation set (section 8) is for measuring accuracy, not for training.
- **No video, frame or keyframe sent to Claude** in 5a. The AI engine gets only structured numbers.
  Sending keyframes would move images of children to the United States; it needs its own decision
  (section 11).

## 5. Outputs per persona

| Who | Sees | Never sees |
| --- | --- | --- |
| Coach (mobile + console) | Their teams' tracks, events, clips and reports; the identity review screen; plan versus actual; sprint, foot and workload numbers with confidence | Teams they don't coach; anything about a child without the video analysis consent beyond "not included" |
| Guardian | Their own child's match summary, numbers and clips, after the coach has confirmed identity and key events | Other children's numbers, names or clips; raw video; unconfirmed results; live view |
| Athlete 18+ | Their own numbers and clips | Other athletes' data; raw video |
| Athlete under 18 | Nothing directly (no direct AI, owner decision). Their guardian sees it | — |
| Owner / admin (console) | Academy-level trends as counts and averages; the video analysis settings; usage and credits | A ranking of children; raw video by default (section 9) |
| Medical / safeguarding staff | Nothing from video analysis | — |
| Operator (Figentra) | Pipeline health and cost per academy, as counts | Video, clips, tracks or names (no video in a support session by default) |

Team-level numbers that families see (for example, "the team ran 42 km") are totals with no names.
Families never see another child's details (AGENTS.md PII table).

## 6. Consent: a new kind, "Video analysis"

The Consent Centre (`packages/academorix/domain/src/safety/consent.ts`) has six kinds today: `photo`,
`video`, `medical_sharing`, `data_sharing`, `marketing`, `ai`. Proposed: a seventh kind,
`video_analysis`, in the same append-only ledger (who decided, when). Texts:
`docs/policies/ai-consent-texts.md` part B.

| Rule | Proposal |
| --- | --- |
| Default | Opt-in. No decision means no, like `ai` |
| Who decides | The guardian for a child. The athlete from 18 decides their own, like `ai` |
| Relation to `video` | Analysis needs **both** `video` (may appear in coaching video) **and** `video_analysis` (may be measured). Clips shared with a family follow `video` for team use; `marketing` never applies |
| Relation to `ai` | An AI-written summary about a child needs `video_analysis` **and** `ai`. With only `video_analysis`, the family sees the numbers in a fixed template, without AI wording |
| Relation to wearables | Fusion with Footbar needs `video_analysis` **and** the existing wearable consent (`data_consents`, "Share Footbar data with <academy>"). Footbar is football only |
| Checked when | On every job and every read, from the consent owner, never cached past one request (as the AI consent is) |
| Withdrawal | Applies to the next job and the next read. Clips of that child are deleted; derived numbers are deleted (proposed) or kept per the academy's retention (open, section 11); the child is blurred in shared clips from then on |

**A child without the consent** may still be in the frame, because a camera sees the whole field.
For that child:

- the track is kept only as an anonymous track for the length of the job (so team totals and events
  still add up);
- once the coach confirms the track is that child, the system stores only "excluded" for that track
  in that match, and no numbers;
- in any clip shared with someone else's family, that player is blurred. The blur covers the
  player's tracked box, so it needs no face detection;
- the raw video still contains the child until it is deleted (proposed 30 days), and only coaches can
  open raw video.

**Opponents, referees and spectators** are not academy members and give no consent. Opponents stay
anonymous tracks: their shirt numbers are not stored, no per-player numbers are kept, and only
team-level shape is used. Referees count only as a class for event rules. Spectators are ignored.
A sign at the field (part B of the consent texts) tells people that the field is recorded for
coaching.

**Staff** (coaches, assistants) are filmed too. They get a staff notice (part B). Video analysis
must not be used to judge staff performance or for discipline (section 9).

## 7. Storage, region and sub-processors

| Item | Proposal | To check before building |
| --- | --- | --- |
| Video storage | Private object storage in the UAE, AWS me-central-1 (owner decision proposed). Signed URLs only | Bucket policy: no public access, encryption at rest |
| Ingest service | A managed AWS video service (Kinesis Video Streams or IVS); spec 055 already chose AWS IVS for community live streams | Whether the chosen service runs in me-central-1 |
| GPU processing | AWS Batch or SageMaker async endpoints, same region | Whether suitable GPU instances are offered in me-central-1 |
| Structured data | Postgres per service (TimescaleDB only if volume needs), RLS ENABLE + FORCE, tenant from the session | — |
| Language model | Claude API, inference in the United States (owner decision). Receives structured numbers only, never video | — |
| Camera vendor | Cameras stream straight to our ingest; no vendor cloud holds the footage (proposed) | The camera partner (open) |
| Ingest keys | `secret("…")` values set by a human, never in a file | — |

**If any step is not available in me-central-1, video does not move out of the UAE silently.** A
different region needs an update to this DPIA and the owner's sign-off first (plan, section 1 rule 6).

New sub-processors to list before launch (plan section 10, item 7): the video provider and the GPU
provider (both AWS if the proposal holds), and the camera partner if it touches footage.

## 8. Retention

| Data | Proposed retention |
| --- | --- |
| Raw video | **30 days** after recording, then deleted from storage (owner decision proposed) |
| Frames during a job | Deleted when the job ends |
| Clips | Kept per the academy's retention setting; deleted at once when the athlete's `video_analysis` (or `video`) consent is withdrawn |
| Tracks, events, per-player numbers | Kept per the academy's retention setting, like other performance data; deleted on athlete erasure |
| Identity confirmations | Kept as long as the numbers they back |
| AI summaries | The AI rules: unapproved drafts 90 days; approved outputs follow the record they belong to |
| Evaluation set | Separate, explicit opt-in per child; kept only while the set is in use; listed and deletable (section 11) |
| Audit | Ids and counts only (who viewed which clip, who confirmed which identity), never the video |

**Safeguarding hold (open):** raw video can show an incident. The DSL may need to stop a raw video
from being deleted for a safeguarding case. Proposed: a restricted "hold" that only the DSL rota can
set, which moves the file under the safeguarding retention and access rules and is logged.

**Erasure:** athlete erasure removes clips, tracks, numbers and confirmations for that athlete. Closing
an academy removes all of its video and video data in the order of `docs/policies/tenant-erasure.md`.

## 9. Access rules

- The server decides from the caller's session and grants. The client never sends a tenant, scope or
  persona.
- Coaches see only their teams. Guardians see only their own child. An adult athlete sees only
  themselves.
- **Raw video:** coaches of the team and owner / admin with a new permission (proposed
  `video.raw.view`, not given to families). Every raw-video open is audited.
- **Clips of a child:** a staff view of a child's clip is logged and shown in the family's access log
  ("who viewed my child's data"), like other child records.
- **Downloads:** families stream clips; no download in 5a (proposed). Staff downloads need a
  permission and are audited.
- **Not for staff discipline:** video analysis is for coaching athletes, not for assessing or
  disciplining staff. Stated in the academy notice.
- **Live view (5b, 5c):** coaches only, inside the academy app. Never families, never public. A live
  link shows where children are right now, so it is never sent by message or push.
- No video, clip, child name or number in notifications, analytics events or crash reports.

## 10. Risks to children and mitigations

| # | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| 1 | Footage of children leaks (wrong link, breach, a parent re-shares a clip) | Medium | High | Private bucket, signed short-lived URLs, no downloads for families, audit of every view, UAE storage, raw video deleted after 30 days, breach plan includes video |
| 2 | Biometric identification of children | Low (excluded by design) | High | No face recognition; identity from shirt number plus coach confirmation; blur uses the tracked box, not face detection |
| 3 | Wrong child gets the numbers (swapped shirts, training bibs with no number, OCR error) | High | Medium | Coach confirms every identity before anything reaches a family; confidence on every number; "report a mistake" on every family view; a correction updates all outputs |
| 4 | Numbers turn into labels or ranking ("slowest in the team") | Medium | High | No ranks or comparisons in family views; no score of a child anywhere; the AI tone rules for minors (`docs/AI.md` section 2.6); team totals without names |
| 5 | Automated decisions about a child (selection, dropping) | Low | High | No automated decision; a coach decides; stated in the academy notice and the privacy policy |
| 6 | Health inferred from workload data | Medium | Medium | Numbers only; no injury or fatigue labels; no join with medical or safeguarding records |
| 7 | Children without consent are filmed | High | Medium | Excluded tracks, no stored numbers, blurred in shared clips, raw video coach-only and deleted after 30 days, field sign |
| 8 | Children from other clubs are filmed | High | Medium | Anonymous tracks, numbers not stored, team-level use only, field sign, opponent club told in the match invitation (proposed) |
| 9 | Live stream shows where children are now | Medium | High | Live view coaches only, inside the app, never sent as a link |
| 10 | Cameras film private places | Low | High | Placement checklist: field only, never changing rooms, toilets or car parks; the recording runs only for a scheduled session |
| 11 | Images of children leave the UAE | Low | High | Video stays in me-central-1; only numbers go to the AI provider; no keyframes to Claude without a new decision |
| 12 | The detector works worse for some children (age, size, kit colour, light, skin tone) | Medium | Medium | Evaluation set covers ages, girls and boys, kits, light; accuracy targets per metric and per group before release |
| 13 | Function creep: video used to watch staff or families | Medium | Medium | Purpose fixed to coaching athletes; staff notice; no staff discipline use |
| 14 | Retention creep | Medium | Medium | Automatic deletion jobs with tests; raw video 30 days; withdrawal deletes clips at once |
| 15 | Camera or ingest keys stolen | Low | High | Keys as `secret()`, set by a human, rotated; cameras on their own network; no vendor cloud |
| 16 | A safeguarding incident on video is deleted before anyone acts | Low | High | DSL hold (section 8) |
| 17 | Text in the video tries to steer the AI (prompt injection) | Low | Medium | OCR text is untrusted and never shares a turn with write tools or record data |

**Human review:** identities and key events are confirmed by the coach before they reach families.
**Evaluation:** a labelled, consented test set of academy footage per sport, and accuracy targets per
metric, before each release.
**Cost:** GPU minutes are metered into AI credits ("per match minute") and shown to owners.

## 11. Open decisions for the owner

Work starts on the recommended default in brackets.

1. Video storage region [UAE, AWS me-central-1].
2. Raw video retention [30 days].
3. Detector licence [an Apache-licensed detector (RT-DETR, RF-DETR or YOLOX) unless an Ultralytics
   enterprise licence is bought; Ultralytics YOLO is AGPL-3.0].
4. Audio [off, no audio recorded].
5. Does video analysis need the existing `video` consent too [yes, both].
6. An adult athlete decides their own `video_analysis` [yes, like `ai`].
7. On withdrawal, delete derived numbers or keep them per retention [delete clips and numbers].
8. Keyframes to Claude vision [no, not in 5a; a later decision with a DPIA update].
9. Footage in the evaluation set [only with a separate, explicit opt-in per child].
10. Training models on academy footage [no].
11. Raw video access [team coaches plus owner / admin with `video.raw.view`; never families].
12. Family downloads of clips [no in 5a; streaming only].
13. Safeguarding hold on raw video [yes, DSL rota only, logged].
14. Telling opponent clubs [a line in the match invitation that the field is recorded for coaching].
15. Camera partner and whether any vendor cloud may hold footage [no vendor cloud].
16. Which AWS services run in me-central-1 (ingest, GPU) [verify first; no move out of the UAE without
    sign-off].
17. Under-18 athletes seeing their own numbers directly [no; through the guardian, as for AI].

## 12. Player highlight reels (DRAFT, AI scope wave 2, flag `video.highlights`)

Status: **draft section for the owner and the privacy contact.** Built behind `video.highlights`
(off in development, staging and production) on the local fake clip runner only; the batch clip step
(`workers/video-analysis/worker/clips.py`, ffmpeg via subprocess) refuses to run until this DPIA is
signed. As built: `services/coaching/video-analysis/highlights*.ts`, migration `30_highlights`.

| Item | Answer |
| --- | --- |
| Data | Short clips (a window of a few seconds around a player's moment: shot, on the ball, run; goal and save once the events stage emits them) cut from the private raw match video, joined into one reel per player; per clip the window, how many people were blurred, and the reel's file ids (private `highlight_clip` / `highlight_reel` slots in `services/platform/files`); who is featured and who was left visible in each reel (athlete ids, `video_highlight_people`). No audio (the clip step removes it), no frames, faces, crops or embeddings in any table, no athlete id or name sent to the clip step |
| Purpose | A guardian (or an adult athlete) watches their own child's moments from a match the coach analysed and approved |
| Who sees it | The team's coaches (the approval queue and previews); the featured child's guardians, or the adult athlete themself, after a coach approves. Never another family: a reel shows one child, and its read answers `not_found` to anyone else. Other players left visible are counted, never named |
| Consent rule (fail closed) | A reel is cut only for a player of our side a coach confirmed AND with a current video consent (`safety.videoConsents`: the guardian's `video` and `video_analysis`; an adult's own `video_analysis`). In every clip, everyone who is not a coach-confirmed player with that consent is blurred (body box blur over the tracked box, padded, joined over one-second buckets): the other team, referees, unconfirmed tracks, people the tracker matched to no track; a moment with no box data is blurred as a whole picture. A result that left anyone visible who was not on the keep list is refused whole (`checkHighlightResult`, mirrored in the worker), nothing of it is stored. Consent of the featured child and everyone left visible is re-checked at the coach's approval and at every family read |
| Human review | A coach of the team approves each reel with a single-use token bound to them, the reel and its version (15 minutes); nothing reaches a family before that |
| Delivery | A five-minute signed link per "Watch" press through video-analysis (the generic file download refuses highlight slots, even for their uploader); families stream, no download link is kept |
| Notifications | "A new highlight reel is ready" to the featured child's guardians (an adult athlete themself): no child's name, no detail, nothing from the reel |
| Retention | An approved reel is kept until the end of the competition's season (its end date), or a year after kick-off when the season has none, then deleted with its files (`video-highlights-retention` cron). Rejected reels lose their files at once; failed or rejected rows (no files) go after 30 days. A video consent withdrawal (of the featured child or of anyone left visible) deletes every reel they are in, with its files, at once (the stylised-avatar withdrawal pattern). Deleting the match analysis deletes its reels |
| Region / processors | Clips are cut from the raw video in the UAE (me-central-1) by our own clip step (ffmpeg, LGPL build, as a subprocess; encoders libopenh264 / NVENC / mpeg4, never GPL x264). No outside AI provider sees a frame. GPU seconds are metered as credits (`video.highlights`) |
| Other services | Match Day reads a fixture's reels through `matchDayHighlights` (same persona and consent rules). Auto stories get a contract only (`highlightStoryCandidates`: reel ids with every athlete featured or visible, for the team's coach); the community service must apply its own photo / marketing consent before a story points at a reel, and signs it through video-analysis |
| Flag | `video.highlights` (tenant-overridable, off everywhere) on top of `video.analysis`; off → every highlight endpoint `not_found`, nothing cut |

Open for the owner: (a) whether an academy may set its own reel retention instead of the season end
[season end, as built]; (b) whether reels may ever be downloaded by families [no]; (c) whether the
featured child's own `photo` consent is also required [no: `video` + `video_analysis` decide, as for
the numbers]; (d) the GPU price for the clip step [the planning figure, 2 GPU seconds per clip second].

## 13. Trial-day assessment from video (DRAFT, AI scope wave 2, flag `video.trialDay`)

Status: **draft section for the owner and the privacy contact.** Built behind `video.trialDay` (off
in development, staging and production) on top of `video.analysis`, on the local fake runner and
fake clip runner only; the batch analysis and clip step refuse to run until this DPIA is signed. As
built: `services/coaching/video-analysis/trial-day*.ts` (migration `31_trial_day`) and
`services/academy/people/trials/trial-video*.ts` (migration `30_trial_video_consent`).

Trialists are children (and some adults) invited to a trial session: they are **not yet members**,
have no athlete record and no academy account. That is why this processing has its own consent,
captured on the trial registration, and its own short retention.

| Item | Answer |
| --- | --- |
| Data | The trial session's raw video (a private `match_video` file slot owned by the trial session, object key only, never a URL); tracked people (track id, bib number read by OCR with its confidence, role) and per-track metrics with confidence (`video_trial_tracks`, `video_trial_metrics`); the moments clips are cut around (kind, time, track, confidence); per trialist the link from their track to their trial registration (`candidate_id`, set by staff), their assessment (clip count, blur count, purge date) and their blurred clips (private `trial_clip` file slots, `video_trial_clips`). The video consent on the trial registration: granted or refused, by the guardian or the adult trialist, who recorded it and when, the consent text version (`trial_candidates.video_consent`). No names in any video table (names stay in people's trial registration and are read per request); no audio, frames, faces, crops or embeddings; no trialist id or name is sent to the analysis or the clip step |
| Purpose | The staff who decide on registrations see each consented trialist's clips and video stats next to the coach's outcome (offer / waitlist / decline) when reviewing the trial and the registration request it became |
| Who sees it | Only staff with `registrations.review` at the trial's team (people answers that, as the caller; anyone else, the team's coaches included, gets `not_found`). Never the trialist's family, other trialists' families, or anyone in a notification. The trial board shows the consent state to everyone who already sees the trialist (front desk, the team's coach) but only reviewers see clips and stats |
| Consent rule (fail closed) | Footage of a trialist is used only with a **video consent recorded on the trial registration**: the guardian's for a child, the trialist's own from 18, against the current consent text (`trial-video-v1`, written out in `docs/policies/ai-consent-texts.md` B10 in English, Arabic and Russian). Recorded by the front desk (`leads.manage`) or a registration reviewer at the team after reading the text to the guardian (or adult trialist) or letting them read it: the console shows the text above the two buttons, and the server stores a granted consent only when the request names the current text version (any other version is refused, so every consent traces to the words shown; a refusal or withdrawal never needs it); never assumed. Without it (never asked, refused, withdrawn, or given by the wrong person for the age) the trialist is never linked to a track, never measured, never clipped: they stay an anonymous, blurred track. Staff can link a track only to a consented trialist; the consent is re-checked at linking, at cutting (and again after the clip step ran), at every read and at every clip play |
| Blurring | Each trialist's clip keeps only that trialist visible (`trialKeepTracks`): every other trialist (consented or not), coaches, parents and passers-by are blurred by the clip step (body box blur, whole picture when there are no boxes). A result that left anyone else visible is refused whole (`checkHighlightResult`), nothing of it is stored |
| Stats shown | The known video metrics of the trialist's track at or above the 0.7 family confidence, as numbers; never a ranking, a score or a model's opinion. The coach's outcome stays the coach's decision |
| Delivery | A five-minute signed link per clip play through video-analysis; the generic file download refuses `trial_clip` slots, even for their uploader |
| Retention | Raw video: deleted 30 days after upload. A trialist's clips and stats: deleted when the trial is **closed without joining** (no-show, cancelled, declined, or the registration request declined or withdrawn) plus the academy's retention setting (**default 30 days**, 1 to 90, changed only by owners / admins, audited); 90 days after the session plus the retention if nobody decided; a year after the session if the trialist joined (the registration was accepted). At once on a consent refusal or withdrawal (`people.trial-video-consent-changed` → video-analysis deletes clips, files, stats and the link). The daily `video-trial-retention` cron applies the dates and deletes a session with no video and nobody linked left. Deleting the trial video deletes everything at once |
| Region / processors | Video storage and analysis in the UAE (me-central-1) on our own open models (the detector, tracker and OCR listed in section 7); ffmpeg as a subprocess for the clips. No outside AI provider sees a frame; no Claude step in this feature. GPU seconds metered as credits (`video.trialDay`) |
| Audit | `video_trial.*` actions with ids and counts only; the consent decision is audited on the trial booking (`trial_booking.saved`, field `videoConsent`, class pii: granted and who gave it) |
| Flag | `video.trialDay` (tenant-overridable, off everywhere) on top of `video.analysis`; off → every trial video endpoint and the consent endpoint answer `not_found`, nothing is stored |

Open for the owner: (a) the consent wording [`docs/policies/ai-consent-texts.md` B10, text version
`trial-video-v1`: English final for sign-off, Arabic and Russian drafts for the native read;
`video.trialDay` stays off for every academy until this section and B10 are signed], and whether the
trial invitation email should carry the same text so the guardian reads it before the session [yes,
next]; (b) whether the coach of the team
(not a registration reviewer) may also see the clips [no, as built]; (c) whether a joined trialist's
clips should move to the athlete record instead of being kept a year [no: kept a year, then deleted];
(d) the retention bounds [1 to 90 days, default 30].
