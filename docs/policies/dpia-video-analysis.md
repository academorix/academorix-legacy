# DPIA: video analysis (phase 5)

Status: **draft, ready for counsel and the privacy contact (DPO); not signed** (finished 26 Nov 2026,
ACA-866, from the code and the PII tables). Sections 1 to 11 were written before the build; sections
12 to 16 describe what was built behind flags; **section 17 is the consolidated register a reviewer
reads first** (state as built, data flow, inventory and retention, the no-face-recognition controls,
processors and locations, wave 2 risks, residual risk) and section 18 is the sign-off block. Where an
early section and section 17 differ, section 17 states the code as it stands and the earlier text is
kept as the history of the proposal. No camera, stream, real GPU job or video provider goes live, and
no video flag goes on in production, before this assessment is signed. The recommended default of each
section 11 decision is taken as the decision (CTO, on the owner's "apply all recommendations",
26 Nov 2026); counsel or the DPO may still change any of them at review.

Related: `docs/AI.md` (the AI engine and its consent rules), `docs/policies/ai-consent-texts.md`
(the consent and notice texts), `docs/policies/dpia-stylised-avatars.md`,
`docs/policies/tenant-erasure.md`, `services/coaching/wearables/AGENTS.md`.

## 1. What it does, in one paragraph

Cameras at the field record a training session or a match. The video goes to private storage in the
UAE. A batch job on a GPU (in the UAE if AWS offers suitable GPUs there, otherwise in Ireland, keeping
nothing; section 7) looks at sampled frames, finds the players and the ball, follows each player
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
| 3. Frames | ffmpeg samples frames (5–10 per second for analysis; full rate only to cut clips) on a GPU batch worker | frames exist only during the job, on the worker's temporary disk | GPU worker: me-central-1 if AWS offers suitable GPUs there, otherwise eu-west-1 (section 7) |
| 4. Detection | An object detector finds players, ball, referees, goals | boxes per frame | job output, written back to UAE storage |
| 5. Tracking | Multi-object tracking (ByteTrack or BoT-SORT class) gives each player a track id across frames | tracks | structured store |
| 6. Team and number | Team from kit colour clustering. Shirt number by OCR (PaddleOCR class) | team, number read, confidence | structured store |
| 7. Identity | The system proposes "track 12 is number 7" and matches it to the line-up. **A coach confirms or corrects each identity.** Until then the track is "unconfirmed" and nothing reaches a family | the coach's confirmation (who, when) | structured store |
| 8. Pitch | Pitch keypoints map pixels to metres (homography). Pitch size comes from `sport(key)` | pitch model per video | structured store |
| 9. Body | Pose estimation (RTMPose class) for kicking foot and body orientation. Experimental, always shown with its confidence | derived labels only, never the pose stream | structured store |
| 10. Events | Passes, shots, sprints, possession, pressing, from tracks and ball. Rules first; learned models later | events with confidence | structured store |
| 11. Fusion | Match Footbar distance, sprints and speed on time, only for athletes with both the wearable consent and the video analysis consent | fused per-player time series | structured store |
| 12. Language | The existing AI engine writes summaries from the structured numbers, through tools, as today. Only for athletes who also have the AI consent | the draft, per the AI retention rules | Claude API, United States, per `dpia-ai-agent-addendum.md` section 1a (section 7) |
| 13. Plan versus actual | Compare the Studio plan with tracked positions and events | blocks and board overlays | coaching services |

**No raw frames in the database.** Video lives only in private object storage, read through signed
URLs. The structured store holds numbers and ids.

**Untrusted content rule:** text read from video (shirt numbers, a scoreboard, a sign in the
background) is untrusted. It never shares an AI turn with write tools or record data (plan, section 1
rule 4).

## 4. What we do not do

- **No face recognition, no face templates, no biometric matching.** Identity comes from the shirt
  number and the coach's confirmation. This is an owner decision and is not configurable per academy.
- **No audio.** Cameras record video only. (A skills challenge clip, section 12, is filmed on a
  family's phone and may carry sound; nothing analyses it, and its own consent text says so.) Audio would capture children's voices and private talk at
  the side of the field and adds nothing to the measurements. (Proposed; see section 11.)
- **No scores or ranks of children.** The system shows measured numbers with confidence. It never
  ranks a child against others in any family view and never selects or drops a child. (Skills
  challenges, section 12, are the one exception: a separate opt-in, `skills_challenges`, whose text
  says teammates' families see the child's score as an anonymous rank.) Selection stays
  a coach's decision (no automated decision-making, `docs/AI.md` section 7.1).
- **No health or injury guesses.** Workload numbers are shown as numbers. The system never says a
  child is injured, tired or at risk. Medical and safeguarding records are never joined to video data.
- **No public video.** No clip is public. Video analysis is not the community live stream (spec 055,
  AWS IVS, separate rules); an analysis stream is never shown on a public page.
- **No model training on academy footage** without a separate owner decision and an update to this
  DPIA. The evaluation set (section 8) is for measuring accuracy, not for training.
- **No video, frame or keyframe sent to Claude** in 5a. The AI engine gets only structured numbers.
  Sending keyframes would move images of children to the United States; it needs its own decision
  (section 11) and would follow the AI addendum.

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
| GPU processing | AWS Batch on GPU instances. Region: me-central-1 if AWS offers suitable GPUs there, otherwise eu-west-1 (owner decision 2026-11-12). Transient only (below). Budget US$150 a month | Whether the chosen GPU instances run in me-central-1 for our account (the research found `g5`, `g6`, `g6e` endpoints there; confirm on AWS "Capabilities by Region" and the account's quota) |
| Structured data | Postgres per service (TimescaleDB only if volume needs), RLS ENABLE + FORCE, tenant from the session | — |
| Language model | Claude API, inference in the United States, for every academy, per the AI addendum (`dpia-ai-agent-addendum.md` section 1a). Receives structured numbers only, never video | — |
| Camera vendor | Cameras stream straight to our ingest; no vendor cloud holds the footage (proposed) | The camera partner (open) |
| Ingest keys | `secret("…")` values set by a human, never in a file | — |

**Processing region rule (owner decision 2026-11-12, confirmed by the owner directly to the launch
session: processing outside the UAE is the recorded exception, storage stays in the UAE, defaults off
until signed).** Storage stays in the UAE: raw video and clips
are in me-central-1, and the structured store is in the UAE region with the backend. GPU processing runs in
me-central-1 if AWS offers suitable GPUs there, and otherwise in eu-west-1 (Ireland). This is part of
the owner's recorded exception to the all-data-in-UAE rule (`dpia-ai-agent-addendum.md` section 1a).
Any other step that is not available in me-central-1 does not move out of the UAE silently: it needs
an update to this DPIA and the owner's sign-off first (plan, section 1 rule 6).

**Transient processing outside the UAE (required design).** If a GPU job runs in eu-west-1:

- the worker reads the video through short-lived signed URLs to the UAE bucket (valid only for the
  job, scoped to that one file); it has no standing access to the bucket;
- it keeps nothing: frames and any working copy live only on the worker's temporary disk and are
  deleted when the job ends, whether it succeeds or fails; the instance holds no persistent volume
  and is terminated after the queue drains;
- results (boxes, tracks, numbers, cut clips) are written back to UAE storage through signed upload
  URLs; nothing is written to a bucket, database or cache in eu-west-1;
- worker logs carry job ids, timings and counts only, never a frame, a name or a shirt number.

**Nothing is stored outside the UAE.** Only the processing moves, and only for the length of a job.

**AI steps follow the AI addendum.** Step 12 (summaries written by the AI engine from the structured
numbers) runs for every academy, for athletes who also have the AI consent, on the AI engine's
provider: the Anthropic Claude API in the United States, or Z.ai GLM-5 on Amazon Bedrock in
eu-north-1 (Stockholm, EU) only while `ai.provider.bedrock` is on, because step 12 is text only. If keyframes to Claude
vision are ever approved (section 11, decision 8), they stay on the Claude API (GLM-5 on Bedrock takes
no images), follow the same addendum and need this DPIA updated first. The Bedrock region is separate
from the GPU region above.

**GPU budget:** US$150 a month (owner decision 2026-11-12), metered into AI credits per match minute.
Proposed: when the month's budget is used, new jobs wait for the next month or an owner top-up.

New sub-processors to list before launch (plan section 10, item 7): the video provider and the GPU
provider (both AWS if the proposal holds), and the camera partner if it touches footage.

## 8. Retention

| Data | Proposed retention |
| --- | --- |
| Raw video | **30 days** after recording, then deleted from storage (owner decision proposed) |
| Frames during a job | Deleted when the job ends, from the worker's temporary disk, in whichever region the job ran |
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
| 11 | Images of children leave the UAE | Low in me-central-1; Medium if GPU processing runs in eu-west-1 | High | Video is stored only in me-central-1; GPU processing outside the UAE is transient (short-lived signed URLs, temporary disk deleted after the job, results back to UAE storage, nothing stored there); only numbers go to the AI provider; no keyframes to Claude without a new decision |
| 12 | The detector works worse for some children (age, size, kit colour, light, skin tone) | Medium | Medium | Evaluation set covers ages, girls and boys, kits, light; accuracy targets per metric and per group before release |
| 13 | Function creep: video used to watch staff or families | Medium | Medium | Purpose fixed to coaching athletes; staff notice; no staff discipline use |
| 14 | Retention creep | Medium | Medium | Automatic deletion jobs with tests; raw video 30 days; withdrawal deletes clips at once |
| 15 | Camera or ingest keys stolen | Low | High | Keys as `secret()`, set by a human, rotated; cameras on their own network; no vendor cloud |
| 16 | A safeguarding incident on video is deleted before anyone acts | Low | High | DSL hold (section 8) |
| 17 | Text in the video tries to steer the AI (prompt injection) | Low | Medium | OCR text is untrusted and never shares a turn with write tools or record data |

**Human review:** identities and key events are confirmed by the coach before they reach families.
**Evaluation:** a labelled, consented test set of academy footage per sport, and accuracy targets per
metric, before each release.
**Cost:** GPU minutes are metered into AI credits ("per match minute") and shown to owners. GPU
budget US$150 a month (section 7).

## 10a. Video Analytics allowance metering (DRAFT, added 2026-11-12)

The academy's monthly Video Analytics allowance (owner decision 2026-11-12) is counted in videos.

| Item | Answer |
| --- | --- |
| Data | Per video job: the job id, the footage length in minutes, the videos it counts as (one per 120 minutes), which pool paid (plan or packs), its state (reserved, finished, given back) and the user id of the staff member who started it (`ai_video_usage`, platform AI service). Pack purchases: pack, videos, amount, currency, the paid Checkout id and who bought it (`video_top_ups`); which pack paid which job (`video_top_up_spends`). No footage, file name, frame, athlete, track or result is stored or sent for metering. |
| Purpose | Count each academy's videos against its plan and packs, refuse a job past the limit with a clear line, give videos back when a job fails or is cancelled, and alert owners at 80% and 100%. |
| Who sees it | Owners and admins who can edit academy settings or billing: the month's totals in Settings → AI (counts only, never who started a job). The audit log (ids and numbers). Platform operators only inside a support session. Families and athletes never. |
| Region and processors | All in the academy's region (UAE, me-central-1, with the rest of its data). Pack payments go through the platform Stripe account as the existing AI packs do (amount and pack only). No AI provider is involved. |
| Retention | Usage rows are kept with the academy's AI usage (13 months by default, `retention.ai.usageMonths`) and erased with the academy; pack rows follow billing records. |
| Consent rule | None needed for metering itself: it holds no child's data. Starting a video job keeps every consent rule in §6. |
| Flag | `ai.video.allowance` (off everywhere; with it off nothing is written). Packs on sale: `billing.packs.video` (off). |

## 11. Open decisions for the owner

Work starts on the recommended default in brackets.

1. Video storage region [UAE, AWS me-central-1]. Processing region decided 2026-11-12: GPU in
   me-central-1 if offered, otherwise eu-west-1, transient only (section 7).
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
16. Which AWS services run in me-central-1 (ingest, GPU) [verify first; GPU may fall back to
    eu-west-1 under section 7; any other step leaves the UAE only with sign-off].
17. Under-18 athletes seeing their own numbers directly [no; through the guardian, as for AI].

## 12. Draft addition (AI scope wave 2, 2026-11-12): the real detector, venue calibration and player stats

Status: **draft for the owner.** Built behind flags that are off in development, staging and
production. Nothing below runs on a cloud: the real detector runs only as a subprocess on a
developer's machine (runner `"rfdetr"`), on adult professional sample footage, until this DPIA and
ADR 0042 are signed. Academy footage is never sent to Roboflow or any other third party.

| Processing | Data | Purpose | Who sees it | Retention | Consent rule | Flag |
| --- | --- | --- | --- | --- | --- | --- |
| Real detection, tracking, team and shirt-number reading (RF-DETR Small, ByteTrack, kit colour, PaddleOCR) | Decoded frames in memory only (an ffmpeg pipe, never written); boxes, kit colours and OCR reads inside the job; out: track ids, team side, shirt number + confidence, positions | Find players, follow them, read numbers so a coach can confirm who is who | Nobody sees frames; coaches see the result | Frames: the life of the job. The staged video copy, job spec and result: a private temp directory deleted when the job ends. Raw video: 30 days (unchanged) | As section 6: only athletes with a current `video_analysis` (and, for a child, `video`) consent can be suggested or linked; everyone else stays an anonymous track | `video.analysis` + `video.analysis.runner = "rfdetr"` (developer machine only; refused on every cloud) |
| Squad shirt numbers to the worker | The team's shirt numbers (integers only), our side | Narrow OCR to numbers our squad wears | The worker | The job | — (no person in it) | as above |
| Venue calibration | Landmark keys with their place in the video as 0..1 shares of the frame, pitch size, the venue name, who set it, when | Turn positions into metres; without it numbers stay below the family threshold | The academy's coaches of that venue's fixtures | Until re-marked or the academy is closed | — (no person in it); the coach marks it in their own browser, the video never leaves their computer for this | `video.analysis.calibration` (tenant, off everywhere) |
| Player stats | Per linked athlete: minutes on the pitch, involvements (times nearest the ball), a heat map grid; plus the existing distance, sprints (the sport's thresholds from `sportVideo`), top speed | Coaching; after the coach's approval, development readings and coach-approved PlayerCard suggestions | Coaches (all, with confidence); families: their own child's approved numbers at or above 0.7 confidence; heat maps are coach-only | Like the other derived numbers (the academy's retention); deleted on consent withdrawal or erasure | Section 6 consent, re-checked at link, approval and every family read | `video.analysis.playerStats` (tenant, off everywhere): off → dropped at ingest, hidden everywhere |

**Model and data provenance.** The detector weights are the owner's fine-tune of RF-DETR Small
(Apache-2.0) on a public football dataset of **adult professional match broadcast frames** (see ADR
0042, "Components and licences"). No academy footage, and no footage of children, was used to train
them, and none is sent anywhere to train or evaluate. The local end-to-end check used one openly
licensed clip of an adult international match (CC BY-SA 4.0), with the near stands blacked out
before use, kept under `~/.cache/academorix/video-samples/` and never committed or uploaded.

**Accuracy caveat for children.** The weights were trained on adult professional broadcasts. Youth
football (smaller players, phone cameras, training bibs) is a different domain; before any academy
use the evaluation set of section 10 (consented, per age group) must show the accuracy targets.
Until then the runner stays off on every cloud.

## 13. Draft addition (AI scope wave 2, 2026-11-13): "Open this moment in Coach Studio"

Status: **draft for the owner.** Built behind `video.studioMoment` (tenant flag), off in
development, staging and production. No model is involved: positions go from the analysis to a
Coach Studio board.

| Processing | Data | Purpose | Who sees it | Retention | Consent rule | Flag |
| --- | --- | --- | --- | --- | --- | --- |
| Sampled positions (worker) | One position a second per track and for the ball (pitch metres; a null while unseen), computed in the GPU job from the same tracks as the stats. No frame, crop or image; no athlete id | Place everyone on a board at a chosen moment | Nobody directly; the coach sees the board | `video_track_paths` (video-analysis migration 3, RLS ENABLE + FORCE), deleted with the match (and its derived rows) and, for a track, when its linked or suggested athlete's consent is withdrawn (with the track's numbers, heat map and shirt number); replaced on re-analysis | Tracks are anonymous until a coach confirms them (section 6) | `video.studioMoment` off: the job spec asks for no paths and a result's paths are dropped at ingest |
| Who was where at a moment (`GET /video/matches/:id/moment`) | Our players and the ball at that moment (no opponent or referee path is stored, finding #27; after review only consented, linked players keep a path); shirt numbers; a short name only for a coach-confirmed, consented athlete of our roster (re-checked on every call); the shots' times as quick picks | The coach picks the moment to open | The coach of the fixture's team only (competition's answer); everyone else `not_found` | Not stored (an answer) | Section 6, re-checked now: a withdrawn consent takes the name off at once | as above |
| A new Coach Studio board (`POST /video/matches/:id/moment/board`) | Board tokens: our players by shirt number only (never an athlete id or a name, so nothing on the board depends on a consent that can later be withdrawn; a coach may assign athletes on the board themself), the ball, at their positions on the sport's Studio surface | Coaching: discuss the moment on a board | The team's staff, as any Studio board (Studio's own read rules); not shared with athletes (`sharedWithAthletes` false) | Studio's: archived, never deleted (`services/coaching/studio/AGENTS.md`) | No name or athlete id is copied, so a withdrawal has nothing to remove from the board; a track's positions and number are deleted in video-analysis on withdrawal | as above; created through Studio's `saveStudioBoard` as the coach (Studio's `studio.team.edit` check), audited `video_match.moment_opened` (board id, time, count) |

The coach's own copy of the match plays only in their browser to pick the moment; nothing is
uploaded from that panel. On the phone the coach steps to a time or a shot (the raw video never goes
to the phone).

**"Ask about this match"** (`ai.video.ask`) is a Claude step over the event list and stats, never
frames: it follows the AI agent addendum (`docs/policies/dpia-ai-agent-addendum.md`, row 12).

> **DRAFT amendment 18 Nov 2026, not signed.** As first written this paragraph said the tool is for
> US-region academies only, and the code enforced it. The committed behaviour is now: an academy whose
> data region is the US needs `ai.video.ask` alone; an academy in any other registry region (`uae`,
> `ksa`, `bhr`) needs `ai.video.ask` **and** the operator's exception switch `ai.video.ask.outsideUs`
> (off in every environment, set per academy only after the owner's word and the consent wording in
> `docs/policies/draft-video-ask-consent-wording-2026-11-17.md`); an unknown or unreadable region is
> refused whatever the switch says. The model step runs where the engine pins `inference_geo`
> ("us"); the video, the frames and the data stay stored in the UAE. The video summaries
> (`ai.video.summaries`) have no region rule in code and run under the general exception of
> addendum section 1a; the owner decides whether they should wait for the same switch.

Video storage and processing stay in me-central-1 on our own models.

## 14. Player highlight reels (DRAFT, AI scope wave 2, flag `video.highlights`)

Status: **draft section for the owner and the privacy contact.** Built behind `video.highlights`
(off in development, staging and production) on the local fake clip runner only; the batch clip step
(`workers/video-analysis/worker/clips.py`, ffmpeg via subprocess) refuses to run until this DPIA is
signed. As built: `services/coaching/video-analysis/highlights*.ts`, migration `4_highlights`.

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

## 15. Trial-day assessment from video (DRAFT, AI scope wave 2, flag `video.trialDay`)

Status: **draft section for the owner and the privacy contact.** Built behind `video.trialDay` (off
in development, staging and production) on top of `video.analysis`, on the local fake runner and
fake clip runner only; the batch analysis and clip step refuse to run until this DPIA is signed. As
built: `services/coaching/video-analysis/trial-day*.ts` (migration `5_trial_day`) and
`services/academy/people/trials/trial-video*.ts` (migration `16_trial_video_consent`).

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

## 16. Skills challenges from a phone clip (draft, AI scope wave 2)

Status: **draft for the owner and the privacy contact.** Built behind its own flag,
`video.skillsChallenges` (tenant capability, off in development, staging and production). The scoring
runs only on the local fake (`video.analysis.runner` = `"fake"`) until this section and the rest of
the DPIA are signed; the real worker path (RTMPose + the Apache-2.0 ball detector on our own GPU in
me-central-1) refuses until then. Code: `services/coaching/video-analysis/skills-*.ts`,
`services/platform/files/skill-clip.ts`, `services/coaching/development/skills.ts`,
`workers/video-analysis/worker/skills/`.

**What it does.** A coach sets a challenge for a team from the sport's catalogue (keep-ups, wall
passes in 30 seconds, a cone dribble, bounces in 30 seconds; read through `sport()`). A guardian, for
their own child, or an adult athlete, for themselves, films one attempt of up to 60 seconds on the
phone (the app's camera or a picked clip). The clip goes to private storage in the UAE. A batch job
finds the one player's body keypoints (RTMPose, COCO-17 points: nose, shoulders, hips, knees, ankles)
and the ball in each sampled frame, counts touches, bounces or wall passes, or times the run line to
line, and returns the number with a confidence and the reasons for doubt. A confident result counts at
once; an uncertain one waits for the coach, who accepts or rejects it. Counted results go on the
athlete's progress (a `skills.<kind>` metric reading) and the team leaderboard.

| Item | Answer |
| --- | --- |
| Data | The clip (raw video of the player, possibly a parent's voice and a home background; the sound is never decoded or measured: the worker turns the clip into still frames with `-an`, `worker/skills/sources.py` `skills_decode_command`. The stored raw clip keeps whatever sound the phone recorded until it is purged; making it soundless at capture or on upload is an open owner item); derived per attempt: the count or time, confidence, doubt flags (`ball_lost`, `no_person`, `several_people`, `too_long`, `not_finished`), how many moments were counted, duration, GPU seconds and credits; the challenge (team, kind, a coach's note) |
| Never | Face recognition, face crops, embeddings or photos; keypoints or frames stored after the job (keypoints live only inside the job); audio analysis; any model or provider outside our own stack; Claude or any other LLM (no Claude step in this feature); Roboflow or any third party; analytics events or notifications carrying a child's name or result |
| Purpose | A fun, measurable skill practice at home, with the child's own progress and a team leaderboard |
| Lawful basis / consent | Its own opt-in consent kind, **`skills_challenges`** (texts part B10; with the `video` consent for a child; an adult decides for themselves), checked when an attempt starts, before it is scored, before a coach accepts it, and on every read of the leaderboard, attempts and counts. The field-camera `video_analysis` consent does not cover it: its text (B1, B3) says cameras at the field, no sound and never a score or rank, while a skills clip is filmed at home on a phone, may carry sound, and is ranked. B10 names all three (decision 3 below, changed 2026-11-13 after the safety review). A first name on a leaderboard other families see needs the academy's "show names" setting **and** a new opt-in consent kind, **`leaderboard_name`** ("Name on skills leaderboards", decided by a guardian per child or an adult for themselves) |
| Who sees what | **Coaches** of the team (`development.tests.record` on it) and academy staff above it: every attempt and the leaderboard with full names. **Families** (a guardian; an adult athlete): their own child's attempts and rank; every other row is rank and score only, with a first name only when the academy shows names and that child has `leaderboard_name` — never another child's id or last name. **Under-18 athletes** with their own login: nothing directly (through the guardian), as for match video |
| Retention | Raw clip: deleted after the academy's setting `skills.clips.retentionDays` (1–30, default 30) counted from scoring, by the `skills-clip-retention` cron; an abandoned upload goes 30 days after it started. Results: kept with the athlete's development record (the academy's retention). Deleting an attempt removes its clip, result and progress reading. A `video_analysis` (or a child's `video`) withdrawal deletes the athlete's attempts, clips and skills readings |
| Storage and region | The private `care-files` bucket (the `skill_clip` slot, parts behind single-use signed URLs, never downloadable — not even by the recorder); GPU processing on our own open models in me-central-1. No video or result leaves the UAE |
| Cost | Each attempt's GPU seconds are metered into AI credits (`ai.meterExternal`, ref = the attempt). Under the new pricing each attempt also counts as one short video against the Video Analytics allowance: the hook is `services/coaching/video-analysis/skills-allowance.ts`, a no-op until the allowances pool lands |
| Licences | RTMPose (Apache-2.0) via rtmlib / onnxruntime (Apache-2.0 / MIT), the ball detector from ADR 0042 (RF-DETR, Apache-2.0), ffmpeg by subprocess. Never Ultralytics / YOLO (AGPL-3.0). Weights live under `~/.cache/academorix/`, never in the repository |

**Risks and mitigations.** A sibling or parent in the background: one-player counting, the
`several_people` flag sends the attempt to the coach, nobody else is identified, the clip is never
shown to other families and is deleted on schedule. A child compared with teammates: anonymous ranks by
default, names only with two opt-ins, the coach can reject or delete an attempt, a family can delete
their own. A wrong count: the confidence threshold (0.7) and the doubt flags route uncertain results to
the coach; the family sees "Coach checking" rather than a number that counts.

**Open decisions for the owner** (work started on the bracketed default).

1. Show names on leaderboards by default [off; anonymous ranks].
2. Raw clip retention after scoring [30 days, the academy may set fewer].
3. Reuse `video_analysis` consent for recording at home [no, since 2026-11-13: its own
   `skills_challenges` consent (texts B10), with `video` for a child, because B1 / B3 promise no
   sound and no rank].
4. Under-18 athletes recording or viewing their own results directly [no, through the guardian].
5. Which challenges ship per sport [football: juggling, wall passes in 30 s, cone dribble;
   basketball / handball: bounces, wall passes, cone dribble; volleyball, tennis, padel: keep-ups].
6. Whether a short video from a skills attempt costs the same allowance unit as a match clip [one
   short video per attempt].

## 17. Consolidated register for reviewers (26 Nov 2026, ACA-866)

This section is written from the code on `development` (`services/coaching/video-analysis`, its
`AGENTS.md` PII table, `services/platform/files`, `workers/video-analysis`, `infra/video-analysis`,
ADR 0041, 0042 and 0045, `docs/runbooks/video-worker.md`, `packages/academorix/api/src/flags.ts`) and
the root `AGENTS.md` PII table. It replaces nothing above; it is the one place a reviewer can read
the processing as it is built.

### 17.1 State as built

| Item | As built (26 Nov 2026) |
| --- | --- |
| Feature flags | `video.analysis`, `video.analysis.calibration`, `video.analysis.playerStats`, `video.studioMoment`, `video.highlights`, `video.trialDay`, `video.skillsChallenges`, `ai.video.summaries`, `ai.video.ask`: **on in staging only, off in production** (`onInStagingOnly`). Sections 12 to 16 say "off in development, staging and production": that was true when written; staging now runs them on the fake runner with invented data. `ai.video.allowance` (metering only, no child data) is on from launch, not off as section 10a says |
| Runner | `video.analysis.runner` is `"fake"` everywhere: a fixed fixture result, no frame is decoded, no GPU runs. `"rfdetr"` runs only on a developer machine (refused on every cloud). `"batch"` (AWS Batch, ADR 0045) is refused unless the environment has its GPU stack, the callback secret, an AWS runtime identity and a registered Video Analytics allowance; switching to it is an operator step after this assessment and ADR 0042 are signed |
| Clip and skills runners | Only `LocalFakeClipRunner` and the fake skills runner run. `BatchClipRunner` and `BatchSkillRunner` refuse until this assessment is signed (sections 14 and 16) |
| Real academy footage | None processed anywhere. The RF-DETR weights were trained on adult professional broadcast footage (ADR 0042); the developer check used one openly licensed adult clip, kept off the repository |
| Not built yet | The safeguarding hold on raw video (section 8, decision 13); live ingest from cameras (5b) and any camera partner; the opponent-club line in match invitations (decision 14); Footbar fusion (step 11); `video.raw.view` for owners and admins (raw video is today never downloadable by anyone, which is stricter than decision 11) |

### 17.2 Data flow

```
 Coach's device                UAE (me-central-1)                         GPU region (me-central-1; eu-west-1 fallback)
 ──────────────                ──────────────────                         ─────────────────────────────────────────────
 1 upload (parts,  ──signed──▶ platform/files: private bucket,
   single-use URLs)            slot match_video / skill_clip /
                               trial session video (object key only)
                                       │
                    video-analysis ────┤ 2 job: consent + allowance + budget checked
                    (Postgres, RLS)    │   spec = pitch, thresholds, calibration in metres,
                                       │   our squad's shirt numbers (no id, no name, no URL)
                                       │
                                       └─ 3 presigned GET (1 h) ───────────▶ 4 worker: video on an encrypted
                                                                                 temp volume, frames in memory,
                                                                                 detect, track, team, OCR number
                    5 strict result ◀── presigned PUT (15 min) ─────────────── result.json only; temp dir deleted
                      (VideoResultV1:                                            at job end, success or failure;
                       numbers + ids only;                                       logs: step names + error codes, 30 d
                       extra field = refused)
                                       │
                    6 coach confirms identity (consented athletes only)
                    7 coach approves  ──▶ development readings (≥ 0.7 confidence, consented)
                                       ──▶ family reads (own child only)
                                       ──▶ Studio board (shirt numbers only)
                                       ──▶ reels / trial clips (blurred, coach-approved, 5-min links)
                    8 optional text step: numbers and events only ──▶ platform/ai gate ──▶ Claude API (US)
                      (ai.video.summaries / ai.video.ask; child's AI consent; never a frame)
```

What crosses a border: in the batch design, only the processing of one job's video when the GPU
stack runs in eu-west-1 (none when it runs in me-central-1, the ADR 0045 default), and the text step
to the AI provider (numbers and events, never an image). Nothing is stored outside the UAE apart from
the worker's CloudWatch log lines (step names and error codes, no personal data) and the model
weights (not personal data) in the GPU region.

### 17.3 Data inventory and retention (one table)

| Data | Where | Retention as built | Deleted early when |
| --- | --- | --- | --- |
| Raw match video | `platform/files` `match_video` slot, private bucket, UAE | 30 days after upload (`video-raw-retention` cron); an upload never completed: 30 days after its parts started; a replaced pending upload: at once | the match is deleted; the academy is erased |
| Worker copy, frames, spec, result on the worker | worker temp directory (GPU region) | the life of the job; the poll's sweep deletes job outputs again 20 minutes after the last upload URL expired | job ends (success, failure, timeout, spot reclaim: SIGTERM handler; a killed container is removed after 1 minute) |
| Squad snapshot of a batch job (athlete ids + shirt numbers) | `video_jobs.roster_snapshot`, UAE | until the job settles | job settles |
| Track identities, metrics, heat maps, events, sampled positions | video-analysis tables, UAE, RLS ENABLE + FORCE | the academy's retention for performance data | the linked (or suggested) athlete's `video` / `video_analysis` withdrawal (unlink, delete metrics, heat maps and paths, clear shirt number); match deleted; athlete erasure; academy erasure |
| Approved readings | `services/coaching/development` | with the athlete's development record | consent withdrawal (development forgets video readings); erasure |
| Venue calibrations | `video_venue_calibrations` | until re-marked or the academy is closed | academy erasure |
| Highlight reels and clips | `video_highlight_*`, `highlight_clip` / `highlight_reel` slots | season end (or a year after kick-off) | rejection (files at once); withdrawal by anyone featured or visible; match deleted |
| Trial-day video, tracks, metrics, clips | `video_trial_*`, `trial_clip` slots | raw video 30 days; clips and stats: trial closed without joining + the academy's setting (default 30, 1 to 90); undecided: 90 days + setting; joined: a year | consent refused or withdrawn (at once) |
| Skills clips | `skill_clip` slot | `skills.clips.retentionDays` after scoring (1 to 30, default 30) | attempt deleted; `skills_challenges` or a child's `video` withdrawal |
| Skills results | `skill_attempts`, development `skills.*` readings | with the development record | as above |
| AI text about a match | `ai_drafts` | 90 days (unapproved drafts) | the child's AI consent withdrawn |
| Allowance and GPU metering | `ai_video_usage`, `video_jobs` GPU seconds | 13 months (`retention.ai.usageMonths`) | academy erasure |
| Worker logs | CloudWatch `/academorix/video-worker/<env>`, GPU region | 30 days | — (no personal data in them) |
| Audit | audit service | the audit log's retention | — (ids, counts, status words only) |

### 17.4 No face recognition: where the code enforces it

The rule (section 4) is not configurable. It holds at each layer:

1. **The models.** The worker runs an object detector (RF-DETR, Apache-2.0), a tracker (ByteTrack),
   kit-colour clustering and a number reader (PaddleOCR), and for skills only body keypoints
   (RTMPose). No face detector, face embedding or re-identification model is called or downloaded
   (`workers/video-analysis/requirements-*.txt`). Ultralytics / YOLO (AGPL) is excluded (ADR 0042).
2. **The result contract.** `VideoResultV1` and `SkillResultV1` are strict schemas: track ids,
   positions, numbers, confidences. A result carrying any extra field is refused (`invalid_result`)
   and nothing of it is stored.
3. **The database.** No column holds an image, frame, crop or embedding; `migrations.test.ts` checks
   the columns.
4. **Identity.** A track becomes a person only when a coach confirms "track 12 is number 7 is this
   athlete", and only for an athlete with the video consents. Nothing automatic links a body to a
   name.
5. **Blur.** Reels and trial clips blur by the tracked body box, never by finding a face; a result
   that left anyone visible who was not on the keep list is refused whole (`checkHighlightResult`,
   mirrored in the worker).
6. **What leaves.** The worker never receives an athlete id, a name or a reusable URL; the AI
   provider never receives a frame.

### 17.5 Processors and locations

| Processor | Role | Location | Personal data it handles | Status |
| --- | --- | --- | --- | --- |
| Amazon Web Services (S3, via `platform/files`) | Raw video, clips, reels | UAE, me-central-1 | Images of children, staff, opponents | Existing processor; private bucket, encryption at rest, TLS only, signed URLs only |
| Amazon Web Services (RDS / Postgres for the backend) | Structured video data | UAE, with the backend | Track ids, numbers, links to athletes | Existing processor |
| Amazon Web Services (AWS Batch, EC2 GPU, ECR, CloudWatch) | Transient analysis | me-central-1 (ADR 0045 default); eu-west-1 only as a stack-parameter fallback | Images of children for the life of a job | **Not live.** Add the GPU region row to `docs/policies/sub-processors.md` and DPA Annex C before `"batch"` goes on |
| Anthropic (Claude API) | Text summaries and "Ask about this match" | United States (`inference_geo: "us"`) | Numbers, events, a consented child's first name | Covered by the AI addendum and its sign pack (parts A, B, D); never a frame |
| Amazon Bedrock (Z.ai GLM-5) | Text summaries only while `ai.provider.bedrock` is on | eu-north-1 | As above | Covered by the AI sign pack part D |
| Camera partner, live ingest service | 5b / 5c | — | — | **Not chosen.** Needs this assessment updated and re-signed |
| Roboflow, Ultralytics or any model vendor | — | — | none | Not used: no academy footage is sent to a third party; weights are trained by us on adult public footage |

### 17.6 Risks added by the wave 2 build

The risk table of section 10 stands. These follow from sections 12 to 16:

| # | Risk | Likelihood | Impact | Mitigation as built |
| --- | --- | --- | --- | --- |
| 18 | A highlight reel or trial clip shows a child without consent | Low | High | Fail-closed keep list; everyone else blurred; result refused whole if anyone extra is visible; consent re-checked at approval and every play; withdrawal deletes every reel the child is in |
| 19 | A trialist (not a member) is measured without a valid consent | Low | High | Consent recorded on the trial registration against the current text version only; reviewer-only access; at once deletion on refusal or withdrawal; short retention |
| 20 | Skills leaderboard exposes a child to other families | Medium | Medium | Anonymous ranks by default; a first name only with the academy setting and the child's `leaderboard_name` consent; coach can delete attempts |
| 21 | A skills clip carries a parent's voice or a home background | Medium | Low | Sound never decoded (`-an`); clip never shown to other families, never downloadable, deleted on schedule; the consent text names it. Residual: the stored clip keeps its sound until purged (open owner item) |
| 22 | The worker in another region is given power to read video beyond its job | Low | High | Presigned URLs per job (GET 1 h, PUT 15 min); no bucket credentials; enrol token signs `start` once; no video-reading key in the Batch environment |
| 23 | A Studio board keeps a child's identity after withdrawal | Low | Low | Boards carry shirt numbers only, never an athlete id or a name |
| 24 | Staging data mistaken for real footage | Low | Medium | Staging runs only the fake runner on invented data; `"batch"` refused without the GPU stack and allowance |

### 17.7 Gaps a reviewer should know about (to close before production)

1. The safeguarding hold (risk 16) is not built: today raw video is deleted at 30 days with no way
   for the DSL to keep it. Build it, or record the DSL's acceptance, before any production footage.
2. The GPU region's sub-processor row and DPA Annex C entry are not yet written.
3. The detector's accuracy on youth football is unmeasured (section 12); the consented evaluation set
   and per-group targets (risk 12) come before any academy use of a real runner.
4. Making a skills clip soundless at capture or on upload (risk 21).
5. Sections 12 to 16 and 10a still say "off everywhere"; 17.1 is the current state.

### 17.8 Residual risk

With the controls above, the CTO's assessment is that the residual risk is **medium** and acceptable
for coaching use **once the gaps in 17.7 (items 1 to 3) are closed**: the processing is systematic
recording of children, which cannot be made low risk, but identity is human-confirmed, nothing
biometric is made, storage stays in the UAE, outputs are numbers shown only to the child's own
family and coaches, and every output path fails closed on consent. Prior consultation with a
supervisory authority is not expected to be required if counsel agrees the residual risk is not
high; counsel is asked to confirm (section 18).

## 18. Sign-off

Counsel and the privacy contact review this assessment as part E of the AI sign pack
(`docs/reviews/ai-sign-pack-2026-11-26/README.md`, ACA-1419). The owner signs there; that signature is
the sign-off of this file, and a copy of the result is recorded below. Nothing here goes live before it.

**Checklist for the reviewer**

- [ ] Section 17 read first; sections 1 to 16 as background.
- [ ] The DPIA requirement for systematic monitoring of children is met (description, necessity and
      proportionality, risks, measures).
- [ ] The consent design is adequate: `video` + `video_analysis` (guardian for a minor, the athlete
      from 18); `skills_challenges` and `leaderboard_name` for skills; the trial registration consent
      (`trial-video-v1`) for trialists.
- [ ] Transient processing outside the UAE (17.2, 17.5) is acceptable as designed.
- [ ] Retention periods (17.3) are acceptable.
- [ ] Residual risk (17.8) and whether prior consultation is needed.
- [ ] Gaps in 17.7 accepted as pre-production conditions.

**Counsel review**

| | |
| --- | --- |
| Reviewer and firm | |
| Date | |
| Result (approved / approved with changes / not approved) | |
| Prior consultation needed (yes / no) | |
| Changes required | |

**Privacy contact (DPO)**

| | |
| --- | --- |
| Name | |
| Date | |
| Result | |
| Comments | |

**Owner signature**

| | |
| --- | --- |
| Owner | |
| Signature | |
| Date | |
| Sections approved (1 to 17, or a list) | |
| Conditions or changes | |

**Not covered by any signature here** (each needs this assessment updated and re-signed): a camera
partner or live ingest service, keyframes to any vision model, training on academy footage, and a
GPU region other than me-central-1 or eu-west-1.
