# DPIA addendum: the venue recorder (ACA-2832, Cameras 3)

> **Addendum to `docs/policies/dpia-video-analysis.md`**, written 29 Nov 2026 before the build, on the plan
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
   upload is checked again by the server before a byte is accepted.

Later (not in this build): a live feed over SRT (ACA-2833's coach live view), and serving the local buffer to
the replay desk (ACA-2828).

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
| T1 | A guessed or stolen pairing code pairs a rogue box | 6 characters from a 25-letter alphabet (2.4 × 10⁸), 10-minute life, single use (atomic delete of the key), one live code per venue (a new code cancels the old), per-network and global rate limits on `pair`, the code is shown once and stored hashed | `recorder-pairing.test.ts`: expiry, reuse, cancel, rate limit |
| T2 | A paired box records another venue or academy | The venue is fixed by the code at creation; the box can name only camera ids it was given; a camera can only be added to a space under that venue; every row is under RLS by tenant | `recorder-pairing.test.ts` venue scope; `recorder-isolation.test.ts` |
| T3 | A recording of a child without consent reaches the cloud | Section 4: lease before start, gate re-checked at upload, discard deletes locally, switches checked at every step | `recorder-uploads.test.ts`, `recorder.test.ts` (domain) |
| T4 | The box is reachable from the internet | Outbound HTTPS only; the agent opens no listening socket (ONVIF discovery is a LAN multicast probe answered on an ephemeral socket that closes after the probe); `assertOutboundOnly` refuses a non-https cloud address | `workers/venue-recorder` tests `outbound-only.test.ts` |
| T5 | A stolen box leaks video | Disk encryption (LUKS, the image's install step), files kept at most 30 days or until uploaded and evicted, the credential revoked by unpairing in the console | runbook in `workers/venue-recorder/README.md` |
| T6 | A stolen credential uploads fake or foreign video | The credential is bound to one recorder of one venue; every upload must match a camera of that recorder, a booked session and a lease; files are checked for size and SHA-256 | `recorder-uploads.test.ts` |
| T7 | Replay of an old upload request | `(camera, session, started_at)` is unique: a replay returns the same recording and never a second slot; a stored recording answers `stored` | `recorder-uploads.test.ts` |
| T8 | Self-approval or privilege escalation | Pairing, cameras and the recording switch need `cameras.manage` at the venue's scope (owners and admins); a branch manager reads only; device endpoints accept no staff action | `recorder-isolation.test.ts` refusals |
| T9 | Camera passwords leak | RTSP logins stay in the box's config; the server never asks for or stores them; logs carry ids only | worker `config.test.ts` |
| T10 | Video kept too long | Server: raw recordings purged after 30 days (`camera-recordings-retention` cron); box: files older than 30 days deleted, uploaded files evicted first when the buffer fills | `recorder-retention.test.ts`, worker `ring-buffer.test.ts` |

Out of model (runbook notes, not code): a person in the equipment room unplugging the box (it simply stops
recording; the cameras list shows it offline), the venue's own CCTV retention (the venue's own controller duty).

## 6. Residual risk and decision

With the controls above the residual risk is **low to medium**, the same as match video (parent DPIA section
17). The recorder adds a device on the venue network and an offline buffer; both are bounded (outbound only,
encrypted, 30 days, revocable). **Decision:** proceed behind the switches, off in production; the field test with
the owner's test kit (two ONVIF and RTSP cameras and one mini PC) is an owner step before any academy switch is
turned on.
