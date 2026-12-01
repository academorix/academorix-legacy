# showcase — agent guide

The academy's studio (spec `apps/academorix/docs/src/internal/specs/059-showcase`, ADR 0082). Read the spec's
`requirements.md`, `decisions.md` and `design.md` before changing anything here. Risk class:
critical: it reads photos of minors and writes new images of them.

## Rules

1. **Sources only through the media library.** A picture is a library item (`community_media`,
   `goal_photo`, `staff_official_photo`) by id; its bytes come from `files.libraryMediaContent`
   (the derived, EXIF-free copy) for a render only. Never an original, never another purpose,
   never a URL stored. A new source purpose needs a ruling in `decisions.md` first. A staff photo
   whose staff member has not acknowledged the photo notice line (ACA-683, setting
   `staff.photo.requireAcknowledgement`, on by default) is never offered, added, rendered or
   published (`familyListing`, `showcase_staff_photo_notice_pending`; unknown counts as waiting);
   the take-down sweep reads the staff listing (`listedItems`) and never acts on that wait. A
   PUBLISHED output carrying such a photo (ACA-683 #8c, ACA-2964, platform flag
   `staffPhoto.hideUnacknowledgedPublished`, off everywhere until the adversarial verify) is hidden
   from families by the same 5-minute sweep (`noticeHides`: files holds its community copies,
   `outputs.notice_hidden_at`), never deleted or taken down, and restored by itself once nothing it
   carries waits (or the flag is off); audited `showcase_output.notice_hidden` / `notice_restored`
   with ids only. The console's views of the output are unchanged.
2. **Check at every moment** (`checks.ts`, `worker.ts`, `api-outputs.ts`): adding a picture,
   queueing, the worker's start, publishing, every read. Fail closed: a read that can't be answered
   is a no. The take-down sweep is the one exception: it acts only on answers it got (final).
3. **No name in any output.** Words, captions and alt text are checked against the roster
   (`showcaseNamesInText`) before saving, queueing, rendering and publishing; refusals are counts.
   No name is stored, logged, audited or notified; output files are named
   `showcase-<output id>-<format>.<ext>` and written without metadata.
4. **Destinations:** the academy community only, through `community.createPost` as the Publisher.
   The website's News is off (`WEBSITE_ENABLED`, SC-6). Never a social channel, Buffer, email,
   push or any third party. An output showing a child is never downloadable.
5. **Take-down is final and fast:** `takedown.ts` within 5 minutes (events + the 5-minute sweep),
   hand-offs retried every 15 minutes, nothing re-rendered automatically. Never act on a list cut
   at another service's cap: ask in chunks under it (`inChunks`), and an athlete a capped roster
   leaves out is unknown. An output whose community post is under review is held, hidden, with
   its objects (`files_hold`), until the review closes (requirement 6.6, CD-19).
6. **Renderer in region:** `renderer.ts` runs in this service on our own workers. No outside render
   service unless it is on `apps/academorix/docs/src/internal/policies/sub-processors.md` and covered by the DPIA addendum. The
   video formats wait for the Remotion adapter (`VIDEO_RENDERER`, SC-1).
7. **Permissions:** `showcase.edit` makes pieces and queues renders; restricted `showcase.publish`
   publishes and downloads (owners and admins; never `*`, an API key or support access).

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Pieces: title, words, captions, alt text (checked name-free), shown athlete ids, the "no athletes shown" confirmation (who, when) | `pieces` (RLS ENABLE + FORCE) | `showcase.edit` staff; the console names athletes from the roster it may already read; deleted 180 days after the last edit unless published |
| Pictures of a piece (library file ids and owner records) | `piece_sources` | ids only; marked taken down when the library stops listing them |
| Render jobs (format, language, the layer list of ids and words, requester) | `render_jobs` | never a URL or a name; failures are closed words |
| Rendered outputs (files that may show minors) and what each carries (`showcase_output_sources`: picture ids, athlete ids) | `outputs`, `showcase_output_sources`; files in `services/platform/files` (`showcase_output`, private bucket) | signed for 5 minutes only after the checks; hidden with every copy on a take-down; unpublished deleted after 30 days |
| Hand-offs a take-down owes (hide, community removal, review hold / release) | `handoffs` | ids only |

Audit, logs, analytics and notifications carry ids, formats, destinations, reason codes and counts
only. Member erasure clears who made, changed, queued or published; tenant erasure deletes every
table (`erasure.ts`, `member-erasure.ts`).

## Verify

```bash
cd services && npx vitest run comms/showcase/renderer.test.ts   # pure
pnpm --filter @academorix/domain test -- showcase               # the rules
```

The Encore suites (`isolation.test.ts`, `migrations.test.ts`) run in CI.
