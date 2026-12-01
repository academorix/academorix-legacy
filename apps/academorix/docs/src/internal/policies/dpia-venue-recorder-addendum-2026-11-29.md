# DPIA addendum: the venue recorder (ACA-2832, Cameras 3)

> **Addendum to `apps/academorix/docs/src/internal/policies/dpia-video-analysis.md`**, written 29 Nov 2026 before the build, on the plan
> "Vision: the full plan" (sections 5c, 7 and 8). Privacy reviews count as agreed (owner, 28 Nov 2026); this
> addendum still ships with the code, as does the PII row in `AGENTS.md`. Nothing here goes live before the
> parent assessment is signed: the recorder rides on the same switches (`venue.cameras.available`, the
> platform kill switch, and `venue.cameras`, the academy's Ops switch), both **off in every environment**, and
> its uploads use the same private video storage, which refuses until `video.privacy.assessmentSigned` is on.

## 1. What it is

Most venue cameras (IP and CCTV) only speak RTSP on the venue's own network; the cloud cannot reach them. The
venue recorder is a small box (a mini PC to start; a Jetson only when on-site analysis is needed) in the
equipment room. It:

1. finds the cameras on the local network with ONVIF discovery (a WS-Discovery probe; the answers name the
   camera's make, model and service address, never a picture);
2. pairs with one academy and **one venue** using a one-time code an owner or admin makes in the console. The
   code works for **10 minutes** and **once**;
3. records **only booked sessions that have recording switched on**, and only while the server has armed that
   session through the consent gate (section 4), into a local ring buffer;
4. sends each file to the academy's private video storage **by itself, over outbound HTTPS only**: nothing
   connects to the box, no port is opened or forwarded at the venue;
5. keeps recording an armed session when the internet drops, and uploads later (offline catch-up). Every
   upload is checked again by the server before a byte is accepted;
6. forgets everything once it is unpaired: its first request after that is refused, and it deletes every file in
   its buffer and its pairing, then shows the Pair screen again (section 5, T5).

Later: the coach live view (ACA-2833, section 7 below; the server, contract and gates are built, the box's own live
serving is not yet), and serving the local buffer to the replay desk (ACA-2828).

## 2. Data

| Item | Where | Notes |
| --- | --- | --- |
| Video of a session (children on a pitch), no audio | The box's local buffer (encrypted disk, section 5), then the private video bucket in the region | Recorded only for an armed session; audio is dropped at capture (`-an`), the same rule as match video |
| Camera make, model, a hash of its ONVIF address | `recorder_found_cameras`, `venue_cameras` | No credentials, no stream URL leaves the box |
| The camera's RTSP login | The box only (its config file, mode 0600) | Never sent to Academorix, never logged |
| The recorder's credential | The box (config, 0600); the server keeps a SHA-256 of it only (`recorder_keys`, global, ids only) | Revoked by unpairing; a lost box is cut off at once |
| The pairing code | Shown once to the owner or admin who made it; the database keeps a SHA-256 for 10 minutes (the request's 24-hour replay record holds the answer, useless after the 10 minutes) | Single use, one venue |
| Recording facts (camera, session, start, end, size, SHA-256, decision) | `camera_recordings` | Ids, times and numbers; never a name |
| Who is checked in, who has consent | Read at decision time from attendance and safety; **only counts are stored** (`camera_arm_leases.checked_in`) | Ids never stored by the recorder path |

## 3. Who sees what

* Owners and admins (through `*`) pair a recorder, add, rename and remove its cameras, unpair it and switch
  recording on for a session (`cameras.manage`, risk L3). A branch manager sees camera health only
  (`cameras.view`).
* Families and coaches see nothing of the recorder. Recordings reach analysis only through the existing video
  rules (ACA-2831), where players without a video analysis consent are recorded but **never measured or named**.
* The box itself only ever learns: its venue's name, its own cameras' ids and the start and end of the sessions
  it must record. It never receives a name, a roster, a check-in or a consent answer.

## 4. The consent gate (server-side, fails closed)

Recording arms only when **at least one athlete is checked in and every checked-in athlete has a current filming
consent** (a child: a guardian's `video` yes plus the first-use family consent; an adult: their own `video` or
`video_analysis` yes). The rule is the domain's `recordingGate`; the server evaluates it at every recorder poll
(every 30 seconds) and hands out an **arm lease** for a camera and a session only when it arms. The box starts a
recording only while it holds a lease, and stops as soon as a poll answers that the session is no longer armed.

An upload is decided by the server again (`recordingUploadDecision`): the session must still be booked in the
camera's space with recording on, the file must lie inside the session, a lease must have been issued before the
file started, and **the gate must still arm now** (so a child without consent who checked in while the box was
offline makes the whole file go: the box is told `discard` and deletes it). Anything the server cannot read
(attendance, consent, the switches) answers `later`: the file stays in the encrypted buffer and is never
accepted on a guess.

## 5. Threat model (HIGH: filming children, a device on the venue network)

| # | Threat | Control | Test |
| --- | --- | --- | --- |
| T1 | A guessed or stolen pairing code pairs a rogue box | 6 characters from a 25-letter alphabet (2.4 × 10⁸), 10-minute life, single use (atomic delete of the key), one live code per venue (a new code cancels the old), per-network (10 in 10 minutes, sliding, fail-closed) and global (300 a minute) rate limits on `pair`, the code is shown once and stored hashed | `services/venue/facilities/src/__tests__/recorder.test.ts` "pairing": shape, works once, runs out after 10 minutes, a newer code cancels the older, a wrong code gets one answer; `recorder-rules.test.ts` "pairing and recorder rate limits" (the eleventh try from a network is refused, no burst across a window boundary, the platform ceiling); domain `facilities/recorder.test.ts` "pairing codes" |
| T2 | A paired box records another venue or academy | The venue is fixed by the code at creation; the box can name only camera ids it was given; a camera can only be added to a space under that venue; every row is under RLS by tenant | `recorder.test.ts` "is for one venue only", "another academy's recorder reaches none of this academy's cameras or sessions"; `migrations.test.ts` (RLS on every recorder table, `recorder_keys` the only global one); `recorder-rules.test.ts` (spaces under a venue) |
| T3 | A recording of a child without consent reaches the cloud | Section 4: lease before start, gate re-checked at upload, discard deletes locally, switches checked at every step | `recorder.test.ts` "recording" (no lease until someone is checked in, an athlete without consent checks in → discard, no lease before the file → discard, Ops switch off → later); domain `facilities/recorder.test.ts` `recordingUploadDecision`; worker `agent.test.ts` (records only under a lease, a discarded file is deleted on the box) |
| T4 | The box is reachable from the internet | Outbound HTTPS only; the agent opens no listening socket (ONVIF discovery is a LAN multicast probe answered on an ephemeral socket that closes after the probe); `assertOutboundOnly` refuses a non-https cloud address | worker `outbound-only.test.ts` (source scan, https only, the firewall drops inbound) |
| T5 | A stolen box leaks video | Disk encryption (LUKS, the image's install step), files kept at most 30 days or until uploaded and evicted, the credential revoked by unpairing in the console; the box's first request after unpairing is refused, and that refusal (Academorix's own 401, never the storage's) makes it stop, **delete every file in its buffer**, delete its pairing and exit, so systemd shows the Pair screen again (`OnFailure=`); re-pairing needs no shell | worker `agent.test.ts` "unpaired" (the buffer is deleted, waiting files too; a storage 401 is not "unpaired"), `ring-buffer.test.ts` (purge), `config.test.ts` (the pairing is removed; the units' `OnFailure=` and Pair-screen condition); `recorder.test.ts` "unpairing cuts the box off at once"; runbook in `workers/venue-recorder/README.md` |
| T6 | A stolen credential uploads fake or foreign video | The credential is bound to one recorder of one venue; every upload must match a camera of that recorder, a booked session and a lease, and pass the consent gate again; the declared size is checked (at most 4 GiB, and the upload completes only when the stored object has exactly the declared size); the declared SHA-256 pins the announcement: a replay with another hash or size is refused. The server does **not** re-hash the stored bytes (it never downloads a recording), so a holder of a stolen credential could still send other bytes of the declared size for a real, armed session of that venue; unpairing ends it (T5) | `recorder.test.ts` "the file of an armed session uploads, stores, and a replay never makes a second slot" (a different SHA-256 is refused), "a made-up credential is refused before anything is read" |
| T7 | Replay of an old upload request | `(camera, session, started_at)` is unique: a replay returns the same recording and never a second slot; a stored recording answers `stored` | `recorder.test.ts` "the file of an armed session uploads, stores, and a replay never makes a second slot" |
| T8 | Self-approval or privilege escalation | Pairing, cameras and the recording switch need `cameras.manage` at the venue's scope (owners and admins); a branch manager reads only; device endpoints accept no staff action | `recorder.test.ts` "only cameras.manage makes a code; a branch manager sees cameras but can't pair", "switched off" (every staff endpoint answers not_found) |
| T9 | Camera passwords leak | RTSP logins stay in the box's config; the server never asks for or stores them; logs carry ids only | worker `agent.test.ts` "the camera login and stream address never reach the log", `onvif.test.ts` (the address stays local), `config.test.ts` (0600) |
| T10 | Video kept too long | Server: raw recordings purged after 30 days (`camera-recordings-retention` cron); box: files older than 30 days deleted, uploaded files evicted first when the buffer fills, everything deleted when unpaired (T5) | `recorder.test.ts` "recordings go 30 days after they were made, file and all"; worker `ring-buffer.test.ts`, `agent.test.ts` "unpaired" |

All server tests named here are in `services/academy/facilities/` (`recorder.test.ts` is the Encore suite, run by
`backend.yml`; `recorder-rules.test.ts` is plain Vitest). The worker tests are in `workers/venue-recorder/__tests__/`
and run with the worker's typecheck in `ci.yml` (`pnpm recorder:test`, Repository checks).

Out of model (runbook notes, not code): a person in the equipment room unplugging the box (it simply stops
recording; the cameras list shows it offline), the venue's own CCTV retention (the venue's own controller duty).

## 6. Residual risk and decision

With the controls above the residual risk is **low to medium**, the same as match video (parent DPIA section
17). The recorder adds a device on the venue network and an offline buffer; both are bounded (outbound only,
encrypted, 30 days, revocable). **Decision:** proceed behind the switches, off in production; the field test with
the owner's test kit (two ONVIF and RTSP cameras and one mini PC) is an owner step before any academy switch is
turned on.

## 7. The coach live view (ACA-2833, Cameras 4; ADR 0081)

Written 29 Nov 2026 with the server build. It applies parent DPIA section 9 ("Live view: coaches only, inside the
academy app. Never families, never public. A live link shows where children are right now, so it is never sent by
message or push") to the venue's cameras.

| Question | Answer |
| --- | --- |
| Who can watch | A coach or head coach of the team whose session runs in the camera's space (`cameras.live.view`, restricted: never reached by `"*"`, so an owner or admin needs a coach grant on that team). Guardians, athletes, viewers and anyone without a session are told the camera does not exist |
| When | Only while that session is armed: recording switched on and the consent gate arming now (section 4). A view is a two-minute grant the app renews every minute and the server decides again each time: a child without a filming consent checking in, a withdrawal, the end of the session or a switch going off ends every view within a minute |
| Switches | `venue.cameras.available`, `venue.cameras` and `venue.cameras.liveView` (the academy's live view switch), all off in every environment and in no all-on list |
| How, at the venue | From the recorder over the venue's network: the recorder announces a private (`https://`, private address or `.local`) address, never a public one; the coach's app gets a one-time ticket (one connection, one minute) that the recorder checks with the server before serving; the recorder's poll lists the open views so it cuts the rest |
| How, away from the venue | WebRTC playback (WHEP) from the streaming provider; the recorder feeds it over SRT or RTMPS only while a remote view is open; WHIP is never used (ADR 0034 section 7, CD-21). No real provider plays an SRT input over WHEP today (Cloudflare Stream does not), so in staging and production the remote way is not offered until the CTO and owner choose one (ADR 0081) |
| What is stored | `camera_live_views` (camera, session, the coach's user id, the way, times, a SHA-256 of the ticket) and `camera_live_inputs` (a provider reference per camera), both under RLS. No picture, frame, name, check-in or consent answer. The provider's ingest address goes to the recorder only and is never stored, logged or audited |
| Audit | `camera.live_view_opened` and `camera.live_view_ended`: ids, the way and the reason word; never a name |
| Families | Unchanged: they watch community live streams over signed HLS and never see a live view entry |

| # | Threat | Control | Test |
| --- | --- | --- | --- |
| L1 | A family member or the public watches children live | Restricted permission on coaches' own teams; no unauthenticated way to open a view; the venue address must be private; tickets are one-time and short | `services/venue/facilities/src/__tests__/live-view.test.ts` "who may watch" (guardian, athlete, owner without a coach grant, another team's coach: not_found; no session: unauthenticated); domain `facilities/live-view.test.ts` "venue addresses" |
| L2 | A child without consent is shown live | The view opens and renews only while the gate arms; holds end it at the next renewal; the recorder's poll drops ended views | `live-view.test.ts` "consent gate" (an athlete without consent checks in: the renewal is refused and the view ends; the recorder's poll no longer lists it) |
| L3 | A live link is forwarded | No link is ever sent by message or push; a ticket opens one connection in one minute and is checked with the server; a provider playback address expires with the grant | `live-view.test.ts` "a ticket opens one connection" |
| L4 | WHIP ingest (not recorded, WebRTC only) | `isLiveViewIngest` refuses it; a provider feed in another protocol is dropped, never sent to the recorder | domain `live-view.test.ts` "ingest"; `live-view.test.ts` "no WHIP ingest" |
| L5 | A recorder of one academy checks another academy's ticket | The ticket is looked up under the recorder's own academy (RLS) and must name one of that recorder's cameras | `live-view.test.ts` "another academy's recorder can't use the ticket" |

Residual risk: **low to medium**, as for recording. Not built yet: the recorder's own live serving on the venue
network (a WebRTC server bound to the venue interface, its TLS name, the SRT feed); it changes T4 (a listener on the
venue network only, behind the ticket check) and gets its own row here when it lands.

## 8. Cameras that stream themselves and phones (ACA-2830, Cameras 1)

Written 29 Nov 2026 with the server build. Two more ways a camera reaches Academorix (board VenueCameraAdd): a camera
with its own streaming settings, and a coach's phone on a tripod for one match. Both stream to their own live input at
the streaming provider (Cloudflare Stream, ADR 0034), and the provider records only while the consent gate arms.

| Question | Answer |
| --- | --- |
| Who sets one up | `cameras.manage` (owners and admins) at the venue's or space's scope; a branch manager sees state and counts only (`cameras.view`); coaches and families see nothing |
| The key | The provider holds the only copy. It is shown once, in full, to the person who set the camera up (copy buttons), and never again: "Make a new key" makes a new one and the old one stops working at once. Academorix keeps its last four characters, who last saw a key and when; the key is never stored, logged, audited, cached in a replay store or sent to anyone else. Only an encrypted address is ever shown: RTMPS on port 443 or SRT with a passphrase (`safeIngest`) |
| When it records | A booked session in its space, with recording switched on for that session, while `venue.cameras.available` and `venue.cameras` are on and every checked-in athlete has a current filming consent (section 4's gate, `gateNow`). A phone also needs a coach to press Record for that session; Record lapses when the session ends |
| Stopping | The gate runs every minute and at once on a withdrawn video consent, an athlete checking in or a register mark. A stop switches the provider input off, which ends the broadcast and any recording in progress; it is switched on again 30 seconds later, still not recording. A stop the provider refuses leaves the camera marked armed so the next tick tries again (never marked stopped on a guess) |
| Players without consent | Recorded only while the gate arms (so never a checked-in child without a filming consent); a player without a video analysis consent may be in the picture but is never measured or named (the video pipeline's own consent snapshot) |
| What is stored | Ids, times, counts, hold words, the provider's reference per camera, a key's last four characters, and a phone's code and credential as SHA-256 only. The recordings stay at the provider (signed URLs only) |
| Retention | Recordings older than 30 days are deleted at the provider daily; an input replaced by a new key or left by a removed camera is switched off at once and deleted with its recordings after 30 days; an unfinished setup is removed with its input after a day; tenant erasure deletes every input at the provider before the rows |
| Switches | `venue.cameras.available` and `venue.cameras`, off in every environment and in no all-on list; without the `CloudflareStream` secret no cloud environment offers these ways at all |

| # | Threat | Control | Test |
| --- | --- | --- | --- |
| S1 | A stream key leaks (screen, log, replay, audit) | Shown once from the provider to `cameras.manage`; the request is answered once (a repeat is refused, `KEY_ONCE`), rate-limited per camera, `sensitive: true`; the audit and the rows keep the last four characters only; a new key stops the old at once | `camera-streams.test.ts` "shows the key once", "a key request is answered once", "make a new key" |
| S2 | A child without consent is recorded | Section 4's gate before arming; a stop at once on withdrawal, check-in or mark; drafts never arm; a refused stop is retried. The provider and the rows can't drift apart: every change to an input (a gate run, a phone's Record or Stop, a removal) holds that input's row lock across the provider call and writes its rows in the same transaction; an arm lands only while the input is unchanged since its run read it (an event's run, or a phone's press, moves it on, so an arm decided on a consent read before a withdrawal holds); an arm the rows fail to take, or whose answer fails (the provider may have taken it: a timeout, a 5xx, a dropped connection), is switched off again, and when that stop fails too it is written down as owed and the next run sends it before anything else, whatever it decides. Every arm is written ahead: a marker (`camera_stream_arm_intents`, ids and times only) is committed in its own transaction before the provider is asked to record and deleted only in the transaction that writes the arm into the rows, so even when the rows, the undo's own write and the undo's stop all fail (the database failing under the step), the next run still owes and sends the stop. A removed camera's input is stopped before it is retired: while the provider refuses (or is unreachable) the input stays armed in the rows and every minute's run tries the stop again | `camera-streams.test.ts` "the consent gate on an own-stream camera", "concurrent gate runs" (one window; an arm that loses to a resume never leaves the provider recording; an urgent run makes an older arm hold; an arm the provider takes while its answer fails is switched off, or owed to the next step; an arm is written ahead, so the rows, the undo's write and its stop all failing still leaves a stop owed; removed while the provider refuses the stop); domain `camera-streams.test.ts` "streamArmAction" |
| S3 | A phone records outside a session or for another academy | A one-time code (10 minutes, once, one venue, per-network and global limits); the credential opens one camera of one academy; Record only for the session running in its space with recording on; removal drops the credential at once | `camera-streams.test.ts` "a phone on a tripod" |
| S4 | Another academy reads or drives a camera | Every row under RLS; the academy comes from the session or the camera's own row; any other academy's camera is `not_found` | `camera-streams.test.ts` "another academy can't read, show or add it", the overview's isolation check |
| S5 | Plain or WebRTC ingest | `safeIngest` passes RTMPS on 443 and SRT with a passphrase only | `stream-provider.test.ts` "safeIngest" |
| S6 | Video kept too long | Daily purge at the provider, retired inputs deleted after 30 days, erasure first at the provider | `camera-streams.test.ts` "recordings older than 30 days go", "tenant erasure deletes every input" |

Residual risk: **low to medium**, as for the recorder. Waits for ADR 0081's option (a) (our own SRT to WHEP server in
the region): watching these cameras live from away; nothing in this section depends on it.
