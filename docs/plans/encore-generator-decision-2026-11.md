# Encore generator: one page for the owner (17 Nov 2026)

**Decided 17 Nov (typed in the build-box session): option B, with the freeze exception, waves one commit per service; `defineEntity` stays out; deploy description is `runway.yaml`.** The page below is what the decision was taken on.

Branch `feat/encore-gen-pilot-2026-11-16`, three pilot commits on top of the study. Nothing is pushed, merged, or accepted as an ADR.
Full study: `docs/plans/encore-generator-study-2026-11.md`.

## The service before and after: `academy/structure` (10 endpoints, one database, no money, no special-category data)

|                    | Before                                                                                                                                                      | After                                                                                                                                                                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Written by hand    | 1,022 lines, including 8 boilerplate files (205 lines) and the guard order repeated in 3 write endpoints                                                    | 924 lines: one `service.declaration.ts` (132) and plain handler functions (`tree.ts`, `custom-attributes.ts`)                                                                                                               |
| Generated          | nothing                                                                                                                                                     | 294 lines in the same 8 files plus the 5 exposed endpoints' wrappers, each marked `GENERATED` with a hash; a hand edit is refused by `--check`                                                                              |
| The order of a write | by habit in each handler                                                                                                                                  | written once by the generator: permission, key check, replay, transaction, audit only if something changed                                                                                                                  |
| The repository     |                                                                                                                                                             | **+196 lines** overall. This is not a line-count win: the gain is the enforced order and one declaration that feeds the catalogue and the AI manifest.                                                                      |

## The proof (run on the box)

- The typed Encore client (55,072 lines) and the events catalogue are **byte-identical** before and after; the endpoint catalogue and inventory are
  identical except where an endpoint's source file moved. Migrations, `encore.app`, the auth handler and every other service are untouched.
- Encore accepts the generated files; a surface script comparing every literal Encore reads (middlewares, database, keyspace pattern, topic,
  subscription, endpoint options) is **equal**. The generator is deterministic, 39 of 39 of its own tests pass.
- **Not yet run:** the service's own tests and the new order test. `encore test` needs an Encore login the box does not have; the check lane runs them once.
  If they fail, undo with `git revert 9ef442c1f` (one commit; no data or client step).
- New fact: Encore refuses a database whose name is not a string literal, even inside a helper (tested). So a "service kit" function cannot declare
  databases, keyspaces, topics or cron jobs; a generator must write those files. That is why option B has a generator and not only a kit.

## The cost for all services (judgement, not measurement)

About **400 agent-hours** in total: 45 services in six waves, leaf services first, about 352 hours of conversion plus about 50 hours of tooling; two
services at a time per lane. The pilot was too small to measure the per-endpoint time, so treat this as ±2×. Option A (adopt Stackra) was estimated at
200 to 300 person-weeks and changes the wire in 8 of 12 compared rows. Option C (no generator) costs about 15 to 20 hours and removes nothing.

## The decision I need from you

**Choose option B (the Academorix generator) and tell me when it may touch existing services.**

My recommendation: **B, now for new services only (Shop, Operations), and for existing services starting after the pilot academy is live**, wave 1 being
`webhooks`, `forms` and the other small leaf services (about 36 hours for the first ten). If you want it before launch, say so in words as a freeze
exception and I limit it to those ten.

Until you answer: nothing here merges, the three-service kit wave is not started, and ADR 0050 and 0019 (which today reject generating Encore code) are not amended.
Two smaller questions come with the answer: the name `defineEntity` is taken by MikroORM (I recommend no new function, keep the `field-classes.ts` side file),
and whether the deploy description should reuse the existing `figentra.yaml` files (I recommend yes).
