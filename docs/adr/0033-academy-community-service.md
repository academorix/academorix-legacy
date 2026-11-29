# 0033 — Academy community: a new service `services/comms/community`

- Status: Proposed (built on `feat/community`; the owner asked for the build on 2026-11-11)
- Date: 2026-11-11
- Deciders: owner (to confirm); drafted by Claude
- Spec: [`apps/docs/src/internal/specs/055-academy-community`](../../apps/docs/src/internal/specs/055-academy-community/design.md) · row 15.41

## Context

The academy community (feed, 24-hour stories, comments, reactions, shares, live sessions) is
user-generated content about and around children. Messaging already holds the rules for private
contact (guardian copied on staff ↔ under-18 threads, no staff delete, 7 y / 2 y retention, DSL
oversight). The question (CD-1) was whether community content joins messaging or gets its own
service.

## Decision

1. **A new academorix service, `services/comms/community`, with its own database** (`community`),
   RLS ENABLE + FORCE on every tenant table, tenant and scope from `AuthData` only.
2. **Messaging stays the only private channel.** The community service has no direct message, no
   private reply and no member-to-member thread; a reply is one level deep and visible to the
   post's audience.
3. **Rules live in `@academorix/domain` (`community/`)** as pure functions; the service loads
   facts and asks the domain. This is also what makes the rules testable without a database.
4. **Facts come from their owners**: guardians, ages and photo consent from safety's care read
   model; photos from the files service; notifications through `emitIntents`; a `child_safety`
   report through safety's own `raiseConcern`.
5. **Content is never hard-deleted by a person.** Remove sets a state; purges (retention, story
   expiry, erasure) are the only deletes.
6. **The module flag `community` is off in production** and the server refuses every exposed
   call while it is off for the academy.

## Consequences

- One more service and database to migrate, back up and erase (tenant erasure and account
  erasure handlers ship with it).
- Safety's care read model gains one field (`photoConsent`); files gains one purpose
  (`community_media`) with an EXIF-free derived variant; config gains a module-flag read.
- Placement test: product-specific (academy audiences, safeguarding rules) → academorix, under
  `comms/` beside messaging and marketing.

## Rejected

- **Inside messaging**: different audience model (scope tree, not thread members), different
  retention and moderation; would put public-to-the-academy content beside private threads.
- **On `services/platform/activity`**: that is staff workspace commentary on records, never read
  by families.
