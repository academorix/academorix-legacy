# @academorix/cli

The `academorix` command line. One registry for every repo tool.

```bash
pnpm academorix help                      # all groups
pnpm academorix structure check --json    # the layout report
pnpm academorix meta list                 # the registry as JSON
```

## Layout

```
bin/academorix.mjs                 the executable (no logic)
src/core/commands/<group>/<name>.command.mjs   one command per file; src/core/commands/index.mjs is the table
src/core/                          runner, registry, argument parsing, plan/apply protocol
src/contracts/  src/config/  src/testing/
__tests__/                         mirrors src/
```

## Structure commands

`academorix structure <area> --plan | --apply | --check` (see `AGENTS.md`). The plan is committed under
`.generated/structure/` so the owner reviews it before it is applied.

## Seeding (`academorix db seed`, ACA-2849)

```bash
academorix db seed local [--fresh] [--no-snapshot] [--yes]
academorix db seed <staging-gcp|staging-aws> [--fresh] [--world demo|review|testers] [--remove]
```

- **Local.** A snapshot of every local service database (one `pg_dump` per database, kept in
  `~/.cache/academorix/seed-snapshots/<key>/`, `ACADEMORIX_SEED_CACHE` moves it) is restored in parallel
  (cap 6) when one matches the key: a hash of every migration, seeder and demo-data file under `services/`.
  After each restore the row count of every table is compared with the count taken at dump time; a mismatch
  falls back to a full load. No snapshot, or `--fresh`: `encore db reset --all`, then the existing
  `services/scripts/seed-dev.mjs` (needs `encore run`), then a new snapshot. Both paths replace what the local
  databases hold, so they ask you to type `local` (`--yes` or `SEED_RESET_CONFIRM=local` answers it).
  With `ACADEMORIX_DEMO_PASSWORD` set the run never restores or writes a snapshot (a password is not kept).
  Needs `encore` and the PostgreSQL client tools (`pg_dump`, `pg_restore`, `psql`).
- **Staging.** Runs `seed-env.sh` (the `/ops/seed-demo` and `/ops/reset-demo` endpoints, same key handling and
  wipe confirmation as before) and prints the run time beside the previous run of that environment and world.
- Production is refused. `deploy seed-env`, `deploy seed-staging` and `deploy seed-world` stay until the
  workflows that call them move to this command.
