# Repo layout: one layout for every Figentra repo

Adopted 19 Nov 2026 (owner approved the reorganising plan; ADR 0072 "One layout for every repo"). Every repo follows
the layout Figentra OS already uses, as written in Stackra's standard (`stackra/core/apps/academorix/docs/src/docs/standards/
structure.mdx` and `members.mdx`). Academorix copies the folders and file names exactly; only the small entry files
differ, because Academorix runs on Encore and the OS on Stackra.

This file is the rule. `apps/academorix/help/src/internal/standards/repository-preset.md` keeps the root template, hooks and catalogs; where the
two differ on a folder, this file wins.

**Status of the move.** Window B (ACA-2841) brings the whole tree to this layout, by script (`academorix structure`),
and `academorix structure check --strict` is the gate: it reads zero on the tree and runs as a blocking CI step
(section 9). New code follows the rules below; a file that does not fit is a finding, not a note.

## 1. The repo root

Keep at the root (tools look only there): `README.md`, `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, `AGENTS.md`,
`CLAUDE.md`, `llms.txt`, `package.json`, `pnpm-workspace.yaml`, `turbo.jsonc`, `lefthook.yml`,
`mise.toml`, the lint and format configs, `.gitleaks*`, `osv-scanner.toml`, `runway.yaml` (when deploy units land), and
the files a tool reads only at the root: `.mergify.yml` (Mergify), `.easignore` (EAS Build) and `.actrc` (act, local CI).

Moves: `cbc6fc6270:docs/history/REMAINING-TASKS.md` goes (Linear is the work list; git keeps the history); `policy.yaml` and `policy/licenses.yaml` merge into `runway.yaml`; `policy/cast-baseline.json` moves to `.generated/`;
the root compiler preset lives with the role presets, as `packages/academorix/typescript-config/base.json`; `.github/renovate.json5` to `.github/renovate.json5` (Renovate reads it there); `mise.toml` is deleted (`mise.toml` pins the Node version).

**Root folders:** `apps/`, `services/`, `packages/`, `workers/`, `tools/`, `infra/`, `assets/`, `.agents/`,
`.claude/`, `.github/`, and the three folders a tool reads only at the root: `.changeset/` (changesets), `patches/`
(pnpm `patchedDependencies`) and `.generated/` (machine-written repo-level files). Nothing else. There is no root `docs/`:
the internal documents live in the docs app (`apps/academorix/help/src/internal/`, owner rule a, section 8).

## 2. Every unit: the files at its top

A unit is an app, a service, a package or a worker. Each has at its top:

| File | When |
|---|---|
| `package.json` | always |
| `turbo.jsonc` | always, with exactly one tier tag |
| `tsconfig.json` | if it has TypeScript of its own, extending one preset (a PHP plugin or a static deck has none; a package nested inside an app keeps its own) |
| `README.md`, `AGENTS.md` (with its PII table), `CHANGELOG.md` | always |
| `vitest.config.ts` | if its tests run on Vitest (a `vitest` call in its `package.json` scripts); services also `vitest.int.config.ts`. A unit whose tests run on `node --test`, jiti or Playwright has no such file |
| `runway.yaml` | if it is deployed |
| `LICENSE` | packages only |

A unit's root holds nothing else but its folders (sections 3 to 6): the layout rule of the strict check reads it.

## 3. A service (example: `services/academorix/operations/attendance`)

```
encore.service.ts            the one Encore entry file; stays at the service root
README.md  AGENTS.md  CHANGELOG.md                   (the package docs; nothing else at the root but assets/ and src/)
assets/lang/{en,ar}/<module>.json
assets/seeds/<module>/*.json
src/service.declaration.ts   generator-managed services only (apps/academorix/help/src/internal/standards/service-declaration.md)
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
src/__tests__/               tests of the service as a whole (isolation, migrations, wiring)
```

The `src/` of a service holds `infra/`, `database/`, `modules/`, `config/`, `contracts/`, `__tests__/` and the generator's
`service.declaration.ts`; nothing else. A module folder is named after the module's settings and table namespace, so it is
`snake_case` (`src/modules/calendar_sync/`, `calendar_sync.settings.ts`): the one exception to kebab-case folders.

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

## 4. An app (example: `apps/academorix/console`)

```
src/main.tsx  src/env.d.ts
src/app/         route tree         Next.js and Expo Router read it from src/app
src/boot/        *.function.ts      start-up
src/build/       *.plugin.ts        build plugins (a local native module, a Metro shim)
src/components/<name>/{<name>.tsx, <name>.props.ts, index.ts, __tests__/}
src/content/     the app's own content (MDX collections, store listing, decks, state-page words)
src/screens/<name>/ …               (or routes/, per framework)
src/constants/   *.constant.ts
src/functions/   *.function.ts      replaces lib/
src/stores/      *.store.ts
src/types/       *.type.ts
src/styles/      app.css, languages.css, global.css …
src/assets/      fonts and images the code imports
src/worker/      the Worker entry of an app that deploys as one
public/          served as it is (Next.js reads it from the root)
__tests__/  scripts/
```

- **The root keeps only tool config files** (tsconfig*, vite / vitest / next / open-next / postcss / babel / metro /
  playwright / wrangler / tsdown configs, `package.json`, `turbo.jsonc`, `runway.yaml`, `index.html`, `eas.json`, `app.json`,
  dotfiles), **the package docs** (`README.md`, `AGENTS.md`, `CHANGELOG.md`, the docs app's `translations.md`), **`public/`** (Next.js and Vite read
  it from the root), **`__tests__/`** and **`scripts/`**. Everything else is under `src/` (owner rule b): the Next.js and Expo Router
  `app/` is `src/app/`, `content/` is `src/content/`, `assets/` is `src/assets/`, a loose `.d.ts` is in `src/`, and the Cloudflare
  entry is `src/worker/`. The only other root folders are the ones a tool requires there: `src-tauri/` (Tauri), `.eas/` (EAS
  workflows), `.generated/`, `ios/` and `android/` (Expo prebuild), and the Sanity CLI's `migrations/` in `apps/academorix/cms`.
  The docs app's `src/` also holds `internal/`, the internal documents (owner rule a; CTO ruling 30 Nov: the owner's placement,
  kept as a rule in `SRC_DIRS_BY_UNIT`). The Shopify app keeps `shopify.app.toml` at its root (the Shopify CLI reads it there).
- **`src/` holds** `boot/ build/ components/ constants/ functions/ stores/ types/ styles/`, plus `screens/` or `routes/`, `hooks/`,
  `app/`, `content/`, `assets/`, `worker/`, `__tests__/` and the entry files (`main.tsx`, `app.tsx`, `index.ts`, `middleware.ts`,
  `instrumentation.ts`, `*.d.ts`).
- **The e2e unit** (`apps/academorix/journeys`) follows the same rule: its Playwright specs are under `src/`, with `testDir` pointing there; a spec is
  a test, so it sits in a `__tests__/` folder like every other test (section 7). It is not exempt from anything.
- **A worker is not an app.** The edge Worker lives in `workers/platform/edge`, and the video worker in
  `workers/academorix/vision-worker`; an app folder holds a UI.

- **Hooks:** `use-<name>.ts` sits beside the component that uses it, and moves to `hooks/` only once two or more
  files import it.
- **No `lib/`, `utils/` or `helpers/` folders.** A file goes in the folder for its kind.

### App names (Academorix)

| Today | Becomes | Why |
|---|---|---|
| `apps/academorix/ops` | `apps/academorix/ops` | it is called "Ops" everywhere: the ADR, the host name and the screens |
| `apps/academorix/cms` | `apps/academorix/cms` | it is the Sanity content editor; "Studio" means Coach Studio about 1,800 times |
| `apps/academorix/landing` | `apps/academorix/landing` | the OS name for the marketing site |
| `apps/academorix/console`, `mobile`, `oversight`, `sites`, `pitch`, `docs` | unchanged | they already match |

Package names follow the folder (`@academorix/ops`). Workers, hosts and cookies keep their live names until a
planned rename, so nothing breaks in production.

## 5. A package (example: `packages/figentra/settings`)

```
src/config/  src/contracts/ (+ index.ts)  src/core/{constants,functions,schemas,…}  src/testing/
assets/{lang,public}/
```

A package's `src/` holds only `config/`, `contracts/`, `core/`, `testing/`, `__tests__/` and an `index.ts` barrel; its root
holds the tool configs, the package docs, `LICENSE`, `assets/`, `scripts/`, `__tests__/` and `bin/` (a declared executable).

## 6. A worker (example: `workers/<name>`)

```
src/main.ts  src/constants/  src/functions/  src/interfaces/  src/types/
scripts/  runway.yaml  wrangler.jsonc  tsdown.config.ts
```

Tests sit in `src/__tests__/`, with the fixtures and helpers they read beside them (the Stackra template: tests in
`src/**/__tests__/`; CTO ruling 30 Nov). There is no root `test/` folder.

A worker in another language (the Python video worker: a `pyproject.toml` at its root) follows its own language's layout and
naming; it is still placed under a product (section 11).

## 7. File names and tests

- **Every folder and file under `apps/`, `packages/`, `services/` and `workers/` is lowercase kebab-case.** The names a
  framework requires (Expo Router `_layout.tsx`, `+not-found.tsx`, `[id].tsx`, `(group)/`; Next.js route folders named like their URL,
  `llms.txt/route.ts`; Encore `encore.service.ts` and `<n>_<name>.up.sql`; Tauri's `src-tauri/`; BCP-47 locale files; a vendored
  licence text; dotfiles; `__tests__/`) pass only through the explicit lists in
  `packages/academorix/cli/src/config/structure/layout-rules.config.mjs`. A new exception is a reviewed line there, with the tool
  that requires it.
- **Doc names follow the same rule.** The only upper-case names are `README.md`, `AGENTS.md`, `CHANGELOG.md`, `LICENSE`,
  `SECURITY.md`, `CONTRIBUTING.md` and `CLAUDE.md` (CTO ruling 30 Nov; every other doc name follows the Stackra template). Two
  kinds keep the names their owner gives them: a Claude Design board (`*.dc.html`, the canvas tool's format) and a frozen legal
  version (`policies/legal/v<n>/`: its `SHA256SUMS` names every file, so a rename would move its hashes).
- **A `package.json` below a unit's `src/` pins a tool install of that unit** (the box's `eas-cli` under the CLI's scripts, whose
  blob ids and paths the Play runbook pins); it is part of the unit, never a unit of its own.
- **One export per file**, named `<name>.<kind>.ts`. The kinds (the OS list): action, query, model, schema, type,
  enum, error, event, listener, function, constant, config, settings, permissions, entitlement, migration,
  factory, seeder, service, driver, port, policy, plugin, props, store, context, interface, workflow.
- **A kind folder holds files of its kind.** A code file below `actions/`, `queries/`, `models/`, `schemas/`, `events/`,
  `listeners/`, `errors/`, `constants/`, `enums/`, `types/`, `functions/`, `stores/`, `services/`, `seeders/`, `interfaces/`,
  `config/`, `build/` (`.plugin`) or `boot/` (`.function`) carries that kind (`<name>.action.ts`); `index.ts`, `*.d.ts`,
  generated files and tests are skipped.
- **Each file opens with the four-line file contract:** Purpose, Boundary, Runtime, Governing contract.
- **Tests sit in `__tests__/` beside their subject,** named after it (`create-grant.action.test.ts`). The tier goes
  in the name: `.int.test.ts`, `.contract.test.ts`, `.e2e.test.ts`.
- **The e2e unit keeps its specs by journey.** `apps/academorix/journeys` holds only Playwright journeys: a spec sits in
  `src/__tests__/<journey>/` (`console/`, `api/`, `smoke/`, `journeys/` …), with the helpers in the `support/` folder of that
  journey tree, and `playwright.config.ts` points every project's `testDir` there. The shell scripts that start the backend
  are in `scripts/ci/`. Every other unit keeps tests in `__tests__/` beside the subject.
- **The test layout guard holds it.** `pnpm academorix check test-layout` (a blocking `ci.yml` step, ACA-2958) fails on a
  test file outside a `__tests__/` folder (`*.test.*`, `*.tftest.hcl`, `*_test.py`, `test_*.py`), on any `*.spec.*` file and
  on a root `tests/` folder. Its only allow-list is the vendored `.agents/skills/` (`TEST_LAYOUT_ALLOW` in
  `packages/academorix/cli/src/core/scripts/ci/test-layout.script.mjs`); our hooks under `.agents/hooks/` are checked.
- **`index.ts` is the only barrel name, and it never uses `export *`.**

## 8. Repo-level homes

| What | Home |
|---|---|
| Internal documents | (moves to `apps/academorix/help/src/internal/` in the docs wave, owner rule a: no root `docs/`) `docs/` with fixed folders: `adr/`, `standards/`, `runbooks/`, `plans/`, `specs/`, `product/` (design, sales), `policies/` (legal, privacy), `history/` (reviews, audits, trains, old lists). No loose files. One `release/` folder (`releases/` merges into it). |
| The public help site | `apps/academorix/help`; its public collection is `src/content/docs` (`source.config.ts` reads it). Internal documents never go there. |
| Integrations | `packages/integrations/<name>` (`shopify`, `wordpress`): anything shipped into someone else's platform. A shared scope like `packages/figentra`, not one of the 17 products, and never called "plugins" (the product has its own Apps store). The strict layout check accepts the scope. |
| CI scripts | `ba83a0d643:ci/scripts` and `tools/ci` merge into `tools/ci/` (stage 1). Workflows stay in `.github/workflows`. When deploy units land, each unit gets its `runway.yaml` plus one root `runway.yaml`, and `ci/` disappears. |
| Agent setup | `.agents/` is the one home: agents (roles), hooks, rules, skills, specs, `roster.yml`, `models.yaml`. `.claude/` holds only `settings.json` plus generated copies. `.opencode/` is deleted. |
| The team | Role files for the build in `.agents/agents/` (with `roster.yml`). Characters, personas, bios and social material are company material and live in the Hub at `content/team/`, not in product code. The bot bridge code stays in `tools/bots/` and becomes a package only if apps start importing it. |

## 9. Kept in check

`pnpm academorix structure check --strict` reads `git ls-files` and the text of tracked files, prints a count per rule, and
exits 1 on any finding. It is a blocking step of `ci.yml` ("Repository layout (strict, blocking)"), and Window B closes only when it reads zero
on the merged tree. The rules:

| Rule | A finding is |
|---|---|
| `banned-folder`, `services-lib` | a `lib/`, `utils/` or `helpers/` folder |
| `root-folder`, `root-file` | a root folder or loose root file outside section 1 |
| `kind-folder` | a `<name>.<kind>.ts` file outside the folder of its kind |
| `kind-suffix` | a code file in a kind folder without its `.<kind>` (section 7) |
| `unit-file` | a missing, misnamed or unwanted file at a unit's top (section 2) |
| `layout` | an entry at a unit's root or in its `src/` that its kind's layout (sections 3 to 6) does not hold |
| `naming` | a folder or file that is not lowercase kebab-case, outside the framework lists (section 7) |
| `product-placement` | a unit not at `<layer>/<product>/<unit>` with a product key of `.generated/product-map.json` (section 11) |
| `test-location` | a test outside `__tests__/` |
| `service-database` | a database not in the one form of section 3 |
| `stale-path` | a tracked file that names a path a move has taken away (code, docs, CI, configs, scripts, agent files); a reference pinned to a commit (`<sha>:<path>`) is a citation and passes; a frozen text (an ADR, a policy, a legal version, a migration) is history and is not read |
| `shim` | a temporary shim left at an old path: none remains after a move |

The moved paths come from the move plans the structure commands keep (window path map, tools plan, services plans, docs plan, apps
plan and its placements, packages plans; a folder whose files a unit plan moved into one folder moved with them), the owner moves and
the ruled renames in `layout-rules.config.mjs`, and the placements of the product map. The longest moved prefix wins, and a `./` path is
read from its file's folder. Frozen texts (`FROZEN_TEXTS`: ADRs, policies with the legal versions, migrations) are judged by kind and
location, never by a file list (CTO ruling 30 Nov). `pnpm academorix structure stale` lists the live references, and `--write` rewrites
each to where its path is now when that path is in the tree (or is a pinned citation); any other is left for a person. `pnpm academorix check package-shape` stays as the report of the
unit shape.

New units come from a template, never by hand (`tools/scripts/new-service.mjs` and its siblings). Moves are made
by script (`academorix structure`: `--plan` writes the reviewable map to `.generated/structure/`, `--apply` is idempotent), never by hand, and each move is proven by an unchanged endpoint
inventory, an unchanged generated client and green tests.

## 10. Open points (for the lead)

- `tests/` (cross-app Playwright journeys) was a root folder outside the section 1 list; it is now the `apps/academorix/journeys`
  unit (decided in the apps move, ACA-2841). `policy.yaml` and `policy/` are
  gone: their rules live in `runway.yaml`, and machine-written repo-level files live in `.generated/`.
- Migrations (settled): Encore reads a migrations path as a folder at or below the declaring file, so the migrations live in
  `src/database/migrations/` beside `src/database/database.ts` (section 3, "The database").

## 11. Where a unit sits (products)

Every unit sits at `<layer>/<product>/<unit>`: `apps/<product>/<app>`, `services/<product>/<service>`,
`packages/<product>/<package>`, `workers/<product>/<worker>`. The product is a key of `.generated/product-map.json` (today
17: academorix, platform, id, pay, oversight, vision, venue, planner, care, studio, sites, shop, showcase, community, desk,
competitions, workforce). Two things are not products:

- **Shared scopes** for packages: `packages/figentra/*` (the platform-level kits) and `packages/integrations/*` (what is shipped
  into someone else's platform: the Shopify app and the WordPress plugin; never called `plugins`, the product has its own Apps
  store). A shared scope holds packages only.
- **`apps/academorix/journeys`**, the cross-app journeys, stays at the top of `apps/`.

The `product-placement` rule reports every unit that is not placed: zero unplaced.

