# State of the repository

Updated 2026-11-16 (build box, branch `chore/standardize-2026-11-16`). This file is the repo's current state and agent index (Stackra neutral template).

- **Product:** Academorix (pilot academy Oryx). pnpm 12.16.1 + Turborepo monorepo: `apps/*`, `services` (Encore.ts), `workers/*`, `packages/*`.
- **Standard:** the Stackra neutral preset (root layout, hooks, catalogs). Declared differences: Encore.ts services, HeroUI Pro, root `tests/`, `tsconfig.base.json` (see `package.json` `stackra.layout.allow` and `docs/standards/repository-preset.md`).
- **Versions:** every dependency version lives in `pnpm-workspace.yaml` (`catalog:` / `catalog:<name>`); `pnpm catalog:check` fails otherwise.
- **Where work stands:** `REMAINING-TASKS.md`. **Rules for agents:** `AGENTS.md`. **Build box, lanes, checks:** the build lane's hand-overs.

## Evidence

What is known about this repository, and how it is known. A line goes under "Proven by a real run" only
with the command that was run and what it printed, or the commit that holds the proof. Everything else is
under "Not proven", with what would prove it.

Written on the build box on 17 Nov 2026 at `1e1ba5e71` (branch `claude/platform-foundations-c7c5a4`), with
uncommitted work from other platform-foundations items in the tree. The box rule of that day allows only
scripts that read or generate files, the formatter, the linter and a quick typecheck of one package. No
test ran. Every test result is therefore under "Not proven".

### Proven by a real run

Run on the box on 17 Nov 2026. Each result is the last line the command printed.

- The repository checks run and nothing blocks.
  Evidence: `node tools/scripts/repo-check.mjs --limit=2` exited 0 and printed
  `total 647: 0 error, 184 warn, 463 info; 0 blocking`. 14 checks are registered in
  `tools/scripts/repo-check.mjs`; the findings come from `addon-manifest` (12), `api-catalogue` (491),
  `boundaries` (49), `events-catalogue` (7), `field-classes` (87) and `measures` (1).
- The wire contract has not changed since the baseline.
  Evidence: `node tools/scripts/api-compat.mjs` exited 0 and printed
  `api-compat: zero wire differences since f2180b7aec44cf3fcad892e68b9a69b0bdf18d3e`.
- The action catalogue matches the code: 1842 endpoints, 1241 exposed, 708 exposed writes.
  Evidence: `node tools/scripts/action-catalogue.mjs --check` printed `action catalogue up to date`; the
  counts are read from `docs/api/actions.json`. Commit `2071bb1f8`.
- The event catalogue matches the code: 120 topics, 259 subscriptions, 82 cron jobs, 44 services.
  Evidence: `node tools/scripts/event-catalogue.mjs --check` printed `event catalogue up to date`. Commit
  `984b3613e`.
- Strict public id types match `ID_PREFIX`.
  Evidence: `node tools/scripts/id-types.mjs --check` printed `id types up to date`. Commit `908d924e0`.
- The add-on facts match the code.
  Evidence: `node tools/scripts/addon-facts.mjs --check` printed `add-on facts up to date`. Commit `dbb6e4108`.
- The field-class table matches the code.
  Evidence: `node tools/scripts/field-classes.mjs --check` printed `field classes up to date`. Commit
  `3ae0814da`.
- The guide manifest matches its sources (35 anchors).
  Evidence: `node tools/scripts/guide-anchors-gen.mjs --check` printed `guide manifest up to date (35 anchors)`.
- The service map matches the two catalogues (44 services).
  Evidence: `node tools/scripts/services-map.mjs` wrote `docs/api/services.md: 44 services`, then
  `node tools/scripts/services-map.mjs --check` printed `service map up to date`. Written in F28.
- The extractor reads request and response types for almost every endpoint.
  Evidence: the plan's section 1 of `docs/plans/platform-foundations-2026-11-16.md` (1,805 of 1,843
  endpoints at `f2180b7ae`; the 38 others are raw or stream endpoints). Measured on 16 Nov, not run again today.

### Not proven

- Every test. No test ran on the box: no `node --test`, no vitest, no `encore test`, no Playwright, no
  `pnpm verify`. The check lane runs them once, at the end of the workflow.
  Check: `pnpm repo:check:test`, then `pnpm verify`.
- The script tests written for F28 (`tools/scripts/services-map.test.mjs`, 4 cases): written, not run; the
  check lane runs it.
- The earlier claims in the plan's log (`docs/plans/platform-foundations-2026-11-16.md`, section 8): "97
  script tests pass" and "128 script tests pass" are the log's own words from 16 Nov, before the box, not a run seen today.
  Not repeated here; the check lane runs them.
- The type checks of every workspace. Only a quick `tsc --noEmit` of one touched package is allowed on the
  box. Check: `pnpm typecheck` on the testbed.
- `docs/api/measures.json` is stale.
  Evidence: `node tools/scripts/measure.mjs --check` exited 1 and printed
  `docs/api/measures.json is stale: run \`pnpm measures\`.` The cause is other sessions' changes to
  `services/`, not F28. The build lane regenerates and commits it.
- The 12 `core-imports-add-on` warnings (all wearables: the core imports `../wearables/events`) are open.
  Evidence: `repo-check` output above. The build lane decides whether to fix or accept them.
- That the generated API client, hooks and settings file are current (`pnpm gen:client:check`,
  `pnpm gen:hooks:check`, `pnpm settings:gen:check`): not run, they start Encore or turbo.
- That no tenant can read another's rows (the isolation tests), and that migrations apply: both are test
  runs, so both belong to the check lane.
- F24 (the actor kinds in `AuthData`) is prepare-only until the sign-in-by-realm branch
  (`claude/signin-realms-48f164`, ADR 0057) lands. Nothing is built on it.
- `apps/oversight` has no `AGENTS.md` on this branch: the app is on another branch. F28's text for it is in
  the F28 report, to be put on that branch by its session.
- Whether Stackra would run Academorix's services. The study (`STACKRA-DECISION-2026-11-15.md`) ran the
  published 0.11.1 generator on a small service in a scratch copy and stopped at three points. No Stackra
  source is on this box (only `core/packages/developer/gen/README.md`), so nothing about Stackra was
  checked today.

### Look at Stackra again on 15 Dec 2026

The choice on 15 Nov was A: keep hand-written Encore, add local generators, shape the catalogue as a
Stackra manifest row (`STACKRA-DECISION-2026-11-15.md`, section 0). B is revisited on 15 Dec 2026 against
the four tests of its section 5.3. On 15 Nov the study found none of them met. Each is the owner's to run.

1. A Stackra service is deployed on Encore Cloud with a green gate that runs tests (OS, Tamo, Pay or core).
   How to check: on the Mac, open `STATE.md` in `stackra/core`, `platform/os` and `products/tamo` and read
   the deploy lines; open the app in the Encore Cloud dashboard and see that an environment holds that
   service; open the latest run of its gate in CI and see that a test step ran and passed. Met only if all
   three show.
2. The generated endpoint passes `Idempotency-Key` to the pipeline, and model migrations are generated
   (STA-1808).
   How to check: in a scratch copy, run `stackra gen` for a small service with one write endpoint and one
   model (the study used `platform/forms`). Search the emitted endpoint for `Idempotency-Key`; look for a
   generated SQL migration for the model. Or read the emitter source under `core/packages/developer/gen`.
3. One Encore app can hold both hand-written and generated services, or the HTTP gap between two apps is
   accepted in writing.
   How to check: in a scratch copy, put one hand-written and one generated service in one Encore app and
   run `encore check`; it must answer in under 300 seconds (the study's run gave no answer), then run
   `encore test`. Or look for a written acceptance (a decision record or the owner's message).
4. An adapter from Academorix's `AuthData` (tenant, grants, scope paths) to Stackra's `actor` exists and
   passes the isolation tests.
   How to check: search the repository for the adapter; run
   `pnpm --filter @academorix/backend test -- <service>` for a service wired through it and see tenant
   B unable to list, read, update or delete tenant A's rows.

To move to C (a rewrite) all of B must hold, and also: the pilot academy stable for 60 days, three services
converted with `node tools/scripts/api-compat.mjs` showing zero wire differences, and Stackra's own
`pnpm verify` green on the testbed for 14 days. Against A: if more than 15% of endpoints have request types
the extractor cannot resolve, B becomes better for new work; today 38 of 1,843 (2.1%) cannot, by nature, so
this is not triggered.
