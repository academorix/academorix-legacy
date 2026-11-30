# Repo layout: one layout for every Figentra repo

Adopted 19 Nov 2026 (owner approved the reorganising plan; ADR 0072 "One layout for every repo"). Every repo follows
the layout Figentra OS already uses, as written in Stackra's standard (`stackra/core/apps/academorix/docs/src/docs/standards/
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
| `tsconfig.json` | if it has TypeScript of its own, extending one preset (a PHP plugin or a static deck has none; a package nested inside an app keeps its own) |
| `README.md`, `AGENTS.md` (with its PII table), `CHANGELOG.md` | always |
| `vitest.config.ts` | if its tests run on Vitest (a `vitest` call in its `package.json` scripts); services also `vitest.int.config.ts`. A unit whose tests run on `node --test`, jiti or Playwright has no such file |
| `runway.yaml` | if it is deployed |
| `LICENSE` | packages only |

## 3. A service (example: `services/academy/attendance`)

```
encore.service.ts            the one Encore entry file; stays at the service root
README.md  AGENTS.md  SPEC.md  CHANGELOG.md  package.json …
assets/lang/{en,ar}/<module>.json
assets/seeds/<module>/*.json
database/migrations/         Encore keeps one numbered list per database: the one place we differ from
                             the OS, which keeps migrations per module
src/config/*.config.ts       settings with defaults
src/contracts/{enums,types}/ + index.ts      what other services may use
src/modules/<module>/
   README.md
   actions/<name>.action.ts       writes (an Encore endpoint lives here)
   queries/<name>.query.ts        reads
   models/  schemas/  events/  listeners/  errors/  access/  constants/  enums/  types/  services/
   __tests__/<name>.<kind>.test.ts
```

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

- **Everything an app owns goes under `src/`** (owner rule b, 30 Nov 2026). The app root keeps only tool config files
  (`package.json`, `tsconfig.json`, `vite.config.ts`, `next.config.mjs`, `wrangler.jsonc`, `app.json` …), the package docs
  (`README.md`, `AGENTS.md`, `CHANGELOG.md`, `TRANSLATIONS.md`), `public/`, `__tests__/` and `scripts/`. A framework folder
  (`src-tauri/`, `ios/`, `android/`, `.eas/`) stays where its tool reads it.
- **A worker is not an app.** The edge Worker lives in `workers/platform/edge`, and the video worker in
  `workers/vision/video-analysis`; an app folder holds a UI.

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
- **The e2e unit keeps its specs by journey.** `apps/e2e` holds only Playwright journeys: a spec sits in
  `src/__tests__/<journey>/` (`console/`, `api/`, `smoke/`, `journeys/` …), with the helpers in the `support/` folder of that
  journey tree, and `playwright.config.ts` points every project's `testDir` there. The shell scripts that start the backend
  are in `scripts/ci/`. Every other unit keeps tests in `__tests__/` beside the subject.
- **`index.ts` is the only barrel name, and it never uses `export *`.**

## 8. Repo-level homes

| What | Home |
|---|---|
| Internal documents | `docs/` with fixed folders: `adr/`, `standards/`, `runbooks/`, `plans/`, `specs/`, `product/` (design, sales), `policies/` (legal, privacy), `history/` (reviews, audits, trains, old lists). No loose files. One `release/` folder (`releases/` merges into it). |
| The public help site | `apps/academorix/docs`; its public collection is `src/content/docs` (`source.config.ts` reads it). Internal documents never go there. |
| Integrations | `packages/integrations/<name>` (`shopify`, `wordpress`): anything shipped into someone else's platform. A shared scope like `packages/figentra`, not one of the 17 products, and never called "plugins" (the product has its own Apps store). The strict layout check accepts the scope. |
| CI scripts | `ci/scripts` and `tools/ci` merge into `tools/ci/` (stage 1). Workflows stay in `.github/workflows`. When deploy units land, each unit gets its `runway.yaml` plus one root `runway.yaml`, and `ci/` disappears. |
| Agent setup | `.agents/` is the one home: agents (roles), hooks, rules, skills, specs, `roster.yml`, `models.yaml`. `.claude/` holds only `settings.json` plus generated copies. `.opencode/` is deleted. |
| The team | Role files for the build in `.agents/agents/` (with `roster.yml`). Characters, personas, bios and social material are company material and live in the Hub at `content/team/`, not in product code. The bot bridge code stays in `tools/bots/` and becomes a package only if apps start importing it. |

## 9. Kept in check

`pnpm academorix check package-shape` runs in CI, first as a report only and later blocking (the lead's call). It reports:

- a banned folder (`lib/`, `utils/`, `helpers/`, a root folder not in section 1);
- a file whose kind does not match its folder;
- a missing required unit file (section 2);
- a test outside `__tests__/`.

New units come from a template, never by hand (`tools/scripts/new-service.mjs` and its siblings). Moves are made
by script (`packages/academorix/cli/src/scripts/structure/codemods/move.script.mjs`), never by hand, and each move is proven by an unchanged endpoint
inventory, an unchanged generated client and green tests.

## 10. Open points (for the lead)

- `tests/` (cross-app Playwright journeys) was a root folder outside the section 1 list; it is now the `apps/e2e`
  unit (decided in the apps move, ACA-2841). `policy.yaml` and `policy/` are
  gone: their rules live in `runway.yaml`, and machine-written repo-level files live in `.generated/`.
- Migrations: Encore wants them under the service; `database/migrations/` needs Encore's migrations path to accept
  it (checked in the stage 2 dry run before anything moves).
