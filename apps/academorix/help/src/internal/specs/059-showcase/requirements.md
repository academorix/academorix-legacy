# Requirements Document — Spec 059 Showcase

## Intake

**Problem:** An academy wants to make good-looking pieces from its own season (a "Player of the
week" poster, a match-day collage, a short vertical clip for the community) without exporting
children's photos to a design app on a staff member's phone, where nobody can check consent and
nothing can be taken down. The public add-on page (`/pricing/add-ons/showcase-studio`) already
promises the shape: five formats (vertical, square and landscape video, a collage, a photo set), two
places a piece can go (the academy community and the academy website's News), "Social channels:
never", "Consent is checked again when you publish, and on every view" and "A withdrawn yes: the
figure is deleted at once". This spec turns those promises into rules the build must keep.

**Issue:** ACA-896 (console revamp row R1-99; boards `ProductionMap`, `ProductionHome`,
`ProductionEditor`, `ProductionClip`, `ProductionCollage`, `ProductionOutput`, `ProductionQueue`).

**Risk class:** critical. Showcase reads photos of minors and writes new images and videos of them.
A rendered output is a new copy of a child's likeness, so every rule about consent, names and
take-down must reach the output, not only the source.

**Lifecycle path:** full spec, in three parts.

1. **This file and `decisions.md`** (agent work, done now): what Showcase may read, who may appear,
   what an output may never carry, and how a take-down reaches every rendered output.
2. **The renderer decision** (owner): which renderer, where it runs, the licence and the worker
   spend (`decisions.md` SC-1). Nothing is built before it.
3. **`design.md` and the build** (after SC-1 and the `Production*` boards): Showcase home, editor,
   clip, collage, output and the render queue on the chosen renderer, using consented media only,
   through the ACA-893 `MediaPicker`.

## Discovery

**Current behaviour (27 Nov 2026):**

- No Showcase service, table, endpoint, screen or renderer exists. The console revamp map holds
  R1-99 ("Showcase: no service and no renderer (Remotion on our own workers in the UAE, by the
  owner's earlier word)"); the owner's 16 Nov answers say Showcase is built before launch.
- The only Showcase code is the brand lockup ("Showcase by Academorix",
  `apps/academorix/mobile/src/components/ui/lockups.ts`) on the mobile player card share picture
  (`share-card-picture.tsx`). That share card is **out of scope**: it keeps its own rules
  (`cardShareDecision`, `publicShareName`).
- **Media library (ACA-893, branch `feat/tri1-files-media-2026-11-26`, not on `development` yet):**
  `services/platform/files/src/modules/files/actions/media-library.action.ts` lists only `community_media`, `goal_photo` and
  `staff_official_photo` files that are attached, clean and derived, each read through its owner
  service's own consent check (`communityMediaShown`, `goalPhotosShown`, `staffPhotosShown`). It
  signs only the 256 / 1024 px EXIF-free derived copies (5 minutes, private bucket). A take-down
  (`takeDownMedia`, or `takeDownOwnedMedia` from an owner service on a family's consent withdrawal)
  sets `hidden_at` at once, so the file is signed for nobody on any route, and the objects are
  deleted after `files.media.takedownDays` (default 30). `copyLibraryMedia` copies a derived WebP
  into a `community_media` or `activity_attachment` slot with `media_source_id`, so a take-down of
  the source reaches the copy. The console `MediaPicker` is the one picker for every upload slot.
  Rule in `services/platform/files/AGENTS.md`: "Never add a purpose to the library without a
  ruling."
- **Consent:** the Consent Centre (`packages/academorix/domain/src/core/safety/consent.ts`) holds
  `photo`, `video` and `marketing` per child, opt-in (no decision = no). `canShowInMedia(athlete,
  entries, media, purpose)` already combines them: photo or video consent, plus marketing consent
  for a marketing purpose. People's every-guardian photo consent (`effectiveConsents`, one guardian
  refusing wins) still applies.
- **Community (spec 055)** is the model to follow: tagged athletes or an explicit "no athletes
  shown"; a clip needs an explicit Video "yes" (CD-20); a withdrawal holds the post; names of
  tagged children are shown to staff and that child's family only; public channels get text only
  (CD-22) because a child's picture must never become a public, unsigned link.
- **Stylised avatars (row 12.25):** an `avatar_render` exists only with photo consent, is never
  photoreal, and is deleted with the provider copy on withdrawal. The add-on page says the
  stylised figure appears "on the card, Coach Studio boards and the family app. Never on the
  website".
- **Website News:** the academy website has no News section yet (`services/sites/website`,
  `services/academorix/comms/marketing`); the add-on page promises it as the second place a piece can go.

**Repository topology (expected; `design.md` confirms after SC-1):** a Showcase service (placement
`decisions.md` SC-11, with an ADR); `services/platform/files` (a new `showcase_output` purpose and
the library read); `services/academorix/care/safety` (consent read and the `safety.consent-changed` topic);
`services/academorix/comms/community` (publishing to the community through its own gates);
`services/sites/website` / `services/academorix/comms/marketing` (News, only after SC-6);
`packages/academorix/domain` (the Showcase rules as pure functions); `packages/academorix/api`
(hooks); `apps/academorix/console` (`d/showcase/`); the render worker (SC-1); `packages/figentra/i18n`.

**Dependencies:** ACA-893 (media library and `MediaPicker`) landed on `development`; the owner's
renderer decision (SC-1); the `Production*` boards from the design lane (Opus or Fable, never
Sonnet; SC-12); a DPIA addendum signed before the module is on in production (SC-9).

**Constraints:** `AGENTS.md` rules 1–11 and its PII table (row "Showcase"); `apps/academorix/help/src/internal/standards/ui.md`;
`tenancy.md` (tenant from the session, scope a view filter); data residency (personal data stays in
the academy's data region); `secrets.md` (a renderer key is a `secret()` set by a human).

## Introduction

Showcase is the academy's own studio for making pieces from media it already holds with consent. A
**Piece** is a layered design (photos, the academy's crest and colours, words, a ribbon) rendered
into one or more **Formats** and sent to at most two **Destinations**. It is staff-only, never
public in itself, and never sends a picture of a child anywhere a consent does not cover.

**Users:** the Maker (staff with `showcase.edit`), the Publisher (staff with `showcase.publish`),
the Guardian (consent holder), the Adult Athlete (18+, their own consent), the DSL, the Platform
Operator (turns the module on).

**Business outcome:** an academy makes on-brand season pieces in minutes, inside the product; no
child appears in a piece without the consent that destination needs; a withdrawn consent or a
take-down removes the child from every rendered output, not only from the source photo.

**In scope:** what Showcase may read; who may appear; names and text in outputs; the render queue's
data rules; outputs' storage, signing and retention; destinations; take-down propagation;
permissions, flag, audit, analytics and notifications.

**Out of scope:** the renderer's choice, hosting and spend (SC-1, owner); screen design (the
`Production*` boards); the mobile player card share picture; any social-channel destination (never,
SC-7); face recognition or automatic tagging; voice-over or music with lyrics naming anyone;
Ads and Media day (their own specs).

**Measurable success:** a piece showing a child without the destination's consent can't be
rendered, published or viewed (1.4, 3.1, 3.3). No output carries an under-18's name in any form, in
pixels, text, file name or metadata (4.1–4.4). A take-down or withdrawal hides every output carrying
that child or source within 5 minutes and cancels every queued render that uses it (6.1–6.3).

## Glossary

| Term | Definition |
| --- | --- |
| Piece | A Showcase project: a layer list (photos, crest, colours, words, ribbon), the shown athletes, chosen formats and destinations. Drafts belong to the academy, scope-bound like any record. |
| Source Item | A file a Piece uses: a media library item (`community_media`, `goal_photo`, `staff_official_photo`), the academy's own `brand_logo`, or a stylised figure (`avatar_render`, SC-2). Always the derived copy, never an original. |
| Shown Athlete | An athlete who appears in a Piece: inherited from the source (a community post's tags, a goal photo's athlete, a stylised figure's athlete) plus any the Maker adds. |
| Format | One rendered shape: vertical video 9:16 (1080 × 1920), square video 1:1 (1080 × 1080), landscape video 16:9 (1920 × 1080), collage (one big, three small, 1080 × 1080), photo set (up to 10 slides). Each in English or Arabic (Russian when the academy's languages include it). |
| Render Job | One queued request to make one Format of one Piece. Carries ids and the layer list, never a name. |
| Output | The file a Render Job makes (purpose `showcase_output`, private bucket, signed URLs only), with its list of Source Items and Shown Athletes. |
| Destination | Where an Output goes: the academy community (through spec 055's gates) or the website's News (SC-6). Never a social channel, never a public file link. |
| Name-free | Carries no athlete's name in any form: full, first, last, the under-18 display form ("Sara A."), initials, a nickname held on the record, in any script. |
| Take-down | A source's `hidden_at` (ACA-893), a consent withdrawal, an archived or erased athlete, or a community post removed or held for child safety. |

## Requirements

### Requirement 1: What Showcase may read

**User Story:** As a guardian, I want Showcase to use only pictures I already agreed to share, so
that a new image of my child is never made from something I never allowed.

#### Acceptance Criteria

1. THE Showcase service SHALL read media only through the ACA-893 media library (the console `MediaPicker`, server-side `media-library.ts`), and SHALL accept as a Source Item only `community_media`, `goal_photo` and `staff_official_photo` items the library lists, the academy's `brand_logo`, and (SC-2) a current `avatar_render`.
2. THE service SHALL never read `medical_media`, safety or document files, `match_video`, `highlight_clip`, `highlight_reel`, `trial_clip`, `skill_clip`, `story_media`, `avatar_model`, an export, or any original upload; IF a Piece names another purpose, THEN THE service SHALL refuse with `failed_precondition` and add nothing. Adding a purpose needs a ruling recorded in `decisions.md` (SC-3).
3. THE service SHALL use only the library's derived, EXIF-free copies (the 1024 px WebP for layers, the 256 px copy for thumbnails), never an original.
4. THE service SHALL re-check every Source Item through the library's owner-service consent check at four moments: adding it to a Piece, queueing a Render Job, publishing an Output, and every read of an Output; a check that fails or can't be answered SHALL count as no (fail closed).
5. THE Maker's tenant and scope SHALL come from the session (`AGENTS.md` rule 10); a Source Item of another tenant SHALL answer `not_found`, and one outside the Maker's scope SHALL not be listed.

### Requirement 2: Who may appear

**User Story:** As an academy, I want Showcase to tell me who is in each piece and whether they may
be, so that I never publish a child without consent.

#### Acceptance Criteria

1. EVERY Piece that has a photo or a stylised figure SHALL carry its Shown Athletes, or an explicit "no athletes shown" confirmation recorded with who and when; THE service SHALL refuse to render a Piece with neither.
2. THE Shown Athletes SHALL include every athlete the Source Items carry (a community post's tags, a goal photo's athlete, a stylised figure's athlete); the Maker can add athletes but never remove an inherited one.
3. EACH Shown Athlete under 18 SHALL need, for the Destination and Format chosen: photo consent (people's every-guardian answer and the Consent Centre's; an explicit no in either wins); for a video Format also an explicit Consent Centre Video "yes" (no decision = no, as spec 055 CD-20; SC-4); for the website also an explicit Consent Centre Marketing "yes" (`canShowInMedia(…, "marketing")`). An adult athlete decides for themselves under the same rules.
4. A staff member SHALL appear only through their approved, current `staff_official_photo`.
5. THE editor SHALL show each Shown Athlete's consent state per Destination from the server's answer only (`AGENTS.md` rule 5); refusals SHALL be given as counts and reasons, and the names of children SHALL be shown only to staff who may already see them.
6. A stylised figure SHALL never appear in an Output going to the website (SC-2), as the add-on page promises.

### Requirement 3: Render, view and publish only while consent stands

#### Acceptance Criteria

1. WHEN a Render Job is queued, THE service SHALL run Requirements 1.4 and 2.3 for every Source Item and Shown Athlete, and SHALL refuse with `failed_precondition` and the count of reasons if any fails.
2. WHEN a Render Job starts on the worker, THE service SHALL check again (a consent can change while a job waits), and SHALL cancel the job if anything fails, keeping no partial file.
3. WHEN anyone reads an Output (preview, editor, community, website), THE service SHALL check again and SHALL sign the file for nobody once any check fails.
4. WHEN an Output is published, THE service SHALL publish it through the Destination's own rules: to the community as a community post by the Publisher, through spec 055's tag, consent, audience and moderation gates (the Output's Shown Athletes become the post's tags; the post's audience is never wider than any Source Item's own audience); to the website only as SC-6 allows.
5. THE service SHALL never send an Output, or a link to it, to a social channel, Buffer, an email attachment, a push notification or any third party (SC-7).
6. An Output that shows a child SHALL not be downloadable (SC-5); a "no athletes shown" Output may be downloaded by the Publisher, and the download is audited.

### Requirement 4: No minor's name in any output

**User Story:** As a guardian, I want no picture or video of my child to carry my child's name, so
that a shared image never tells a stranger who my child is.

#### Acceptance Criteria

1. NO Output SHALL carry the name of any athlete under 18 in any form (full, first, last, the under-18 display form "Sara A.", initials, a nickname held on the record), in any script, in any layer: words, the name plate, a ribbon, a caption, subtitles, alt text or a slide title.
2. THE name plate and ribbon SHALL use team or group words from `terminology()` and the sport (for example "U10 Boys", "Player of the week"), never a person; a shirt number MAY appear only on an Output going to the community.
3. THE service SHALL check every text layer, caption and alt text against the academy's athletes before queueing a Render Job, publishing and saving a Piece, on normalised text (Arabic marks, tatweel, hamza and letter forms unified; Russian ё → е, Latin look-alikes read as Cyrillic; case and punctuation ignored, as spec 055 CD-23 and CD-22 do), and SHALL refuse with `failed_precondition` and a count, never the matched name.
4. NO Output SHALL carry a name in its file name, its download name, its container or image metadata (EXIF, XMP, IPTC, MP4 / QuickTime title, artist, comment or chapter tags), its object key or its public id; the worker SHALL write outputs with metadata stripped, and an Output's name SHALL be `showcase-<output id>-<format>.<ext>`.
5. An adult athlete MAY be named only with their own explicit Marketing "yes" and only on an Output going to the website; a staff member MAY be named on an Output that uses their approved official photo.
6. Render Jobs, the worker's logs, the queue screen, audit entries, analytics events and notifications SHALL carry ids, counts and fixed sentences only, never a name or a text layer.

### Requirement 5: The render queue and outputs

#### Acceptance Criteria

1. A Render Job SHALL carry the tenant id, the Piece id, the Format, the language, the layer list with Source Item ids (not URLs) and the requesting member's id; the worker SHALL fetch each Source Item's derived copy itself, through files, after the checks in Requirement 3.2, on a link valid for at most 5 minutes.
2. THE renderer SHALL run inside the academy's data region; no Source Item or Output SHALL reach a third-party render service unless that service is listed in `apps/academorix/help/src/internal/policies/sub-processors.md` and covered by the DPIA addendum (SC-1, SC-9).
3. THE worker SHALL keep Source Items and intermediate frames only for the life of the job, in scratch storage deleted when the job ends, fails or is cancelled.
4. Outputs SHALL be stored as `showcase_output` files in the private bucket, signed for at most 5 minutes after the checks in Requirement 3.3, never on a public URL and never in `brand-assets`.
5. EACH Output SHALL record its Source Items and Shown Athletes (`showcase_output_sources`), RLS ENABLE + FORCE, so a take-down finds every Output that carries a source or a child.
6. THE queue SHALL show each job's state (queued, rendering, done, failed, cancelled, taken down) with a fixed reason; a failed job SHALL be retried at most twice and then marked failed.
7. A plan's render allowance and the worker spend SHALL be settings and plan limits decided with SC-1, never a constant in code.

### Requirement 6: Take-down reaches every rendered output

**User Story:** As a guardian who withdraws consent, I want every piece made with my child gone,
so that my decision covers the copies too.

#### Acceptance Criteria

1. WHEN a Source Item is taken down (ACA-893 `hidden_at`, by `takeDownMedia` or `takeDownOwnedMedia`), THE service SHALL within 5 minutes mark every Output whose `showcase_output_sources` include it as taken down, sign it for nobody, cancel every queued or running Render Job that uses it, and remove the item from every draft Piece (the editor shows "A photo in this piece was taken down").
2. WHEN a Shown Athlete's consent is withdrawn (people's photo consent or the Consent Centre `photo`; `video` for video Formats; `marketing` for website Outputs, through `safety.consent-changed`), or the athlete is archived or erased, THE service SHALL within 5 minutes do the same for every Output and Render Job that carries the athlete and that consent covered, and SHALL take down the athlete's stylised figure in every Piece.
3. WHEN a community post an Output came from is removed, or held, reported or escalated for child safety, THE service SHALL take down every Output carrying its media.
4. A taken-down Output that was published SHALL be withdrawn from its Destination in the same step: the community post made from it is taken down through spec 055's withdrawal path, and a website News item drops it from the next page build and the site cache is purged (SC-6).
5. A taken-down Output SHALL never be re-rendered automatically without the child or source; a Maker may make a new Piece. A take-down is final, as ACA-893's is.
6. THE objects of a taken-down Output SHALL be deleted after `files.media.takedownDays` (default 30), recorded in `object_cleanup`; an Output under an open safeguarding case or community child-safety review SHALL be kept, hidden, until the DSL closes it (spec 055 CD-19).
7. THE academy's owners and admins SHALL be told in a fixed sentence with no name ("A Showcase piece was taken down because a consent changed"), and the take-down SHALL be audited with the actor (or `system`), the reason code and ids only.
8. A failed hand-off (community, website, cache purge) SHALL be retried by a job every 15 minutes until it lands; the Output stays signed for nobody meanwhile.

### Requirement 7: Permissions, module flag and rollout

#### Acceptance Criteria

1. `showcase.edit` (make Pieces and queue renders) and `showcase.publish` (publish an Output) SHALL be new permissions in `@academorix/iam`, in the owner and admin bundles; `showcase.publish` SHALL be restricted (never through `*`, an API key or support access), as `community.publish_external` is (SC-10).
2. Reading the library through Showcase SHALL not need `media.manage`; Showcase SHALL list the same items the library would, through the same checks, and SHALL never offer a take-down (that stays `media.manage`).
3. THE module flag `showcase` SHALL be off in production (`pilot: false`) and the server SHALL refuse every Showcase call while it is off; THE console SHALL hide every entry point (SC-9).
4. THE flag SHALL be switched on for an academy only after the renderer is chosen and wired (SC-1), the DPIA addendum is signed (SC-9) and the `Production*` boards are built.

### Requirement 8: Console screens (after SC-1 and the boards)

#### Acceptance Criteria

1. THE console SHALL build Showcase home, editor, clip, collage, output and the render queue (`d/showcase/`) from the `Production*` boards, with HeroUI / HeroUI Pro and theme tokens, light and dark, RTL, accessible labels on every pressable, and real en / ar / ru strings (`apps/academorix/help/src/internal/standards/ui.md`).
2. EVERY media slot in Showcase SHALL use the ACA-893 `MediaPicker`; no other upload or picker SHALL exist in Showcase, and a Maker can't upload a new photo of a person through Showcase.
3. THE editor SHALL show consent state, refusals and the name check's result from the server's answer only.
4. EVERY Output SHALL have alt text, name-free (Requirement 4.1), required before publishing.

### Requirement 9: Retention, audit, analytics and notifications

#### Acceptance Criteria

1. Draft Pieces SHALL be deleted after 180 days without an edit; unpublished Outputs after 30 days; published Outputs follow their Destination (a community post's life; the website item's life) and are deleted 30 days after it ends.
2. THE service SHALL audit Piece creation, render, publish, download and take-down with ids, format, destination and counts, never a text layer, a caption or a name.
3. Analytics events (`showcase_piece_created`, `showcase_render_queued`, `showcase_output_published`, `showcase_output_taken_down`) SHALL carry catalogued props only (format, destination, counts, reason code), no person, athlete or content.
4. Notifications ("Your render is ready", "A render failed", the take-down notice) SHALL be fixed sentences with no name, caption or media.
5. Erasing an athlete SHALL take down every Output carrying them (Requirement 6.2); erasing an academy SHALL delete every Piece, Output and job.
6. THE Showcase service AGENTS.md SHALL carry a PII table, every tenant table SHALL have `tenant_id`, RLS ENABLE + FORCE and an `isolation.test.ts`, and the root `AGENTS.md` row "Showcase" SHALL stay true.
