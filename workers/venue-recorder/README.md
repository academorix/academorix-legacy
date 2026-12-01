# Venue recorder

The box in a venue's equipment room that records its ordinary IP cameras (RTSP) for Academorix (ACA-2832, Cameras 3;
plan "Vision: the full plan" 5c; DPIA addendum `apps/academorix/docs/src/internal/policies/dpia-venue-recorder-addendum-2026-11-29.md`).

- **Finds the cameras** on the venue's network with ONVIF (one WS-Discovery probe), and gets each one's RTSP address
  with the installer's camera login. Academorix only ever sees a hash of each camera's ONVIF address, its make and
  model.
- **Pairs** with one venue of one academy: an owner or admin chooses **Venue → Cameras → Pair a recorder** and types
  the code shown there on the box's Pair screen. The code works for 10 minutes and once.
- **Records only** booked sessions that have recording switched on, and only while Academorix has armed the session
  through the consent gate (every checked-in athlete has a filming consent): the box records while it holds an arm
  lease, and stops when a poll says the lease is gone. No audio is recorded.
- **Uploads each file itself** over outbound HTTPS, straight into the academy's private video storage. Nothing
  connects to the box; no port is opened or forwarded at the venue (the image's firewall drops every incoming
  connection it did not start).
- **Keeps working offline**: a session armed before the internet dropped is recorded to its end; files wait in the
  encrypted ring buffer and are uploaded oldest first when it comes back. Academorix decides every file again
  (`upload`, `discard` — the box deletes it — or `later`).
- **Ring buffer**: nothing older than 30 days stays; when the buffer is full, uploaded files go first.

Later (not in this build): a live feed over SRT (the coach live view, ACA-2833) and serving the buffer to the replay
desk (ACA-2828).

## Layout

| Path | What |
| --- | --- |
| `src/main.ts` | `pair` (the Pair screen), `run` (the service), `discover` (lists the cameras found) |
| `src/agent.ts` | the loop: discover, report, record under a lease, upload, keep the buffer in bounds |
| `src/cloud.ts` | Academorix over HTTPS (`X-Recorder-Credential`), and uploads to the signed links |
| `src/onvif.ts` | WS-Discovery and Media GetStreamUri (WS-Security digest) |
| `src/capture.ts` | ffmpeg: RTSP over TCP, video copied, no audio, fragmented MP4 |
| `src/ring-buffer.ts` | the buffer folder and its index; retention and capacity |
| `src/config.ts`, `src/outbound.ts` | the installer's config and the box's pairing; the https-only check |
| `image/` | `install.sh` (Debian 12 mini PC: Node 24, ffmpeg, LUKS2 buffer sealed to the TPM, nftables, services) |

No package.json: it needs Node 24 (TypeScript runs as is) and ffmpeg, nothing from npm.

## Install (the box image)

1. Debian 12 minimal on the mini PC, with a spare partition for the buffer.
2. `sh image/install.sh /dev/<buffer-partition>` (erases that partition).
3. Write `/etc/academorix-recorder/config.json` (mode 0640, group `academorix-recorder`):

   ```json
   {
     "apiRoot": "https://api.academorix.com",
     "name": "Equipment room recorder",
     "bufferCapacityBytes": 400000000000,
     "cameraLogin": { "username": "<camera user>", "password": "<camera password>" }
   }
   ```

   A camera whose ONVIF gives no stream address takes `"rtspByDevice": { "<device key>": "rtsp://…" }` (keys from
   `node /opt/academorix-recorder/src/main.ts discover`).
4. Reboot. The Pair screen on the box's display asks for the code.

A lost or stolen box: **Venue → Cameras → the recorder → Unpair** cuts it off at once (its next request is refused).
The first refusal makes the box forget: it stops every capture, deletes every file in its buffer (none of them could
be uploaded any more), deletes its pairing and exits with code 3; systemd does not restart the recorder and starts the
Pair screen instead (`OnFailure=`), so the same box can be paired again from its own screen, with no shell. Until that
refusal reaches it (a box kept offline), the buffer stays sealed to that box's TPM and its 30-day limit keeps running.

## Test

```bash
pnpm recorder:test                                           # both lines below; CI runs it (ci.yml, Repository checks)
node --test workers/venue-recorder/__tests__/*.test.ts      # fakes for Academorix, ffmpeg, ONVIF and the clock
services/node_modules/.bin/tsc -p workers/venue-recorder     # types
```

The field test with real cameras (two ONVIF + RTSP IP cameras and one mini PC) is an owner step.
