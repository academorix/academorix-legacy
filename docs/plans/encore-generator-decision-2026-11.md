# Encore generator: one page for the owner (17 Nov 2026)

**Decided 17 Nov (typed in the build-box session): option B, with the freeze exception, waves one commit per service; `defineEntity` stays out; deploy description is `runway.yaml`.** The page below is what the decision was taken on.

Branch `feat/encore-gen-pilot-2026-11-16`. Nothing is pushed or merged. Full study: `docs/plans/encore-generator-study-2026-11.md` (section 13 has
the waves and the proof; every number below comes from `git log`, the generator's test output, `/work/handover/reports/` and
`/work/state/checks/results/`; "not verified" marks what none of those show). How to use the tools: `tools/scripts/README-gen-service.md`.

## Where it stands (night of 17 Nov 2026)

- **Decided:** option B. ADR 0050 is amended and ADR 0019 superseded (`5a451d4b4`).
- **Built and committed on the branch, not landed:** the generator and the kit; **12 services declared and generated**: structure `9ef442c1f`,
  wallet `49917b74e`, forms `7530160a7`, onboarding `0f32c2679` (+ `06422a572`), verification `de4abd48b`, ocr `3db2c6c93`, person-registry `743e49ca3`,
  webhooks `152576123`, wearables `3944c0379`, attendance `a8d99ade7`, documents `5b7422f2f`, front-desk `346438e14`. Together they have 181 endpoints:
  61 generated, 120 hand-written because they cannot keep today's order or need a shape the generator does not write.
- **The lead's order of 17 Nov evening:** the pilot service and new services only; **no existing service is converted before launch.** The 12 stay on
  the branch; the lead decides what, if anything, lands. Several are HIGH RISK for a landing (documents, wearables, verification, person-registry,
  ocr, onboarding, wallet, webhooks: identity documents, signatures, provider secrets, money payloads), though none changes data handling.
- **Checked (check-3):** PASS `5619edd60` (review only) and PASS `2f505da11` (report `/work/state/checks/results/20261117-190353-encore-gen.md`):
  the wire inventory (151,067 facts) and the event catalogue (1,847 facts) are identical to the base, `gen-service --all --check`,
  `api:compat --strict`, `repo:check` and the backend typecheck pass. HIGH RISK because the range includes the emergency-alert change. Not yet checked:
  `dfb335a58`, `9f099dff1`, `4fb15f97e`, `314db976c`, `59425bcad`, `806ed7475`, `3501a36bd`. No full suite or browser test has been run on the branch.
- **ADR 0050 amended**, **audit and reports** conversions saved as a patch outside git (nothing committed), **competition and community held, not started**.

### What the first real test runs showed (17 Nov, `lane-test`, one service at a time)

Mostly the lane's own test text, not the services: an order test that sent no idempotency header (Encore refuses it before any handler), spies that
recorded refused attempts, calls not awaited. Fixed for eight services (`d97eadbf3`, then six commits `75a67f5b7` to `b345541bc`); after them forms 31,
wallet 22, ocr 49, verification 72, webhooks 45, onboarding 38, wearables 41 and person-registry 31 tests pass. Two other causes:

- **Database collisions between parallel runs.** Two `lane-test` runs at once (or another lane's `encore test`) drop each other's test databases for a
  moment; 12 of the 16 failures on documents vanished on a re-run with no change. Rule: one run at a time per worktree.
- **A defect of one conversion.** A subscription moved into a generated file is not registered in an `encore test` process, so a test that waits for a
  delivery never gets one. Found on `care/documents` (its existing live-publish test fails; the commit is blocked until fixed; the service is carved out
  and the defect is not fixed at `4fb15f97e`) and on `platform/onboarding` (fixed in `06422a572` by writing the subscription back by hand). The generator
  does not refuse this yet.

The four carved-out services (structure, attendance, front-desk, documents) still carry the old order-test text; fix texts are written for the move window.

### P1: the emergency alert (care/safety) found while testing

The "stack overflow" was not reproduced; the four `emergency-fanout` tests fail by timeout because `platform/notifications` delivers about one recipient every
0.23 to 0.4 s on the loaded box, and the coach's send request waited for the first 500 (75 to 82 s). The lead chose option (a) (first chunk 50, the rest by
the job; who is alerted, in what order and with what text unchanged), built in `c0c0b70af`. Proven for 1, 49, 50, 51, 499, 500 and 501 guardians
(7 of 8 sizes pass: one alert per recipient, same set, same order, same dedupe keys). The send now answers in 13 to 23 s on a loaded box, **not the under 10 s
the lead asked for**; the time to the last recipient is unchanged (about 20 minutes for 5,000). The 5,000 case showed that the hand-off job outlives its
subscription's default ack deadline, so Pub/Sub delivers it again while it runs: the alert dedupe keeps that from becoming a second alert, but it wastes work.
Recommended and not done: an ack deadline of at least 10 minutes on that subscription, or option (b), batching in notifications, which is the real fix.
Landing is HIGH RISK (safeguarding) and waits for the build-box session and the owner; the emergency tests must run on the unloaded testbed, one file at a time.
Report: `/work/handover/reports/encore-gen-p1-emergency-fanout-2026-11-17.md`.

### What is open

1. The lead's call on what, if anything, of the 12 lands before launch (none by the standing order).
2. P1: first chunk 50 as built, a smaller first chunk (about 20), or straight to (b); the ack deadline of the hand-off subscription; the 5,000 re-run.
3. The documents defect (subscription in a generated file) and a generator refusal for it.
4. The next check request (`dfb335a58`, `9f099dff1`, `4fb15f97e`, `314db976c`, `59425bcad`, `806ed7475`, `3501a36bd`).

lane-test results: see hand-over.

---

## The page the decision was taken on (written 17 Nov morning; kept as it was)

Branch `feat/encore-gen-pilot-2026-11-16`, three pilot commits on top of the study.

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
