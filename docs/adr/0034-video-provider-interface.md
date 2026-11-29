# 0034 — Community video: Cloudflare Stream behind a provider interface, with a fake for tests

- Status: Accepted (provider chosen by the owner 2026-11-11: Cloudflare Stream)
- Date: 2026-11-11
- Deciders: owner; drafted by Claude
- Spec: [`apps/docs/src/internal/specs/055-academy-community`](../../apps/docs/src/internal/specs/055-academy-community/design.md) §9 · CD-2, CD-3

## Context

Video clips on posts, live match streams and their replays need direct device upload,
transcoding, adaptive playback and per-viewer playback authorisation. The files service is sized
for documents and photos (10 MB through our own API, no transcoding). The owner asked on
2026-11-11 that no real video provider is picked or called yet.

## Decision

1. **One interface, `VideoProvider`** (`services/comms/community/video/provider.ts`): create a
   direct upload, read an asset's status, mint a playback token (15 minutes; the provider cannot bind it to one viewer), delete an asset,
   create a live stream, end it (returning the replay asset, if any), delete a stream with all
   its recordings.
2. **Cloudflare Stream is the provider** (`video/cloudflare.ts`). The owner lifted the rule that
   kept Cloudflare to DNS / static / WAF on 2026-11-11 ("you can use any Cloudflare service").
   - Clips: direct creator uploads (`/stream/direct_upload`, basic POST, ≤ 200 MB, duration capped
     at 60 s by Cloudflare), so the bytes never pass through our API.
   - Live: a live input per session with `recording.mode = automatic`; the broadcaster sends
     RTMPS. Ending a session disables the input; removing one deletes the input and its recordings.
   - **Private by default**: every upload and live input is created with `requireSignedURLs:
     true`. A viewer gets a token the service signs itself (RS256, the account's Stream signing
     key) after its own audience check; no API call per token. A token names the video and
     expires; Cloudflare has no per-viewer binding.
   - **Replay window is ours to enforce**: Cloudflare's `deleteRecordingAfterDays` starts at 30
     days, more than the academy's window (0–30, default 7), so the hourly purge deletes
     recordings itself.
3. **One secret, `CloudflareStream`** (`accountId|customerCode|apiToken|keyId|pemBase64`), set by
   a human (`tools/scripts/secrets/cloudflare-stream-setup.sh`). Unset, empty or `off` means video
   is off: `communityHome.video` is false, the clip and live writes answer `failed_precondition`
   and the clients hide the entry points. Under `encore test` secrets read as unset, so tests
   never reach Cloudflare.
4. **A fake provider** (`video/fake.ts`, ADR 0017 style) stands in under test and on a
   developer's machine when the secret is not set; it refuses to run in staging or production.
5. **The database keeps provider references only.** A stream key is handed to the session's
   starter once and is never stored, logged or audited.
6. **Photos stay on the files service** (private bucket, virus scan, signed URLs, EXIF-free
   derived variant).
7. **In-app camera broadcasting is not built, and not over WebRTC (WHIP).** A coach broadcasts
   with a streaming app (server URL + key shown once). The ingest paths, checked against
   Cloudflare's documentation on 2026-11-12 (`developers.cloudflare.com/stream/webrtc-beta/`):

   | Ingest path | Recorded | Plays over signed HLS | Used |
   | --- | --- | --- | --- |
   | RTMPS (`rtmps.url` + `rtmps.streamKey`) | yes (`recording.mode = automatic`) | yes | **yes**: the only path |
   | SRT | yes | yes | no (no client asks for it) |
   | WebRTC WHIP (`webRTC.url`) | **no** | **no** (WHEP only) | **no** |

   Cloudflare states that an input published over WHIP is not recorded and can't be played over
   HLS / DASH, only over WHEP. A stream with no recording breaks the evidence rule (decisions.md
   CD-18: a stream ever paused or reported for child safety keeps its recording), the replay
   window (CD-5) and the signed HLS playback every viewer uses today. So the WHIP publish URL in
   the live input response is **never read, returned or handed to a client**
   (`cloudflare.test.ts` holds this). An in-app broadcaster is still possible later, either with
   a native RTMPS publishing library (keeps recording and signed HLS; needs a new app build,
   camera and microphone permission texts and new store privacy answers) or over WHIP once
   Cloudflare records WHIP inputs; either gets its own ADR (decisions.md CD-21).

## Options considered

| Provider | For | Against | Needs |
| --- | --- | --- | --- |
| AWS IVS (+ S3) | same cloud as storage; 3–5 s latency; signed playback tokens | more parts to wire (IVS, S3, optional MediaConvert for clips) | IVS enabled in the account and region, a playback key pair, a budget |
| Mux | one API for upload, live, replay, signed playback; good players | a new processor of children's video outside AWS | an account, a signing key, a DPA, a region choice |
| Cloudflare Stream | lowest cost; signed URLs | today's rule keeps Cloudflare to DNS / static / WAF | the owner lifting that rule, a subscription, a signing key |

## Consequences

- Cloudflare becomes a processor of video of children: the DPIA and the privacy notice name it.
- The live and clip paths are tested end to end against the fake; the adapter is tested against
  Cloudflare's documented request and response shapes with an injected `fetch`. **No call has
  been made to a real Cloudflare account from this code yet.**
- Deploy: `CloudflareStream` must exist in every environment (empty or `off` is fine) before
  this ships, because Encore refuses to provision while a declared secret is undefined.
- Changing provider is one adapter file and its secret; no schema change.
