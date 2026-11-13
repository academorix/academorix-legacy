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

## 12. Skills challenges from a phone clip (draft, AI scope wave 2)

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
| Data | The clip (raw video of the player, possibly a parent's voice and a home background); derived per attempt: the count or time, confidence, doubt flags (`ball_lost`, `no_person`, `several_people`, `too_long`, `not_finished`), how many moments were counted, duration, GPU seconds and credits; the challenge (team, kind, a coach's note) |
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
