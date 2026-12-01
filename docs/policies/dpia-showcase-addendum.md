# DPIA addendum — Showcase (spec 059)

Status: draft for the owner's signature (SC-9). Written with the build (ACA-2483, 29 Nov 2026). Until it is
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
| Processors | None new. Rendering runs inside Academorix on our own workers in the academy's data region (ADR 0082). A future Remotion renderer runs the same way, self-hosted; no render cloud. |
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

## Decision

Residual risk: low, with the measures above. Sign-off: ______________________ (owner), date ____________.
