# The unit standard tools (lane member-standard, 17 Nov 2026)

What each `pnpm units:*` command does, the gates a move must pass, and the rules the moves taught. The standard itself is `docs/plans/member-standard-2026-11.md`; the counts behind it are in `docs/plans/member-standard-inventory-2026-11.md`; the lane's state and next steps are in `docs/plans/member-standard-handover-2026-11-17.md`.

## Commands

| Command | What it does | Writes? |
|---|---|---|
| `pnpm units:inventory` | Counts, from source text, what every service holds (files, endpoints, topics, subscriptions, cron jobs, databases, migrations, tests, secret names) and what it imports from other services. `--doc` prints the tables of the inventory document. | no |
| `pnpm units:check` | Scores every service, app and worker against the unit standard (root files, `src/modules`, names, test placement, headers, TSDoc) and prints one table. Declared differences are not faults; files that must stay at a service root are not faults; `apps/console` is listed as owned by another lane. `--unit <key>` lists every rule, `--format json` for tools. Report-only. | no |
| `pnpm units:propose-map <domain>/<service>` | Drafts a complete module map from the file contents (endpoint files into `actions` or `queries`, entities into `models`, subscriptions into `listeners`, stateful files into `services`, pure ones into `functions`, tests beside their subject). Generated files, `service.declaration.ts`, `field-classes.ts` and migrations stay at the root. | with `--out` |
| `pnpm units:maps` | Reports for every map under `docs/plans/member-standard-maps/` whether it is reviewed, valid against the files on disk, free of blocked readers and needless stubs; lists services with no map. A map goes stale (refused) when its service changed since the review. | no |
| `pnpm units:move <domain>/<service>` | Moves one service by its reviewed map (dry run unless `--apply`): `git mv`, rewrites every relative import, re-export, dynamic `import()`, `vi.mock` and the file strings of encore-gen's declarations, adds contract headers, leaves thin re-export stubs for readers it may not edit, reports old paths that appear as strings (`--rewrite-paths`), renames shard weights (`--rename-weights`), warns about moved files that read their own folder, and proves no endpoint, topic, subscription, cron job, database, secret or migration count changed. It edits only files under `services/`. | with `--apply` |
| `pnpm units:wave <domain>/<service>` | For a service the encore-gen kit reached: applies the map, regenerates with `gen-service`, compares the generated surface and the typed Encore client with their state before, keeps at the root any file whose type Encore would rename, retries, then formats, runs `guard-queries`, scores the unit and commits ONE reversible commit. | commits |
| `pnpm units:split <domain>/<service>` | Runs encore-gen's `declaration-to-actions` codemod (layout `modules`) on a kit service as one proved commit: one `<name>.action.ts` / `<name>.query.ts` per endpoint under `src/modules/<module>/`. Same gates as the wave. | commits |
| `tools/scripts/wave-snapshot.mjs` | Writes the normalised typed Encore client or the generated surface of a kit service to a file, for comparing before and after. | the file |

## Gates of a move (all must hold, or the wave resets its own change)

1. `gen-service <service> --check` exits 0 (the generated root files are what the declaration says).
2. `gen-service <service> --surface` is equal before and after.
3. `encore gen client` output is byte-identical before and after (normalised app slug).
4. `guard-queries` is green and still covers at least 63 endpoint files.
5. Every relative import resolves; the wire facts (endpoint names, methods, paths, topics, subscriptions, crons, databases, secrets, migration count) are identical.
6. The pre-commit hooks pass (format, lint, secrets, commit message).
After a wave: `box-heavy -- pnpm --filter @academorix/backend typecheck > file 2>&1` must show only the known base errors (five on 17 Nov: two in `encore.dev`, one each in `iam/custom-roles.ts`, `support/ops-platform.ts`, `support/operator-console.ts`), none in a moved service.

## Rules the moves taught

- **Encore names a client type by the directory that declares it.** A file that declares a type used in an endpoint signature, including an unexported request interface, must stay in the service's root directory, or the typed client changes (`types.X`, `services.X` namespaces appear). `entities.ts` stays too: the generator reads `./entities.ts` there. The wave finds these files by their effect on the client.
- **Test helpers keep the names the lint rule exempts** (`test-world.ts`, `testing.ts`, `test-fixtures.ts`, `test-recordings.ts`); a renamed helper fails the pre-commit lint.
- **A file another lane reads as text by path stays where it is** (a stub cannot help a reader that matches file content); a reader that imports it is rewritten if it is under `services/` and reported if it is not.
- **Run a wave with its output going to a FILE** (`node tools/scripts/move-wave.mjs <service> > log 2>&1`), never through a pipe, and never kill its parent shell: a closed pipe kills it mid-move. If a wave dies, `git status` shows a half-move; reset only that unit's changes after checking every changed path belongs to it.
- **A service moves only after the encore-gen kit reached it**, one commit per service, from a clean tree, and not while a product move window is open or for the services the lead named.
- **Never run a generator bare**: `api:inventory` and `structure-inventory` write tracked files unless given `--check` or `--stdout`.

## Where things are

Tools: `tools/scripts/unit-inventory.mjs`, `unit-check.mjs`, `propose-map.mjs`, `check-maps.mjs`, `move-unit.mjs`, `move-wave.mjs`, `split-wave.mjs`, `wave-snapshot.mjs`, `lib/move-engine.mjs`, `lib/encore-databases.mjs`; their tests are in `__tests__/` beside them (`pnpm units:check:test`, `units:move:test`, `units:maps:test`, `units:wave:test`, `databases:test`). Reviewed maps: `docs/plans/member-standard-maps/<domain>-<service>.json`. TypeScript role presets for the apps: `tools/typescript-config/`.
