# 0081 — The coach live view: venue first, WHEP from a provider second, ingest never WHIP

- Status: Accepted for the server, the contract and the gates (ACA-2833, Cameras 4). The remote provider: the owner
  picked option (a), our own SRT to WHEP media server in the region; it is built in its own follow-up (see "The
  remote provider").
- Date: 2026-11-29
- Deciders: CTO (Vision plan, 29 Nov 2026); drafted by Claude
- Builds on: ADR 0034 (video provider, section 7: no WHIP ingest; decisions CD-21), the venue recorder (ACA-2832,
  DPIA addendum 2026-11-29), "Vision: the full plan" sections 7 and 8

## Context

Families watch a live match over signed HLS, 10 to 30 seconds behind. A coach on the touchline or at the replay desk
needs about one second. The DPIA (`dpia-video-analysis.md` section 9) allows a live view for **coaches only, inside
the app, never families, never public, never sent as a link**. Recording at the venue already arms only through the
automatic consent gate (`recordingGate`, ACA-2832).

## Decision

1. **Who.** A new restricted permission, `cameras.live.view`, never reached by `"*"`: the coach and head coach roles
   hold it on their own teams only. A caller may watch a camera only when the session running in its space belongs
   to one of their teams; anyone else (an owner or admin without a coach grant, a guardian, an athlete, a viewer, a
   caller with no session) is told the camera does not exist. There is no public endpoint for watching.
2. **When.** Only while the session in the camera's space is **armed**: recording switched on for the session and
   the consent gate arming **now** (someone checked in, every checked-in athlete with a filming consent). Any unknown
   holds. A view is a two-minute grant (`LIVE_VIEW_GRANT_MS`) the app renews every minute; each renewal is decided
   again, so a child without consent checking in, a withdrawal, the end of the session or any switch going off ends
   every open view within a minute. The decision is `liveViewDecision` in `@academorix/domain`.
3. **Switches.** `venue.cameras.available` (platform kill switch), `venue.cameras` (the academy's Ops switch) and a
   new `venue.cameras.liveView` (the academy's live view switch). All three are off in every environment and in no
   all-on list. While any is off, every live view endpoint answers `not_found`.
4. **Two ways, venue first.**
   - **At the venue:** straight from the venue recorder over the venue's own network. The recorder announces the
     address it serves the live view at (`https://`, a private address or a `.local` name; a public address is
     refused, so the venue way is never public). The server hands the coach a one-time ticket (one connection,
     one minute, SHA-256 stored only); the recorder checks it with the server (`POST
     /facilities/recorder/live-check`, the recorder's credential) before it serves a byte, and its 30-second poll
     lists the views still open so it can cut the rest. The recorder still opens no port to the internet.
   - **Away from the venue:** WebRTC playback (WHEP) from the streaming provider, behind a
     `LiveViewProvider` interface with a fake for tests (ADR 0017 style; refused in staging and production). The
     recorder feeds the provider over **SRT or RTMPS only** while a remote view is open; the address (it carries the
     provider's stream id) goes to the recorder only, is never stored, logged or audited. **WHIP is never used**:
     `isLiveViewIngest` refuses it and the server drops any feed a provider answers with another protocol (ADR 0034
     section 7, CD-21).
5. **Families stay on HLS.** Nothing in community live streams changes; a family never sees a live view entry.
6. **Data.** `camera_live_views` (RLS: camera, session, the coach's user id, the way, times, a ticket hash) and
   `camera_live_inputs` (RLS: a provider reference per camera). No picture, frame, name, check-in or consent answer
   is stored. Opening and ending a view are audited (`camera.live_view_opened`, `camera.live_view_ended`) with ids
   and the way only.

## The remote provider (option (a) chosen; built in a follow-up)

Cloudflare Stream, our video provider (ADR 0034), **does not play an SRT or RTMPS input over WHEP**: its WebRTC
documentation (`developers.cloudflare.com/stream/webrtc-beta/`, read 2026-11-29) says "WHIP and WHEP must be used
together: we do not yet support inputs using RTMP/SRT to be played using WHEP". The plan's remote way (SRT or RTMPS
in, WHEP out) therefore has no real provider today. So, until the chosen server is built:

- the provider registry offers the **fake only where the fake may run** (tests, a developer's machine) and **no
  provider** in staging and production; the remote way is then simply not offered (`no_way` when the venue way is
  missing too);
- the options for the CTO and owner: (a) a WebRTC media server of our own in the region that takes SRT and serves
  WHEP (for example on the venue box's GPU when "live, later" lands, or a small regional relay); (b) a provider that
  plays SRT or RTMPS over WHEP; (c) WHIP to Cloudflare for the view-only feed, which needs an owner decision because
  it reverses CD-21 for this path (the recording would still be the recorder's own file, not the provider's).

**Decision (owner, 29 Nov 2026): option (a).** A WebRTC media server of our own, in the region, takes the
recorder's SRT feed and serves WHEP to the coach. Ingest stays SRT or RTMPS (CD-21 unchanged). Its build is a
separate follow-up with its own threat rows and DPIA section; it is **not** part of the ACA-2833 recut. Until it
lands, the registry still offers no provider in staging and production, so the remote way is not offered there, and
the venue way waits for the recorder's own live serving.

Changing the provider is one adapter and its secret, as in ADR 0034.

## Consequences

- The server, the contract and every gate are built and tested against the fake; the venue box's live serving
  (a WebRTC server bound to the venue network, its TLS name and the SRT feed) is the recorder's next step and
  changes the recorder's threat model (T4: a listener on the venue network only, behind the ticket check).
- No console or app screen until a board covers the coach live view (no invented UI).
