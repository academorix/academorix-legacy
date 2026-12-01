# Spec 059 — Showcase decisions

`requirements.md` sets the rules. Each question below is answered with the safest sensible option,
stricter being the default for children (as spec 055 does). Rows marked **Owner** wait for the
owner; nothing that depends on them is built or guessed. Rows marked **Lead** are agent
recommendations the lead or owner may change later as a setting or a small change.

| # | Question | Decision or recommendation (27 Nov 2026) | Why | Who decides |
| --- | --- | --- | --- | --- |
| SC-1 | The renderer: which one, where it runs, the licence, the worker spend | **Not decided. Nothing is built before it.** The owner's earlier word (console revamp map R1-99) was Remotion on our own workers in the academy's data region. Remotion needs a paid company licence for a company of our size (check the current terms at remotion.dev before buying), and its workers cost money per render minute. Whatever is chosen must meet `requirements.md` 5.1–5.3 and 5.7: in-region, no third-party render cloud seeing media unless it is a listed sub-processor covered by the DPIA, scratch deleted per job, spend and allowance as settings and plan limits. A managed render cloud outside the data region (for example a provider's Lambda in another region) is **not** acceptable for children's media without a new DPIA. | Licence and spend are company money; hosting decides where children's media travels. | **Owner** |
| SC-2 | Which sources Showcase may read | **The three ACA-893 library purposes (`community_media`, `goal_photo`, `staff_official_photo`), the academy's `brand_logo`, and a current `avatar_render` for community Outputs only.** Never on the website: the add-on page promises the stylised figure is "never on the website". Always the derived copy. | The library already holds only consented media and re-checks it on every list; one gate is easier to keep true than two. | Lead (a new purpose needs a ruling, as `services/platform/files/AGENTS.md` says) |
| SC-3 | Video sources (community clips, highlight reels, match video) | **None in v1.** Video Formats are made from still photos (motion, crops, transitions). Community clips (Cloudflare Stream) and video-analysis highlight reels keep their own audiences and are not in the library; reading them would need the library extended by ruling, the Video consent rule and the video DPIA (`dpia-video-analysis.md` §14). | Each of those has a narrower audience (a reel: the featured child's family only) that a Showcase Output would widen. | Owner, if wanted later |
| SC-4 | Does a video Format made from photos need Video consent? | **Yes: Photo consent and an explicit Consent Centre Video "yes" (no decision = no)** for every child shown in a vertical, square or landscape video. Collages and photo sets need Photo consent only. | A moving piece is video to a family reading the Consent Centre; spec 055 CD-20 already treats "no decision" as no for video. | Lead (stricter default) |
| SC-5 | Downloading an Output | **No download of an Output that shows a child.** A "no athletes shown" Output (crest, words, a pitch with nobody on it) may be downloaded by a Publisher, audited. | A file on a phone can't be recalled; the take-down promise ("deleted at once") only holds while every copy stays inside. | Lead; the owner may relax it for adult-only pieces |
| SC-6 | The website News destination | **Off until the owner rules on public delivery.** A website page is public, so a child's picture there is a public link, which spec 055 CD-10 and CD-22 refused for the community. If the owner turns it on: every child shown needs Photo and an explicit Marketing "yes" (and Video for video), no stylised figure, no shirt number, a take-down drops it from the next page build and purges the site cache (Requirement 6.4), and the page serves only the rendered Output, never a source. The website has no News section yet. | The add-on page promises News; the privacy cost of public images of children needs the owner's word, not an agent's. | **Owner** |
| SC-7 | Social channels | **Never**, for any Output with a person in it. The add-on page says "Pictures and clips of children never go to social channels". A text-only post stays the community's CD-22 path. | Public promise. | Decided (public promise) |
| SC-8 | Names in outputs | **No under-18 name in any form, anywhere in an Output** (pixels, text, file name, metadata). Team or group words name the piece. An adult athlete only with their own Marketing "yes" and only on the website; staff on their approved official photo. Shirt numbers on community Outputs only. | A rendered picture travels further than a record; a name on it tells a stranger who a child is. | Lead |
| SC-9 | Module flag and DPIA | **Module flag `showcase` off in production (`pilot: false`), on in staging with seeded fake media only.** On per academy only after SC-1 is wired, a DPIA addendum for Showcase (rendering new images and videos of minors; the renderer as a processor if any) is signed, and the boards are built. The owner's 16 Nov answer holds Ads and Media day off until their privacy assessment; Showcase follows the same rule because it renders children's likeness. | Critical risk class. | **Owner** (signs the DPIA addendum; confirm Showcase follows the Ads / Media day rule) |
| SC-10 | Permissions | `showcase.edit` (owner, admin; a marketing role if the academy makes one) and restricted `showcase.publish` (owner, admin; never through `*`, an API key or support access). Showcase reads the library without `media.manage` but never offers a take-down. | Publishing a child's likeness is the risky step; making a draft is not. | Lead |
| SC-11 | Where Showcase lives | **A new service `services/comms/showcase`** with its own database (Pieces, Render Jobs, `showcase_output_sources`), and a new files purpose `showcase_output`. ADR written with `design.md`, after SC-1 (the worker's shape depends on the renderer). | Comms is where the community and the website's words live; Showcase publishes to both. | Lead (ADR at build time) |
| SC-12 | The `Production*` boards | Owed by the design lane (Opus or Fable, never Sonnet): `ProductionMap`, `ProductionHome`, `ProductionEditor`, `ProductionClip`, `ProductionCollage`, `ProductionOutput`, `ProductionQueue`, each showing the consent state, the "no athletes shown" confirmation, refusals as counts, and the taken-down state. | `apps/academorix/docs/src/internal/standards/ui.md`: no screen without its board. | Design lane |
| SC-13 | Take-down timing | **Within 5 minutes** for every Output and job carrying the source or child, through the `hidden_at` signal and `safety.consent-changed`, with a 15-minute retry job for hand-offs. Objects deleted after `files.media.takedownDays` (30) unless under safeguarding review. | Matches spec 055 3.2 and ACA-893. | Lead |

## What is built (ACA-896 spec; ACA-2483 build, 29 Nov 2026)

- This spec, `design.md` and ADR 0082 (SC-11: `services/comms/showcase`, sources only through the
  media library, an in-region renderer seam).
- The service, the render queue and worker, the still renderer (collages and photo sets, sharp, on
  our own workers, no metadata), outputs as private `showcase_output` files, publishing to the
  community through its own gates, download for nobody-shown files only, the take-down within 5
  minutes, retention and erasure; `showcase.edit` / restricted `showcase.publish`; the `showcase`
  module flag (off in production, on in staging).
- The console's home, editor, output and render queue from the `Production*` boards, through the
  one `MediaPicker`. SC-2 v1 reads the three library purposes only: the academy crest and the
  stylised figure are not offered as pictures yet (the brand's type and volt draw the frame).
- `apps/academorix/docs/src/internal/policies/dpia-showcase-addendum.md`: the draft for the owner's signature (SC-9).
- Requirement 6.6's review hold (SC-13, spec 055 CD-19), after the ACA-2483 verification: a taken-down output
  whose community post is under an open report, a child-safety hold or an escalation is kept, hidden, with its
  objects in files (`holdShowcaseOutputs`) until the review closes; closing starts the 30-day window. Lists asked
  of files and community go in chunks under their 500 cap, and an athlete missing from people's capped list is
  unknown, so no take-down acts on an answer cut at a cap.

## What waits

- SC-1 (owner): the Remotion company licence; then its adapter beside the still renderer turns on
  the clip kind and the three video formats (`VIDEO_RENDERER`). Until then the video formats are
  refused before anything is queued, with the reason shown.
- SC-6 (owner): the website's News destination (`WEBSITE_ENABLED`).
- SC-9 (owner): sign the DPIA addendum, then switch `showcase` on per academy.
- `ProductionClip` (cutting a moment from match video) stays out: SC-3 keeps video sources out of v1.
