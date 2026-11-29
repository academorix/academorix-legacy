# Repo layout: one layout for every Figentra repo

Adopted 19 Nov 2026 (owner approved the reorganising plan; ADR 0072 "One layout for every repo"). Every repo follows
the layout Figentra OS already uses, as written in Stackra's standard (`stackra/core/apps/docs/src/docs/standards/
structure.mdx` and `members.mdx`). Academorix copies the folders and file names exactly; only the small entry files
differ, because Academorix runs on Encore and the OS on Stackra.

This file is the rule. `docs/standards/repository-preset.md` keeps the root template, hooks and catalogs; where the
two differ on a folder, this file wins.

**Status of the move.** Stage 0 (this file, the report-only structure check, the docs tidy, `turbo.jsonc`, the
missing unit files) is done in small pieces now. Stage 1 (apps) and stage 2 (services and packages into modules)
are made by script in a move window the lead calls; until then the code below the root stays where it is, and the
structure check only reports. New code written before the window follows the rules below where it can without
moving existing files.

## 1. The repo root

Keep at the root (tools look only there): `README.md`, `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, `AGENTS.md`,
`CLAUDE.md`, `llms.txt`, `package.json`, `pnpm-workspace.yaml`, `turbo.jsonc`, `lefthook.yml`,
`mise.toml`, the lint and format configs, `.gitleaks*`, `osv-scanner.toml`, `runway.yaml` (when deploy units land).

Moves: `REMAINING-TASKS.md` to `docs/history/` (Linear is the work list); `policy.yaml` and `policy/licenses.yaml` merge into `runway.yaml`; `policy/cast-baseline.json` moves to `.generated/`.

**Root folders:** `apps/`, `services/`, `packages/`, `workers/`, `tools/`, `infra/`, `docs/`, `assets/`, `.agents/`,
`.claude/`, `.github/`. Nothing else.

## 2. Every unit: the files at its top

A unit is an app, a service, a package or a worker. Each has at its top:

| File | When |
|---|---|
| `package.json` | always |
| `turbo.jsonc` | always, with exactly one tier tag |
| `tsconfig.json` | always, extending one preset |
| `README.md`, `AGENTS.md` (with its PII table), `CHANGELOG.md` | always |
| `vitest.config.ts` | if it has tests; services also `vitest.int.config.ts` |
| `runway.yaml` | if it is deployed |
| `LICENSE` | packages only |

## 3. A service (example: `services/academy/attendance`)

```
encore.service.ts            the one Encore entry file; stays at the service root
README.md  AGENTS.md  SPEC.md  CHANGELOG.md  package.json …   (nothing else at the root)
assets/lang/{en,ar}/<module>.json
assets/seeds/<module>/*.json
src/service.declaration.ts   generator-managed services only (docs/standards/service-declaration.md)
src/infra/                   every Encore resource of the service, one file per kind:
                             database.ts (re-exports the database, see below), cache.ts, cron.ts,
                             buckets.ts, secrets.ts, topics.ts
src/database/
   database.ts               the one place the SQLDatabase is declared, beside its migrations
   migrations/               Encore keeps one numbered list per database: the one place we differ from
                             the OS, which keeps migrations per module
   orm.ts  entities/entities.ts  seeders/
src/config/*.config.ts       settings with defaults
src/contracts/{enums,types}/ + index.ts      what other services may use
src/modules/<module>/
   README.md
   actions/<name>.action.ts       writes (an Encore endpoint lives here)
   queries/<name>.query.ts        reads
   models/  schemas/  events/  listeners/  errors/  access/  constants/  enums/  types/  services/
   __tests__/<name>.<kind>.test.ts
```

### The database (ACA-2841, defect 8)

Encore 1.58.8 reads a `migrations` path as a folder at or below the file that declares the database. The database therefore cannot be
declared in `src/infra` while its migrations sit in `src/database`. The one form, for every service that has a database, is:

- `src/database/database.ts` declares it, next to `src/database/migrations/`, and holds nothing else:
  `export const db = new SQLDatabase("<name>", { migrations: "./migrations" });`
- `src/infra/database.ts` re-exports it and holds nothing else: `export { db } from "../database/database";`, so `src/infra` still lists
  every Encore resource of the service. The rest of the service imports the database from `src/infra/database`.
- no other file declares a database (`SQLDatabase.named("<other>")`, a read of another service's database, is not a declaration);
  no migration sits outside `src/database/migrations/`; no `db.ts` sits at the service root.

This amends the ACA-2841 acceptance text, which said the database is declared in `src/infra/database.ts`. `academorix structure check --strict`
(rule `service-database`: by path, and by the text of the two files) and `academorix structure services --check` accept exactly this form and
nothing looser. A generator-managed service gets both files from `gen service` (`core/gen/layout.function.mjs` is the table of places).

## 4. An app (example: `apps/console`)

```
src/main.tsx  src/env.d.ts
src/boot/        *.function.ts      start-up
src/build/       *.plugin.ts        build plugins
src/components/<name>/{<name>.tsx, <name>.props.ts, index.ts, __tests__/}
src/screens/<name>/ …               (or routes/, per framework)
src/constants/   *.constant.ts
src/functions/   *.function.ts      replaces lib/
src/stores/      *.store.ts
src/types/       *.type.ts
src/styles/      app.css, languages.css …
public/  assets/
```

- **Hooks:** `use-<name>.ts` sits beside the component that uses it, and moves to `hooks/` only once two or more
  files import it.
- **No `lib/`, `utils/` or `helpers/` folders.** A file goes in the folder for its kind.

### App names (Academorix)

| Today | Becomes | Why |
|---|---|---|
| `apps/ops` | `apps/ops` | it is called "Ops" everywhere: the ADR, the host name and the screens |
| `apps/cms` | `apps/cms` | it is the Sanity content editor; "Studio" means Coach Studio about 1,800 times |
| `apps/landing` | `apps/landing` | the OS name for the marketing site |
| `apps/console`, `mobile`, `oversight`, `sites`, `pitch`, `docs` | unchanged | they already match |

Package names follow the folder (`@academorix/ops`). Workers, hosts and cookies keep their live names until a
planned rename, so nothing breaks in production.

## 5. A package (example: `packages/figentra/settings`)

```
src/config/  src/contracts/ (+ index.ts)  src/core/{constants,functions,schemas,…}  src/testing/
assets/{lang,public}/
```

## 6. A worker (example: `workers/<name>`)

```
src/main.ts  src/constants/  src/functions/  src/interfaces/  src/types/
scripts/  runway.yaml  wrangler.jsonc  tsdown.config.ts
```

## 7. File names and tests

- **One export per file**, named `<name>.<kind>.ts`. The kinds (the OS list): action, query, model, schema, type,
  enum, error, event, listener, function, constant, config, settings, permissions, entitlement, migration,
  factory, seeder, service, driver, port, policy, plugin, props, store, context, interface, workflow.
- **Each file opens with the four-line file contract:** Purpose, Boundary, Runtime, Governing contract.
- **Tests sit in `__tests__/` beside their subject,** named after it (`create-grant.action.test.ts`). The tier goes
  in the name: `.int.test.ts`, `.contract.test.ts`, `.e2e.test.ts`.
- **`index.ts` is the only barrel name, and it never uses `export *`.**

## 8. Repo-level homes

| What | Home |
|---|---|
| Internal documents | `docs/` with fixed folders: `adr/`, `standards/`, `runbooks/`, `plans/`, `specs/`, `product/` (design, sales), `policies/` (legal, privacy), `history/` (reviews, audits, trains, old lists). No loose files. One `release/` folder (`releases/` merges into it). |
| The public help site | `apps/docs`. Internal documents never go there. |
| CI scripts | `ci/scripts` and `tools/ci` merge into `tools/ci/` (stage 1). Workflows stay in `.github/workflows`. When deploy units land, each unit gets its `runway.yaml` plus one root `runway.yaml`, and `ci/` disappears. |
| Agent setup | `.agents/` is the one home: agents (roles), hooks, rules, skills, specs, `roster.yml`, `models.yaml`. `.claude/` holds only `settings.json` plus generated copies. `.opencode/` is deleted. |
| The team | Role files for the build in `.agents/agents/` (with `roster.yml`). Characters, personas, bios and social material are company material and live in the Hub at `content/team/`, not in product code. The bot bridge code stays in `tools/bots/` and becomes a package only if apps start importing it. |

## 9. Kept in check

`pnpm academorix check package-shape` runs in CI, first as a report only and later blocking (the lead's call). It reports:

- a banned folder (`lib/`, `utils/`, `helpers/`, a root folder not in section 1);
- a file whose kind does not match its folder;
- a missing required unit file (section 2);
- a test outside `__tests__/`;
- a service whose database is not in the one form of section 3 (rule `service-database`).

New units come from a template, never by hand (`tools/scripts/new-service.mjs` and its siblings). Moves are made
by script (`packages/academorix/cli/src/scripts/structure/codemods/move.script.mjs`), never by hand, and each move is proven by an unchanged endpoint
inventory, an unchanged generated client and green tests.

## 10. Open points (for the lead)

- `tests/` (cross-app Playwright journeys) is a root folder today and is not in the section 1 list: where it goes is
  decided before stage 1 (my recommendation: `tests/` becomes the `apps/e2e` unit). `policy.yaml` and `policy/` are
  gone: their rules live in `runway.yaml`, and machine-written repo-level files live in `.generated/`.
- Migrations (settled): Encore reads a migrations path as a folder at or below the declaring file, so the migrations live in
  `src/database/migrations/` beside `src/database/database.ts` (section 3, "The database").
