# Video review: the design-first plan (ACA-2828, 2026-12-01)

The owner asked on 29 Nov 2026: "can we make VAR?". The answer is a video review for academy matches and
tournaments, in three steps, built on the cameras, the venue recorder, pitch marking and tracking. This page is the
plan before any design or build. **Nothing is built.** The boards come first (`apps/academorix/docs/src/internal/standards/ui.md`,
"Redesigns: design first"), then the privacy documents, then step 1.

It lives in Vision and is used by Competitions (the academy's own tournaments). The PII row is in the root
`AGENTS.md` ("Video review").

## The name

- **Never "VAR"** in the product, and never "Video Assistant Referee". VAR is a referee role and protocol in the
  IFAB Laws of the Game; a competition may use it only with FIFA's written permission, and its technology is
  certified by FIFA. Using the word suggests that status.
- **Never "official" or "certified"**, and never "approved", "FIFA", "IFAB", "goal-line technology",
  "semi-automated offside", "accurate to the centimetre", or that a decision is final or replaces a referee.
- **The words come from `terminology()`.** `Terminology` in `packages/academorix/domain/src/core/sports/sports.ts`
  has eight words today. Step 1 adds `review` and `reviews` to every sport, so a screen says what the sport says.
  Starting proposals from the research, for the sports registry to decide: football "Video review", basketball
  "Replay review", tennis "Line check", volleyball "Challenge", handball "Video proof". No screen hard-codes a word,
  and there is no `if (sport === "football")`.
- The product line's working name is "Replay review" under Vision. It needs a trademark search and counsel before
  it is used anywhere.
- The person who reviews is the "reviewer" on screen. Where a match has a referee, the referee decides; the screen
  only shows video.

## The three steps

| Step | What | Built on |
| --- | --- | --- |
| 1. Instant review (first) | At a pitch-side review screen, the reviewer replays the last 30 seconds from every camera of that pitch: slow motion, frame by frame, side by side, zoom, and drawing on the frame (line, arrow, circle). They log the decision with its clip. The log is audited and attached to the match | The venue recorder and its ring buffer (ACA-2832), the consent gate, the clip cutter and blur rules, the offline match log, the Studio drawing tools |
| 2. Offside line | A line drawn in the right perspective from each camera's pitch marking, on a still frame the reviewer picks, with its error band shown and the words "guidance, not a decision". Later, tracking suggests the last defender | Pitch calibration (football has 13 landmarks; other sports the 7 base ones), tracking |
| 3. Goal line and near-automatic offside | Needs faster, calibrated multi-camera rigs. A hardware tier later, never in the pilot. If the owner wants it, only through a supplier with a certified system, and we only record their result | Nothing we have today |

Step 1 follows FIFA's Football Video Support model for youth tournaments, as the research recommends: the coach asks
for a review (two per match, kept when the decision changes), the reviewer watches the replay at a pitch-side
screen, one replay operator, no special cameras. It covers goals, penalties, red cards and mistaken identity, and
the same idea works for other sports' calls. Each competition sets whether challenges are on and how many.

## Step 1 in more detail

- **Playback runs from the venue recorder**, so it works when the venue's internet is down. The review screen talks
  to the box on the venue network only; it never streams through the cloud (cloud HLS is 10 to 30 seconds behind and
  needs the internet).
- **The ring buffer keeps the last minutes by itself** (for example 15 minutes). A moment is kept only when the
  reviewer saves it.
- **The decision log is offline first**, like the match log (`packages/academorix/domain/src/core/match/offline-queue.ts`):
  decisions and saved clips queue on the device, sync with an idempotency key when the internet is back, and the
  screen says "Offline: saved here, will sync" and never hides it. Time comes from the venue's own clock with a sync
  mark at kick-off.
- **Saved clips** reuse the clip cutter and blur rules (`packages/academorix/domain/src/core/video/highlights.ts`).
  No audio.
- **The review screen** is a small separate app on a tablet or laptop on the venue network (served by the box, or the
  desktop app), with a short-lived, role-limited session, because the console is online only.
- **Families** see the decision word on the match ("Goal stands after review"), never the footage.

## Consent and who sees a review

- **The camera stops if any checked-in child lacks a filming consent.** This is the existing gate (`recordingGate`
  in `packages/academorix/domain/src/core/facilities/cameras.ts`): recording arms only while every checked-in
  athlete has a current filming consent, on the server, failing closed. If a consent goes mid-match the recorder
  stops, the review screen says so, and the part without consent is deleted. A fixed camera cannot avoid one
  child, so the gate covers the whole recording.
- **Children from other academies at a tournament** are not in our consent records. Nothing arms for such a match
  until counsel has answered and the organiser's consent for the event (who, when, which text) is recorded, with
  signs at the venue. This is the main legal question.
- **Who sees it:** staff and the match's officials only. During the match, the reviewer on duty and the two teams'
  coaches; afterwards, staff with a new, narrow review permission (restricted, never through `*`, limited to the
  event, no export outside the review screen). Never families, athletes, the public, a notification, analytics, a
  support session or a shared link.
- **Audit:** every view and every decision. The log carries staff names, ids and decision words; never a child's name
  in a title or preview.
- **Keeping:** saved clips follow the 30-day raw-video rule unless the DPIA sets another; the box keeps nothing older
  than its buffer window.
- **Switches:** a proposed `video.review` switch, off in every environment, on top of the cameras switches
  (`venue.cameras.available`, `venue.cameras`).

## Before building

1. **Boards, on the Vision canvas** (Mac design lane), drawn with the Vision analytics boards, Paper and Night,
   English and Arabic: the review screen (replay, angles, frame step, drawing, decide), the decision log and who sees
   it, the family's view of a decision, the "camera stopped: consent missing" and "offline" states, and the step 2
   offside line with its error band.
2. **Privacy and legal:** a review section in the venue recorder DPIA addendum
   (`apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md`); counsel on other
   academies' children and on the name; the organiser and national association confirm that a non-official replay
   aid is allowed in that competition. In a federation-sanctioned match, decisions follow that federation's rules.
3. **The `review` words** in `terminology()` for every sport.
4. **The venue recorder serves its buffer** on the venue network (its README lists this as later work for ACA-2828).
5. **The Vision pilot runs on the real pipeline** first.

Rough size from the research (an estimate for ordering, not a plan): step 1 about 10 to 14 engineer-weeks plus a
2-week field pilot and a hardware order; step 2 about 4 to 6 weeks for a manual line, and only after the
calibration error is measured on a labelled set.

## What exists on development (1 Dec 2026)

The research below was written on 29 Nov, when no venue recorder existed. Since then:

| Piece | Where | What it gives step 1 |
| --- | --- | --- |
| Venue recorder (ACA-2832) | `workers/venue-recorder`, `services/venue/facilities` | The box, its RTSP cameras, an encrypted ring buffer, offline catch-up; serving the buffer to a review screen is not built |
| Consent gate and arm leases | `packages/academorix/domain/src/core/facilities/cameras.ts` (`recordingGate`) | The automatic stop, already on the server |
| Coach live view (ACA-2833) | `services/venue/facilities`, ADR 0081 | A coaches-only view pattern on the venue network |
| Clip cutter and blur | `packages/academorix/domain/src/core/video/highlights.ts` | Saving a reviewed moment |
| Offline match log | `packages/academorix/domain/src/core/match/offline-queue.ts` | The decision log pattern |
| Drawing tools | `packages/academorix/domain/src/core/studio/drawing.ts` | Shapes to reuse on a frame |

Still missing: a review role or permission (none exists in IAM or Competitions), the `review` terminology word, a
review screen, and tracking fine enough for step 2 (the ball is seen about one frame in seven on the sample).

## Sources

- The Vision analytics research, 29 Nov 2026, section H ("Can we make VAR?"): H1 what exists, H2 the three tiers,
  H3 latency and offline, H4 other sports and words, H5 consent and who sees a review, H6 the name and what never
  to claim, H7 order and size. It is kept outside this repository (the Vision analytics work folder); its summary is
  the 29 Nov comment on ACA-2828.
- `apps/academorix/docs/src/internal/policies/dpia-video-analysis.md` and its venue recorder addendum.
- `workers/venue-recorder/README.md`.
- FIFA: "What is Football Video Support", the Quality Programme for VAR, and the VAR implementation programme.
