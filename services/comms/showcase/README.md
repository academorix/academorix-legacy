# showcase

The academy's studio (spec 059): collages and photo sets made only from photos the media library
holds with consent, rendered on our own workers in the academy's data region, published to the
academy community through its own gates, and taken down everywhere within 5 minutes when a
picture is taken down or a consent changes.

| File | What |
| --- | --- |
| `api-pieces.ts` | pieces, their pictures, the library as Showcase reads it, the home figures |
| `api-render.ts` | the render queue: queue, list, cancel, try again |
| `api-outputs.ts` | outputs: the piece's files, publish to the community, download (nobody shown only) |
| `checks.ts` | the check of a piece at each moment (consent, names, pictures, destinations) |
| `renderer.ts` | the renderer seam and the still renderer (sharp) |
| `worker.ts` | the worker: claim, check again, render, store, settle |
| `takedown.ts` | the take-down: events, the 5-minute sweep, hand-offs, the review hold |
| `retention.ts` | drafts, unpublished and taken-down outputs (never a held one) |
| `roster.ts`, `media.ts` | the live reads of people, safety, files, community, development |

Behind the `showcase` module flag: off in production until the video renderer is wired (SC-1)
and the Showcase DPIA addendum is signed (SC-9); on in staging with the demo academy's media.

Removal: this service has no flag-only behaviour to remove; when the flag is retired the module
is simply on for every academy that bought the add-on.
