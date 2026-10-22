# Spec 055 — Owner and architecture decisions

The owner's 2026-10-10 idea (retired TASKLIST item 5.15; `REMAINING-TASKS.md` 15.41) sets the
scope in `requirements.md`. These questions are open. `design.md` is not written until CD-1…CD-4
are decided and their ADRs (next numbers in `docs/adr`) are accepted by `architecture-guardian`.
Record the answer in **Decision** with the date.

| # | Question | Options | Recommendation | Needs | Decision |
| --- | --- | --- | --- | --- | --- |
| CD-1 | Where the community lives | (a) a new academorix service `services/comms/community` with its own `db.ts` · (b) inside `services/comms/messaging` | **(a)**. Feed content has different retention, audience and moderation from DMs; messaging stays the only DM path. A new service needs an ADR (placement test: product-specific, so academorix). | ADR | |
| CD-2 | Live streaming provider | (a) AWS IVS (low-latency, in-region with S3) · (b) Mux · (c) Cloudflare Stream | **(a) AWS IVS**: stays on AWS next to Encore's S3, signed playback tokens, sub-5 s latency. (c) is off the list (Cloudflare only for DNS/static/WAF). Provider keys are `secret("…")`, values set by a human. | ADR, owner account | |
| CD-3 | Clip and replay storage / transcoding | (a) Encore object storage (S3) + AWS MediaConvert · (b) the streaming provider's VOD | **(a) for clips, (b) for live replays** (deleted after the replay window). No R2, no storage SDK (`not-built-yet.md`). | ADR | |
| CD-4 | Client dependencies not in HeroUI Native Pro | emoji: (a) fixed reaction set, no picker · (b) a picker dependency; video: `expo-video` | **(a) fixed set of 6 reactions** for v1 (no dependency); `expo-video` (Expo first-party) for playback. | ADR (expo-video) | |
| CD-5 | Live replay window | none · 7 days · 30 days | **7 days**. | — | |
| CD-6 | Can athletes under 18 comment or react? | (a) no, view only · (b) react only · (c) react and comment | **(b) react only**. Comments from minors to an adult audience widen safeguarding exposure; reactions don't carry text. | DSL view | |
| CD-7 | Pre-moderation default | off · on for new academies | **Off**, with the blocked-words filter and report threshold on; each academy may switch on. | — | |
| CD-8 | Who may post | staff with `community.post` (coach, head coach, admin, owner) · also guardians | **Staff only** for v1 (owner note: "staff posts, guardians / adult athletes comment"). | — | |
| CD-9 | Release gate | ship with the module flag off until App Store 1.2 and Play UGC answers are submitted | **Yes**; flag `community` stays `pilot: false` until the store answers are filed. | Owner (store consoles) | |
