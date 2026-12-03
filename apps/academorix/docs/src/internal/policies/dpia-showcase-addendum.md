# DPIA addendum — Showcase (spec 059)

Status: signed by the owner on 2026-12-03 (SC-9); counsel review to follow. Written with the build (ACA-2483, 29 Nov 2026). Until it is
signed, the `showcase` module stays off in production; staging runs it with the demo academy's fake media.

Base assessment: `dpia-pilot-child-data.md` and `dpia-academy-community.md`. This addendum covers what Showcase
adds: rendering new images of children from photos the academy already holds.

## Processing

| Item | Answer |
| --- | --- |
| Purpose | An academy makes collages and photo sets of its own season and shares them in its community. |
| Data | Library photo ids (community, goal check-in and approved staff photos), athlete ids shown, the piece's words (checked to carry no athlete's name), rendered files that may show children. No names, no faces recognised, no biometrics. |
| Subjects | Athletes (many under 18) shown in the photos; staff on their official photo. |
| Lawful basis | The academy's legitimate interest in its community, bounded by the families' consents: photo consent for everyone shown (people's every-guardian answer and the Consent Centre's; an explicit no wins); an explicit Video yes for video formats; an explicit Marketing yes for any public destination (none is on). |
| Recipients | The academy community audience the Publisher chooses, never wider than each photo's own audience. Never social channels, Buffer, email, push or third parties. |
| Processors | None new. Rendering runs inside Academorix on our own workers in the academy's data region (ADR 0082). Video runs the same way: our self-hosted renderer (sharp + ffmpeg) on our own workers, where the platform is hosted (Milan, Italy, for now), no third party; no render cloud (location words: the owner-signed interim EU hosting package of 3 Dec 2026, part 4 row 14, FIG-88, ACA-3137). |
| Storage | Outputs in the private bucket as `showcase_output` files, signed for 5 minutes after the checks. No public link. |
| Retention | Unpublished outputs 30 days; drafts 180 days untouched; published outputs for the life of their community post; taken-down files deleted after the files retention window (30 days), kept hidden while under safeguarding review. |

## Risks and measures

| Risk | Measure |
| --- | --- |
| A child appears without consent | Checked when a photo is added, when queued, when rendered, when published and on every read; fail closed. |
| A withdrawn consent leaves copies behind | Every output records what it carries; a take-down hides every output, its community copy and post within 5 minutes; hand-offs retried every 15 minutes. |
| A child's name travels with a picture | The words are checked against the roster on normalised en / ar / ru text before saving, rendering and publishing; files carry no metadata and are named by ids. |
| A file leaves the academy | An output showing anyone can't be downloaded; downloads of empty pictures are audited. |
| Over-wide audience | The post's audience may not be wider than any photo's own; the community's own gates run on publish. |
| Staff misuse | Making is `showcase.edit`; publishing is restricted `showcase.publish` (owners and admins), never through support access or an API key; every write is audited with ids only. |

## Owner acceptance (SC-9)

Signed by the owner on 2026-12-03 (SC-9, FIG-88). The accepted text:

> I accept the processing described in the Showcase DPIA addendum. Showcase lets an academy make
> collages and photo sets, and later short videos, from photos it already holds of its own athletes,
> many of them under 18. It reads only derived, EXIF-free copies of community, goal check-in and
> approved staff photos. It writes new still images now. It writes video only through our
> self-hosted renderer (sharp + ffmpeg, no third party), switched on per academy (showcase.video.enabled);
> until then video formats are refused. Rendering runs
> on our own workers in the academy's data region. No render cloud and no new processor are used. A
> new processor would need a new addendum first. Nothing from Showcase is used to train any AI model,
> and no face is recognised. Outputs are private files on 5-minute signed links. They go only to the
> academy's own community, to an audience no wider than each photo's own audience. Staff with
> `showcase.edit` make pieces. Only owners and admins publish (`showcase.publish`). No output goes to
> a social channel or a third party, and an output that shows a person can't be downloaded. Every
> child shown needs the photo consent Showcase already checks: every guardian's answer and the Consent
> Centre's, where an explicit no wins. A video format also needs an explicit Video "yes". A public
> destination would also need an explicit Marketing "yes", and none is on. No child's name may appear
> in any output. Unpublished outputs are kept 30 days. Untouched drafts are kept 180 days. Published
> outputs are kept for the life of their community post. A take-down or a consent withdrawal hides
> every affected output within 5 minutes, and the files are deleted 30 days later unless a
> safeguarding review holds them. With these measures I accept the residual risk as low. The
> `showcase` module stays off in production until the renderer is wired (SC-1) and I switch it on
> for each academy.

## Decision

Residual risk: low, with the measures above. Sign-off: signed by the owner, 2026-12-03 (SC-9, FIG-88); counsel review to follow.
