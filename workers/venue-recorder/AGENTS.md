# Venue recorder: agent notes

- Outbound only: never add a server, a listening socket or an explicit bind (`__tests__/outbound-only.test.ts`
  scans `src/`). The firewall in `image/nftables.conf` drops every incoming connection the box did not start.
- Record only under an arm lease from Academorix. Offline, only a capture whose lease was held may go on, to the
  lease's end; never start a window without one. A `discard` answer deletes the file on the box at once.
- No audio (`-an`), ever. The camera login and RTSP address stay on the box: never log them, never send them; the
  log carries ids and fixed words only. The credential goes only in `X-Recorder-Credential` to Academorix.
- No npm dependencies (no package.json, so no lockfile change): Node 24 built-ins and ffmpeg only. Imports use
  `.ts` extensions; only erasable TypeScript (no enums, no parameter properties).
- Tests run with fakes only (`__tests__/fakes.ts`): no camera, no network, no real Academorix.
