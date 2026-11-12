# Academorix AI — full scope (2026-11-11)

One place for every AI idea agreed with the owner in the backlog-3 session: the Sidekick (assistant),
AI across every app and persona, the AI look, credits, AI driving the interface, AI on Live Boards, and
the future video and performance phase. It is the scope, not a build order for one sprint.

- Preview of the look and the key screens (private canvas, owner): https://claude.ai/artifact/95iixBWoDpCAcAQmaZwq5w
- Detailed design of phases 1–3: `docs/plans/ai-assistant-phases-2026-11-11.md` (written by the running workflow).
- Engine decisions: `docs/AI.md`, `docs/adr/0007-ai-engine.md`.

## Status

| Phase | What | State |
| --- | --- | --- |
| 0 | Engine, kill switch, notice, per-child consent, US inference, provider switch | built on `backlog/ai-phase0` |
| 1 | Tool-calling agent, approvals, `ask_user`, reply blocks, Stop / Regenerate / feedback, saved conversations | building (workflow `ai-assistant-phases`) |
| 2 | Help-docs answers, model routing + caching, scheduled workflows, eval sets | building (same workflow) |
| 3 | Web search (no-record turns only), brand import backend, Studio board proposals | building (same workflow) |
| 4 | AI look + `AiAction`, hints, credits, AI drives the UI, AI on Live Boards, persona additions | next workflow |
| 5 | Video and performance intelligence | scoped here, not built |

## 1. Rules that hold in every phase

1. The server decides what AI may see and do, from the caller's session and permissions. The
   client never sends a persona, tenant or scope.
2. Never sent to a model: safeguarding records, medical records, message text, a child without a
   current guardian "yes" for AI, a minor outside the minors rules.
3. AI drafts and suggests; people decide. Every write goes through a server-built preview and the
   person's press (single-use token, idempotency, audit by ids and counts).
4. Untrusted content (web pages, video OCR text, anything a third party wrote) never shares a turn
   with write tools or record data.
5. Numbers shown in AI replies come from tools (integer minor units for money), never from model text.
6. Claude API, inference in the United States (owner decision), not used for training. A new
   sub-processor needs a DPIA row and the owner's sign-off before it is live.
7. Visuals use the brand (lime, the slanted speed bars, brand motion); see section 3.
8. Every AI action is metered in credits and visible to the person who used it.

## 2. Surfaces and personas

| Who | Today | Phase 1–3 | Phase 4 | Phase 5 (video) |
| --- | --- | --- | --- | --- |
| Coach (mobile + console) | brief, player summary, session notes, assessment wording, Studio | tools + `ask_user` + blocks, Studio proposals | session plan from goals, guardian note after missed sessions (approval), match report draft, dictation, AI cursor on boards | match summary, plan vs actual, player clips, sprint / foot / workload reports |
| Parent (mobile) | week summary, billing explained + pay | blocks, approvals for booking / rescheduling | "what do I need to do?" with actions, progress in plain words in their language, hints | own child's match summary and clips |
| Athlete 18+ | progress, drills | blocks | goal check-ins, next-session prep | own performance and clips |
| Athlete under 18 | none | none | none (minors rules; owner decision to revisit) | via guardian only |
| Owner / admin (console) | chat, profile, register | tools + blocks, help docs | trends as plain facts (never a score of a child), report write-ups, usage + credits admin | academy-level performance trends |
| Finance / front desk | billing chat | blocks | overdue explained, reminder drafts (approval), unusual invoices | — |
| Medical / safeguarding staff | none | none | none, stated in the product | none |
| Operator (Figentra) | none | — | ticket triage, academy health from roll-ups (counts) | pipeline health, cost per academy |
| Public website | none | — | help chat over public docs only | — |

## 3. The AI look (brand first)

- **Mark:** the brand's three slanted speed bars (illustration lean, skewX −10), replacing stock sparkles.
  Static at rest; the bars sprint one after another while AI works (`--motion-sprint`, `--ease-burst`,
  80 ms stagger). Mirrored in RTL.
- **Colour:** Volt on Night; the readable `--brand-mark` (grass-volt) on Paper (Volt is never a line on
  light). The AI mark stays Academorix lime inside an academy, like the logo.
- **`AiAction`:** a thin edge with one slanted highlight sweep on first appearance and on hover / focus,
  then a still edge after the person has used it; still always under reduced motion. Never a filled
  button: it sits beside the one Volt action. Label = mark + "AI".
- **Order of work:** `@academorix/brand` (mark SVGs, tokens, motion) → `docs/standards/ui.md` (pattern,
  contrast pairs in the status-contrast test) → one wrapper each in console and mobile.

## 4. The Sidekick experience (like the Claude apps)

- Panel (console sheet, mobile sheet), conversation list, "+ new chat", title menu, rename / delete.
- Live steps while it works ("Worked for 6s", expandable), then the checked answer.
- Reply blocks from a fixed catalogue: text (markdown), KPI, trend, record list (deep links), timeline,
  action card, source links. Console on HeroUI Pro, mobile on HeroUI Native / Native Pro.
- `ask_user`: one question, single / multiple / yes-no / short text, 2–6 options, at most 2 per turn;
  record options built and re-checked by the server; never an approval.
- Approval card: the server's exact preview, Approve / Edit / Cancel.
- Stop, Regenerate, Copy, thumbs up / down, "wrong" report → operator feedback review.
- Credits under every reply ("4 credits · 409 of 1,000 left this month").
- Composer: free-text guard line; dictation on mobile (on-device speech to text, text only is sent).
- Preferences the person sets: tone, length, language. Never inferred.

## 5. Hints ("AI can do this for you")

- A service that creates a notification or task may attach `ai: { capability, recordRef }` when the
  task maps to an AI capability the server allows for that person.
- Shown as a small "Let AI draft this" link with the AI edge. Opens the Sidekick prefilled; the result is a
  draft or an approval card, never an automatic action.
- Frequency per person and hint kind (kept in user settings, so it follows them): at most 3 showings
  unused; stops after "Don't suggest this" or after 2 uses; at most 1 per screen and 3 per day.
- Never on safeguarding, medical or emergency items; never in push text (in-app only).
- Analytics: shown / used / dismissed, catalogued, no personal data.

## 6. AI drives the interface (client UI tools)

The page registers the UI actions it supports; the agent can call only those, and the browser / app
runs them with the person's own session. The server never treats a client tool result as permission.

| Tier | Actions | Behaviour |
| --- | --- | --- |
| Automatic | navigate to a named route, open / close a drawer or sheet, open a record, set a list filter or search, scroll to and spotlight an element ("show me where"), open a create flow prefilled (not submitted) | runs, logged in the reply |
| Automatic with Undo | light / dark / system mode, theme density, sidebar state | runs, Undo in the reply |
| Ask first (yes / no) | interface language, switching academy or scope, signing in to another device flow | `ask_user` yes / no |
| Never | submitting a form, paying, deleting, changing permissions, settings that affect other people | AI points to the control ("Press here"); the person presses |

- Routes and drawers are a typed registry (route ids, drawer kinds), not free URLs.
- Mobile: expo-router routes, sheets, the same registry ids.
- Accessibility: every AI-driven change is announced to screen readers; focus moves predictably.

## 7. AI on Live Boards (presence and cursors)

Builds on `services/platform/presence` (content-free presence events) and `services/coaching/studio-sync`
(Yjs Live Boards).

- Academorix AI joins a room as a participant "Academorix AI for <member>", admitted only through the
  member's own read check. Its cursor and avatar use the AI mark and lime; people keep their colours.
- AI writes to its own draft layer (separate from the shared document) so it never fights a person for
  an element. "Keep" merges the chosen drafts through the normal versioned write.
- If a person changes something AI's draft touched, the draft is marked "changed by <name>, check
  again" instead of overwriting.
- Avatars stack in the header: everyone on the board plus AI while it works; Stop ends AI's session.
- Presence events stay content-free (no record fields), as the presence service requires.

## 8. Credits and usage

- **Ledger:** every metered step writes credits used (integer) per tenant, member, capability, model and
  conversation. Built on the existing usage metering (`ai_usage_monthly`, usage fold).
- **Conversion:** credits computed server-side from tokens × model price (+ web search and future video
  minutes), so routing to a smaller model costs fewer credits. Proposed: 1 credit ≈ US$0.01 of provider
  cost at list price including the US inference premium; shown only as credits.
- **Allowance:** monthly credits per academy included in the plan (operator-set; proposed default 1,000),
  optional per-member monthly cap set by owners (proposed default 150), reset on the 1st.
- **Alerts:** owners notified at 80% and 100%; at 100% AI pauses with a clear message until the reset
  or until credits are added.
- **Where it shows:** under every reply; "My usage" (person) and "Academy" (owners: by feature, by
  member, limits); operator view of credits and provider cost per academy.
- **Top-ups:** a later commerce product (money in minor units); pricing is an owner decision.

## 9. Phase 5 — video and performance intelligence (scope, not built)

Goal: from cameras at the field, give each athlete measured performance, give parents a match summary
for their own child, give coaches match reports and "plan versus how we played", and fuse with
wearables (Footbar today, heart rate and other IoT later).

### Pipeline

| Stage | Recommendation | Notes |
| --- | --- | --- |
| Capture | fixed wide camera(s) per pitch; a phone on a tripod for small academies | camera partner choice is open |
| Ingest | SRT / RTMP to a managed video service (AWS Kinesis Video Streams or IVS); upload of a recorded match for phase 5a | reuse spec 055's video provider decision where it fits |
| Storage | private object storage, signed URLs only; video kept in the UAE region (AWS me-central-1) | owner decision; raw video retention short (proposed 30 days) |
| Frames | sample frames (5–10 fps for analysis, full rate for clips) with ffmpeg on a GPU batch worker | AWS Batch or SageMaker async endpoints; edge (Jetson) later for live |
| Detection | object detector for players, ball, referees, goals | **YOLO licence:** Ultralytics YOLO is AGPL-3.0 (needs an enterprise licence for a closed SaaS). Apache-licensed options: RT-DETR, RF-DETR, YOLOX. Decide before building |
| Tracking | multi-object tracking (ByteTrack / BoT-SORT) across frames | keeps a track id per player |
| Identity | team by kit colour clustering; jersey number by OCR (e.g. PaddleOCR); the coach confirms who is who | **no face recognition** (biometric data of children) |
| Pitch | pitch keypoints → homography to map pixels to metres | needed for distance, speed, heatmaps |
| Body | pose estimation (e.g. RTMPose) for kicking foot, body orientation | left / right foot is experimental; shown with confidence |
| Events | passes, shots, sprints, possession, pressing from tracks + ball | rules first, learned models later |
| Fusion | merge with wearables (Footbar distance / sprints / speed; heart rate later) on time | `services/coaching/wearables` already holds Footbar data |
| Store | structured events and per-player time series (Postgres; TimescaleDB if volume needs) | no raw frames in the database |
| Language | the existing engine writes summaries from the structured stats with tools; Claude vision only on a few keyframes when needed and consented | per persona: parent (own child), coach (team), athlete 18+ (self) |
| Plan vs actual | compare Studio plan (drills, formations, zones) with tracked positions and events | output as blocks and on the board |

### Do we need LangChain / LangGraph, a graph database, vectors, OCR?

- **LangChain / LangGraph: no.** The video side is a deterministic pipeline (queue → GPU jobs → events);
  the language side already has its own agent loop (AI SDK) with our safety rules. A framework would add
  a second, unaudited path.
- **Knowledge graph: no.** Players, teams, sessions and events are already relational.
- **Vectors: maybe, later.** Clip embeddings (pgvector) for "show me all of Omar's sprints" style search,
  only over consented clips. Structured event queries come first.
- **OCR: yes,** for jersey numbers and scoreboards.
- **Detection + tracking + pose: yes,** as above, with the licence decision.

### Privacy and safety (highest risk in the product)

- New DPIA for video analysis; a separate consent kind "video analysis" per child (guardian), apart
  from photo consent and AI consent. No consent → no stats, no clips, blurred in shared clips.
- No face recognition; identity from jersey number and coach confirmation.
- Access: guardians see only their own child's clips and stats; coaches their teams; never public.
- Retention: raw video short; derived stats per the academy's retention; clips deleted on consent withdrawal.
- Human review: identities and key events confirmed by the coach before they reach families; confidence
  shown on every measured number.
- Evaluation: a labelled, consented test set of academy footage per sport; accuracy targets per metric
  before release.
- Cost: GPU minutes metered into credits ("per match minute").

### Rollout

1. **5a:** recorded match upload → post-match analysis → coach review → reports.
2. **5b:** multi-camera and live ingest; near-real-time stats after the final whistle.
3. **5c:** live on the edge (on-site GPU), live coach view during the match.

## 10. Drafts to write and decisions to make before building

Documents (each a short draft for the owner's review):

1. AI DPIA update (tools, conversations, web search, client UI tools) and a separate video-analysis DPIA.
2. Consent texts: AI (exists), video analysis (new), dictation (on-device), in en / ar / ru.
3. AI acceptable-use and content policy (what AI must refuse, tone with children's data).
4. AI voice and tone guide for replies in English, Arabic (MSA, full vowels where needed) and Russian.
5. Credits: conversion, plan allowances, caps, top-up pricing.
6. Retention schedule: conversations (proposed 90 days), drafts (90 days), raw video, derived stats.
7. Sub-processor list changes: context.dev (brand import), video provider, GPU provider.
8. AI incident runbook: wrong output, data exposure, prompt injection, provider outage; kill switches.
9. Quality bar and eval sets per feature (including Arabic and Russian), and the release gate.
10. Accessibility of AI content (announcements, AI labels, focus).
11. App Store / Play answers for AI features and generated content; marketing claims check.
12. Support playbook and operator runbook (credits, switches, feedback review).
13. Analytics event catalogue for AI (no personal data).
14. ADRs: client UI tools, credits ledger, AI as a presence participant, model routing, video pipeline,
    detector licence.

Owner decisions (recommended default in brackets; work starts on the default):

- Under-18 athletes using AI directly [no, keep the minors rules].
- AI pricing [included in every plan with a monthly allowance; no add-on until pricing is decided].
- Credit allowance and per-member cap [1,000 per academy, 150 per member].
- Video storage region [UAE, me-central-1].
- Detector licence [an Apache-licensed detector unless an Ultralytics enterprise licence is bought].
- Raw video retention [30 days].

## 11. Other recommended features (collected from the session)

- Family access log line when AI drafts from a child's data ("Academorix AI drafted from attendance for Coach Y").
- "Ready to review" notifications when a scheduled draft batch finishes (term reports).
- Per-capability operator switches and per-academy spend view.
- Operator feedback review per capability (thumbs, "wrong" reports) to improve prompts.
- `llms.txt` for the public site, generated from the marketing content (public pages only).
- Public help chat on the website over public docs only.
- Onboarding brand import from the academy's website (context.dev), UI by the onboarding owner.
- Coach Studio: AI drafts drills, formations and session plans on its draft layer.

## 12. Delivery map

| Workflow | Contents |
| --- | --- |
| `ai-assistant-phases` (running) | phases 1–3 above, one test pass, safety review |
| Phase 4 (next) | brand AI mark + `AiAction`, hints, credits ledger and screens, client UI tools, AI participant on Live Boards, persona additions, access-log line, preferences, operator feedback and spend views, Coach Studio redesign (section 13), AI permissions (section 14), guide anchors and AI guides (section 15); one test pass, safety review |
| Match Day (after launch) | sections 16 and 17: event log, match mode, live distribution, real-time profiles, reports per role, auto stories (with the community session) |
| Drafts | section 10 documents, written as drafts for the owner |
| Phase 5 | starts with the video DPIA, the detector licence decision and a labelled test set; then 5a |

## 13. Coach Studio redesign (owner request, 2026-11-11)

The owner approved the fresh Studio look in the preview canvas (artboard "Coach Studio"): keep every
existing tool (players, opponents, coach, ball, cones, pass / run / dribble / shot arrows, zones, draw,
text, measure, formation picker, inspector, roster, plan, lineup, replay, Live Boards, comments,
export) and move them into the new layout:

- Header: session title, mode tabs (Board · Plan · Lineup · Replay), presence avatars (people + AI),
  Undo / Redo, Share, Export.
- Left tool rail grouped by kind, with the AI tool at the bottom on the `AiAction` edge.
- Context bar over the board: pitch type and size, shape (formation) chips, AI status.
- A realistic pitch drawn to scale (105 x 68 m and the other sports' grounds from `sport(key)`):
  regulation markings, goals with nets, mowing stripes, subtle grain and floodlight shading; tokens with
  depth, numbers and first names; real cone shapes; curved pass / run arrows; selection handles with a
  live position readout in metres; zoom and Fit controls; a legend.
- Session strip under the board (warm-up and drills as steps, play through).
- Side panel tabs: Inspector · Roster · AI · Comments; AI drafts on its own layer with Keep / Stop.
- Live cursors for people and for Academorix AI (section 7).

Pitch paint stays content (fixed colours in light and dark, `palette.ts`), so exports match the screen.

## 14. AI permissions: what Academorix AI may do for me (owner request, 2026-11-12)

A Permissions tab in the Sidekick settings (gear → stacked drawer). It can only narrow what the AI does;
the AI never does more than the person can.

- Presets: **Read only** (answers and drafts, no actions), **Ask before acting** (default: actions behind
  the server-built approval card) and **Custom** (area by area, with search and a count per group). There is
  no "act without asking" for anything that affects other people (messages, bookings, money).
- Groups shown by role: schedule and attendance, athletes and development (children with AI consent only),
  messages (drafts only, never reads message text), billing for families (read; book or cancel with
  approval; never pays), Studio (its own draft layer), reports, app control (section 6 tiers), web search
  (academy switch), scheduled briefs (opt-in).
- Three layers: the academy's ceiling (owners, Academy tab) → the person's role and grants (the AI runs as
  them) → their own AI permissions. Per-child consent stays in the Consent Centre.
- Outside assistants (the billing MCP connector): a consent screen with scopes before a guardian connects
  their own assistant ("Read balances and invoices", "Book and cancel sessions with confirmation"; paying is
  never a scope), a Connected apps list with Revoke, expiry (proposed 90 days), audit of every grant.
- Enforcement: stored in the person's settings; the agent's tool list is filtered by them before the model
  sees a tool; approvals stay server-side.

## 15. AI guides: walkthroughs built from guide anchors (owner request, 2026-11-12)

The Sidekick never reads the page's markup (it holds personal data and changes every release). It builds
guides from a map the code publishes.

- **Guide anchors:** stable names on key elements (`guideId="invoices.sendReminder"`), set in the shared
  wrappers (buttons, drawer headers, tabs, table rows, fields). A build step collects every anchor and the
  route registry into a manifest: route, label (i18n key), drawer / tab, required permission. Mobile uses
  the same names through `nativeID` / `testID`.
- **Runtime:** while a guide runs, the app reports which anchors are visible (names only).
- **`compose_guide` tool:** the agent returns a plan of steps (navigate, spotlight, wait for the person's
  action) using manifest anchors only; unknown anchors and steps the person has no permission for are
  dropped; write steps wait for the person's own press (ADR 0037 "never" tier). About 1–2 credits to
  compose, replays free.
- **One guide player** for stories, the welcome tour, coach marks and AI guides: spotlight, bubble, dots,
  Back / Next / Later, route changes, waiting for an anchor, RTL, reduced motion, screen-reader
  announcements.
- **Kept working:** a CI check that every saved guide's anchors exist; Playwright tests use the same
  anchors; staff can save a good AI guide as a curated walkthrough after review.

## 16. Match Day: live matches, coach assistant, real-time profiles and reports (owner request, 2026-11-12)

One match event log is the source of truth; everything else follows from it. Builds on
`services/academy/competition`, `services/platform/live` and the realtime relay, `presence`,
`notifications`, `coaching/development`, `coaching/wearables`, `insights/reports` and Encore pub/sub
(no Kafka).

- **Event log:** kickoff, goal (scorer, assist), substitution, card, injury flag, period end, full time,
  coach notes. Entered with one tap by the coach or a scorer role; later suggested by video (5b) and
  confirmed by the coach. Offline-first with idempotent sync. The score is computed from the log; full
  time fills the existing result entry after one confirmation.
- **Coach match mode:** clock, score, event pad, fair minutes per player with reminders (rules first),
  AI half-time talk points from the events and the Studio plan, AI match report after the match; later live
  heart rate and plan-versus-play from video.
- **Distribution (privacy first):** staff screens update live; the team's families get a live scoreboard
  and an opt-in goal push without a child's name; the scorer's own guardians get a named push; opponents
  are never named; an injury flag goes to medical staff and the guardians only, never broadcast; quiet
  hours and bundling apply.
- **Real-time profiles:** development updates appearances, minutes, goals, assists and clean sheets, the
  season stats and the PlayerCard as events arrive; milestones (first goal, 10 appearances, hat-trick)
  become awards with a celebration; Footbar data joins after sync; video measurements later.
- **Reports per role after full time:** coach (minutes, events, plan versus play, next-session ideas),
  guardian (own child, own language), athlete 18+ (self), owner / admin (results, fair-minutes
  compliance), medical (injury follow-ups only). AI drafts; a coach approves before families see them.
- **Phasing (after launch):** M1 capture + live scoreboard + pushes + auto result + profile stats; M2
  fair minutes + AI half-time + reports + feed posts + milestones; M3 live wearables, video events, live
  Studio changes.

## 17. Auto stories (owner request, 2026-11-12)

Built on spec 055 (community: 24-hour stories, photo-consent gating, no face recognition, moderation),
which the community session owns; auto stories create drafts through one internal "create story draft"
endpoint there.

- **Triggers:** lineup confirmed, goal, half time, full time (with a Victory frame on a win), player of the
  match (coach's pick), milestones, other sports (swimming PB, athletics time, belt grading, gymnastics
  medal, tournament win), training highlights from the coach's own media, the Studio drill of the week.
- **Draft → check → review → publish:** a branded template in the academy's colours with the Academorix
  frame and set illustrations; AI captions in each family's language; the server checks photo consent for
  every child tagged in the media (left out, or the media dropped); a child is named only with consent;
  opponents never named. Score cards with no child can auto-publish (academy setting); anything with a
  child's face or name needs a coach or media admin. Audience: the team or the academy, never public by
  default; 24-hour expiry; save to season highlights.
- **Notifications:** only the moments that matter (full time; milestones for the child's own guardians),
  bundled, quiet hours, no child's name in pushes to other families.
- **Phasing:** with Match Day M2; score cards and milestones first, media stories once spec 055's
  consent-gated media is live, video-cut highlights with 5b.

## 18. Infrastructure decisions for AI and video (2026-11-12)

| Question | Decision |
| --- | --- |
| Graph database | No: the data is relational in Postgres |
| Vectors | Later and small: pgvector for consented clip search |
| vLLM / self-hosted LLM | No: language on the Claude API (US); revisit only for a UAE-only requirement or volume |
| Vision models | Self-hosted, open licences (RF-DETR, ByteTrack, PaddleOCR, RTMPose) as batch jobs (PyTorch / ONNX / TensorRT); Triton only for live (5b / 5c) |
| Python | One video worker only: a container in ECR, AWS Batch on `g6` GPUs in me-central-1; a worker, not a web service; the Encore backend owns API, permissions, tenancy, consent and credits |
| Kafka | No: Encore pub/sub and an AWS Batch queue; live video on MediaConnect → MediaLive → MediaPackage; revisit Kinesis Data Streams or MSK Serverless only at 5b if per-frame events need many real-time consumers |
| LangChain / LangGraph | No |
| Time series | Postgres; TimescaleDB only if volume needs it |
