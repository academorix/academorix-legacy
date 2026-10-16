# 0026 — Event versioning: dual publish, consumer cut-over, removal

- Status: Accepted
- Date: 2026-10-16
- Deciders: REMAINING-TASKS 14.20 (engineering decision; no owner input needed)
- Refines: `services/README.md` ("Events"), `docs/standards/backend-events.md`; feeds 14.22 (the check moves into `figentra encore compose`)

## Context

69 Pub/Sub topics carry facts between services (`athlete-registered`, `grant-changed`, …). Every
message already has `version: 1` and the header comment of each `events.ts` says "a breaking change
is a new topic (`…-v2`), never an edit". Nothing else was written down or checked: not how the old
and new topic overlap, when a consumer moves, who removes what, or how a reviewer sees that a
`-v2` topic has no predecessor. Encore requires literal `new Topic(...)` declarations, so the
rules have to be enforced on the source text.

Options considered:

1. **One topic, versions inside the payload.** Consumers branch on `version`. Rejected: Encore
   delivers the same message type to every subscriber, so a breaking change breaks every consumer
   at once, and there is nothing to retire.
2. **A new topic per breaking version, both published for a while** (what the header comments
   already say). Consumers move one at a time; the old topic has an end date.

## Decision

**What is breaking.** Removing or renaming a field, changing its type or meaning, making an
optional field required, or changing what a `kind` / `status` value means. Adding an optional field
is not breaking: it stays in the same version (the existing "additive" comments in
`people/events.ts`). If in doubt it is breaking.

**Naming.** The topic name carries the version: `athlete-registered` is v1, `athlete-registered-v2`
is v2, `-v3` after that (never `-v1`). The message type carries `version: N` with the same N
(`AthleteRegisteredV2 { version: 2; … }`). A private single-service queue (a fan-out hop, an
internal job) has no `version` and says `@internal-queue` in its type's doc comment.

**Lifecycle of a breaking change** (the owner of the topic drives it):

1. **Introduce and dual publish.** Add the v2 topic and type. The v2 type's doc comment says
   `@supersedes athlete-registered`. The v1 type says `@deprecated`, `@successor athlete-registered-v2`
   and `@sunset YYYY-MM-DD` (the day everything must be gone). The publisher builds one message per
   version from the same fact and sends both with `publishVersions([versioned(v2Topic, v2), versioned(v1Topic, v1)])`
   (`@academorix/backend-kit/event-publish`): **the same `dedupeKey` on every version**, every leg
   attempted even if one fails, a failed leg throws so the outbox / workflow step retries the whole
   call. Retrying is safe because consumers dedupe on `dedupeKey`.
2. **Consumer cut-over.** Each consumer replaces its v1 `Subscription` with a v2 one in one change
   (handlers are idempotent upserts, so a short overlap processes a fact once). A consumer never
   stays on both. The consumer's row in `docs/standards/backend-events.md` names the version it
   reads. The check prints a warning for every subscription still on a deprecated topic.
3. **Removal.** When no subscription on v1 is left, a first release removes the v1 publish leg
   and builder; a second release deletes the v1 topic and type once its queue has drained.
   The v2 type keeps its `@supersedes` line as history (v2 is not "v1 renamed": the line records
   what it replaced). The sunset day is chosen so both releases fit before it; **after the sunset
   day the check fails** until the old topic is gone, naming the consumers still subscribed.

**The check.** `validateEventVersions()` (`@academorix/backend-kit/event-versions`, pure, source
text in, problems out) enforces, per topic: kebab-case name with no `-v1`; the message type exists
and its `version` equals the version in the name (unless `@internal-queue`); a v2+ topic
`@supersedes` exactly the previous version's topic; while the predecessor is still declared it is
`@deprecated` with `@successor` = the next version, a real `@sunset` date, and a successor that
exists; a topic name is declared once; nothing outlives its sunset. `services/scripts/events-check.ts`
runs it over `services/**` and is part of `pnpm --filter @academorix/backend lint`
(`events:check`). `figentra encore compose` (CI agent, 14.22) adopts the same rules and reads the
same doc-comment tags, so the script retires when compose ships.

## Consequences

- A breaking change costs one new topic, one extra publish leg, one subscription swap per consumer
  and two small cleanup releases; no consumer breaks on the day the owner ships v2.
- The 69 topics all pass today; six private queues now carry `@internal-queue` (their doc comments
  became JSDoc so the tag is read).
- The check reads source text: a `Topic<…>` whose message type is not an `interface` / `type`
  declared in `services/` is reported, not guessed. Subscriptions are matched by the topic's
  exported constant name (`new Subscription(athleteRegistered, …)`), so an aliased import is not
  seen; the sunset rule still fails the build on the date.
- No fixed minimum overlap is imposed: the owner picks the sunset day, after every consumer's
  cut-over has reached production.

## Revival trigger

Revisit if a topic ever needs to be consumed by something outside the app (publishing `@figentra/*`
packages, 14.10–14.14), which needs a public deprecation window; or if Encore adds schema-aware
subscriptions that make per-version topics unnecessary.
