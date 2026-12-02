# 0082 — Showcase: one service in comms, an in-region renderer seam, still renders now, video through Remotion later

- Status: Proposed (written with the build, ACA-2483; the renderer licence and spend stay the owner's, SC-1)
- Date: 2026-11-29 (written as 0073, renumbered 0082 on 30 Nov: 0073 is the video-analysis ADR on CPU in Doha)
- Deciders: the owner (SC-1, SC-6, SC-9); the build lane (placement and the seam, SC-11)
- Spec: `apps/academorix/docs/src/internal/specs/059-showcase` (`requirements.md`, `decisions.md`, `design.md`)

## Context

Showcase renders new pictures of children from photos the academy already holds with consent. The spec keeps the
renderer, its hosting, licence and spend for the owner (SC-1). The owner's earlier word (console revamp map R1-99,
the 14 Nov product decisions) is Remotion on our own workers in the academy's data region, with the company licence
bought when the first version starts. The Remotion packages are not in the lockfile, the licence is not bought, and a
build lane can't add a dependency offline. The pieces that need no video (collages and photo sets) need no Remotion:
they are still pictures.

## Decision

1. **A new service, `services/comms/showcase`**, with its own database (pieces, their pictures, render jobs, outputs,
   `showcase_output_sources`, hand-offs; every table RLS ENABLE + FORCE). Comms, because it publishes to the
   community. Product `showcase` in the placement table.
2. **Sources only through the media library.** Showcase never stores a URL or a byte: a picture is a library item by
   id, checked through the library (`files.libraryMediaShown`) at every moment the spec names, and its derived
   1024 px copy is read for a render only (`files.libraryMediaContent`, a 5-minute equivalent with no link at all).
3. **A renderer seam inside the service** (`renderer.ts`): a renderer takes resolved picture bytes and the words of one
   language and answers files in memory. Nothing goes to an outside render service, nothing is written to disk, every
   file is written without metadata.
4. **Still renders now, with sharp** (`StillRenderer`): collages and photo sets, the brand's type and volt. It is in
   the lockfile, runs on our own workers in the data region and needs no licence or sub-processor.
5. **Video later, through Remotion on our own workers** (the owner's word). Until the licence is bought and the
   adapter is added beside `StillRenderer`, `VIDEO_RENDERER` is false: the console offers the clip kind disabled
   with its reason and the server refuses video formats before anything is queued (`video_renderer_off`). Fallback
   if the licence terms change: Revideo (MIT), behind the same seam.
6. **Outputs are private `showcase_output` files**, signed for 5 minutes only by Showcase after its own checks, never
   by the generic download route. A take-down hides them with every copy (the community copy included) through
   files' own take-down path.
7. **The website's News stays off** (`WEBSITE_ENABLED`, SC-6) until the owner rules on public delivery; the community
   is the one destination.

## Consequences

- Collages and photo sets work end to end now; video formats wait for one owner purchase and one adapter.
- Render spend is a setting (`showcase.render.monthlyAllowance`, `showcase.render.concurrency`, platform scope) until
  the plans price Showcase; rendering never stops at the allowance.
- The module flag `showcase` stays off in production until the DPIA addendum (`apps/academorix/docs/src/internal/policies/dpia-showcase-addendum.md`)
  is signed and the owner switches it on per academy.
