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

Refreshed on the build box on 17 Nov 2026 at `6b3cd466d` (branch `claude/platform-foundations-c7c5a4`, which
sits on the encore-gen kit since `16a20235c`). Node tests of the repository's tools run on the box; the service
(Encore) tests run on the testbed through the check lane, or one service at a time with `lane-test`.

### Proven by a real run

Run on the box on 17 Nov 2026 at `6b3cd466d`. Each result is the last line the command printed.

- The tools' own tests pass.
  Evidence: `pnpm repo:check:test`: tests 290, pass 290, fail 0. `pnpm gen:contract-part:test`: tests 130, pass
  130, fail 0. `node --test tools/scripts/gen-service.test.mjs tools/scripts/gen-tool-table.test.mjs
  tools/scripts/service-shape.test.mjs`: tests 228, pass 228, fail 0.
- The repository checks run and nothing blocks.
  Evidence: `node tools/scripts/repo-check.mjs --limit=0`: `total 1280: 0 error, 226 warn, 1054 info; 0 blocking`.
- No wire difference against the branch head.
  Evidence: `node tools/scripts/api-compat.mjs --base HEAD`: `api-compat: zero wire differences since HEAD`.
- Every generated file is current.
  Evidence: `cd services && node scripts/gen-client.mjs --check`: the typed client `is current`;
  `pnpm gen:hooks:check`: `hooks-generator: ok (102 files up to date)`; `pnpm gen:contract:check`: `current: 1175
  contract methods in 74 interfaces`; `pnpm settings:gen:check`: `settings.ts is current (310 keys)`;
  `node tools/scripts/gen-service.mjs --all --check`: 16 declared services up to date; the catalogue, events,
  services map, add-on facts, field classes, tool table and contract parts `--check` current.
- Two reviews by the check lane passed: check-3 PASS at `884167a0f` and PASS at `2567c6518` (reports under
  `/work/state/checks/results/`), the second resolving the BLOCK at `94df677` (seven generator tests, fixed in
  `1f2ac2eb7` and `bd98055c0`).

### Not proven

- The service (Encore) tests of the converted and changed services: facilities, calendar-sync, activity,
  notifications (`order.test.ts` in each), the audit actor kind (`actor-kind.test.ts`, migration 3), the
  Assistant's agent-actor writes, the shared test suites (`services/lib/testing`). They need Encore's databases.
  Check: `lane-test <service>` one at a time, then the full suite on the testbed.
  Blocked on 17 Nov: `lane-test academy/facilities` stopped before any test with `duplicate migration identifier
  "27_operator_sign_in.up.sql"` (identity has `27_operator_sign_in` from the set-aside wip commit `3d480f40e` and
  `27_realm_sessions`; `fix/green-base-2026-11-17` has both too). Encore migrates every database first, so no service
  test runs until identity renumbers one of them.
- The vitest suites of the packages (`@academorix/api` hooks and contract tests, `@academorix/domain`) and the type
  checks of every workspace: `pnpm verify` on the testbed.
- The console, mobile, operator and oversight screens that use the regenerated hooks and contract parts (names and
  signatures are identical by a TypeScript-checker listing, but no screen ran).
- That no tenant can read another's rows (the isolation tests) and that the migrations apply (audit's
  `3_audit_actor_kind`): test runs, on the testbed.
- Whether Stackra would run Academorix's services: no Stackra source is on this box (only
  `core/packages/developer/gen/README.md`), so nothing about Stackra was checked.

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
