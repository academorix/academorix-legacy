# Event versioning — v1 → v2 without breaking a subscriber

Row 14.20. Applies to every cross-service `Topic` in `services/**`. Who publishes and subscribes to
what: `backend-events.md`. Enforced by `tools/scripts/event-versions.mjs` (runs in the backend's
`lint`; `pnpm events:check` / `pnpm events:test` at the root).

## The rules

1. **Every payload carries `version: N`** as a literal type (`version: 1;`) in an interface declared
   in the same `events.ts` as its topic. Subscribers switch on nothing — a topic carries one version.
2. **Additive changes stay on the same topic and version**: a new optional field, a new enum value
   subscribers already tolerate (they ignore unknown values). Anything else is breaking: a renamed,
   removed or retyped field, a field becoming required, changed meaning of an existing value.
3. **A breaking change is a new topic** `<name>-vN` with payload `<Type>VN { version: N }`, never an
   edit of the old one. Its JSDoc names the predecessor: `@supersedes <name>` (the topic name of
   version N-1). Versions do not skip.
4. **Internal job topics** (only the owning service publishes and subscribes — fan-out hops, work
   queues) are exempt and say so with `@internal-job` in the JSDoc above the topic. They change
   freely inside one deploy.

## The three steps (one PR each, each one deployable on its own)

| Step | Publisher (owner) | Subscribers | Check state |
| --- | --- | --- | --- |
| 1. **Dual publish** | declares `thing-changed-v2` (`@supersedes thing-changed`) and publishes **both** v1 and v2 for every change, in the same transaction / outbox flush. v2 keeps the same `dedupeKey` as v1. | unchanged — still on v1 | both topics declared; v2 points at v1 |
| 2. **Consumer cut-over** | unchanged | each subscriber moves its `Subscription` to v2, one PR per subscribing service. The subscription name changes (`<svc>-on-thing-changed-v2`) so Encore creates a fresh one; dedupe by `dedupeKey` makes the overlap safe. | unchanged |
| 3. **Removal** | stops publishing v1 and deletes the v1 topic + interface; the tag becomes `@supersedes thing-changed removed`. Only after `backend-events.md` lists no v1 subscriber and v1's backlog is drained. | — | v2 stands alone, marked `removed` |

Update the topic's row in `backend-events.md` at every step (payload column gets the v2 shape;
subscribers column moves as they cut over).

## What the check rejects

- a topic whose payload interface is missing here or has no literal `version` (unless `@internal-job`);
- `…-vN` whose payload is not `version: N`; a `version: N ≥ 2` payload on an unsuffixed topic;
- a v2+ topic without `@supersedes`, or whose predecessor is neither declared in the file nor marked
  `removed`, or is marked `removed` while still declared, or is not version N-1;
- a v1 topic with `@supersedes`.

## encore-compose

When services move to `figentra.yaml` (`docs/plans/define-app.md` → "Manifest additions", row 14.22),
compose applies the same validation from the manifest: each event declares `version`, and a version
≥ 2 declares its predecessor. Until then this script is the gate.
