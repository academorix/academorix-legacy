# Oversight web branch: hand-off note for the build lane

Written on 17 Nov 2026 at the end of the web finishing run. The branch is the Oversight web app, its contract package
and the documents around them. Nothing was pushed, nothing was deployed, and (by the owner's method for this run) no test,
build, browser, dev server or CI was run: the work was verified statically only (section 9). One final pass is still to
do (section 10 and `FINAL-PASS-LIST.md`).

## 1. The branch

| | |
| --- | --- |
| Branch | `feat/oversight-beta-demo` |
| Code head at the end of the finishing run | `b995086c9` ("fix(oversight): the outbox hooks subscribe once per host ...") |
| After it | only documents under `apps/academorix/help/src/internal/oversight/` and the doc, ADR and REMAINING-TASKS edits of this note's run, plus any static fix the final check needed. `git log b995086c9..HEAD` lists them |
| Base | merge-base with `build/integrate-2026-11-15`: `8397ea33e` (15 Nov). 348 commits since; `git diff --name-only 8397ea33e HEAD` lists 982 files, all under the paths below |
| App | `apps/oversight` |
| Contract package | `packages/oversight/api` (`@academorix/oversight-api`) |

**The PR must be squashed.** Intermediate commits do not compile at every step: shared wiring (the route table, the
catalogue, `text-keys.ts`, the app shell) lands early in a wave and the screens that use it follow, and one commit
(`6ad9b1b97`, "wip ... PARKED half-done phase C") says in its subject that it does not typecheck. The branch head is the only
state that was checked.

### 1a. State at the end of 17 Nov night (this section wins over the table above)

The branch has moved on from the finishing run: the code head is whatever `git log -1` says (see the landing map at the top of the
lane's hand-over, `handover/oversight.md`). Since `b995086c9`: the new base `base-2026-11-17` is MERGED into the branch (`e565996d5`, no
conflicts; no further merge or rebase is owed); the inspection spine, waves 1 to 7 (`INSPECTION-WAVE-1.md` to `-7.md`); every check
BLOCK fixed and re-verified; six checks passed. Commit messages follow the base's rules (header at most 100 characters, subject not
sentence-case). The app's node tests need `@academorix/domain` and `@academorix/oversight-api` built first. The branch is about 150
commits over the base and MUST BE SQUASHED on merge (intermediate commits do not all compile). Nothing under `services/` is touched.

## 2. Files outside `apps/oversight` and `packages/oversight/api`

From `git diff --name-only $(git merge-base HEAD build/integrate-2026-11-15) HEAD`:

| Path | What the branch did |
| --- | --- |
| `.oxfmtrc.json` | two ignore lines: `**/*.generated.json` and `apps/academorix/help/src/internal/specs/oversight-api.openapi.json` (generated files) |
| `AGENTS.md` (root) | the approved exception sentence in rule 1 (Oversight's own contract package, ADR 0060; ADR numbers 0060 to 0066 are Oversight's) and one PII row for Oversight data |
| `cbc6fc6270:docs/history/REMAINING-TASKS.md` | section 21, rows 21.1 to 21.12 (the build lane's rows 21.4, 21.7 and 21.11 name its work) |
| `pnpm-lock.yaml` | importer blocks, see section 3 |
| `packages/academorix/cli/src/config/check/illustration-allowlist.json` | five Oversight files listed (the AI mark, map thumbnails, the powered-by mark, the verified mark, the demo sign-in's drawing of areas) |
| `.generated/query-keys-baseline.json` | `packages/oversight/api/src/core/react/hooks.ts: 4` (the app itself is `0 baselined files` in the check's output) |
| `packages/academorix/cli/src/config/check/oversight-bundle-budget.json`, `.mjs`, `.test.mjs` | the bundle budget of the app (first load 655,360 B gzip, total 2,097,152, largest chunk 524,288), its script and its test |
| `apps/academorix/help/src/internal/adr/0060` to `0066` and `apps/academorix/help/src/internal/adr/README.md` | seven ADRs, all Proposed, and the index lines |
| `apps/academorix/help/src/internal/policies/dpia-oversight.md` | the privacy assessment, DRAFT (the owner and the DPO sign it; row 21.12) |
| `apps/academorix/help/src/internal/specs/oversight-api.md`, `oversight-api.openapi.json`, `oversight-error-codes.md` | the contract's spec (generated parts via `gen:spec`), the OpenAPI file and the error code proposals |
| `apps/academorix/help/src/internal/standards/ui.md` | section 5h (Oversight) and mentions |
| `apps/academorix/help/src/internal/standards/oversight-languages.md` | how to add a language to Oversight |
| `apps/academorix/help/src/internal/standards/arabic-glossary.md` | two lines: the Oversight catalogue check enforces "Academorix" in Latin script and رياضي for an athlete |
| `packages/figentra/i18n/**` | the Oversight catalogues `locales/{en,ar}/oversight.json` (8,227 keys each), `oversight-coverage.json` (generated), `scripts/oversight-catalogs{,-lib}.mjs`, a Gregorian-only dates option (`gregorianOnly`, `src/core/format.ts`, `i18n.ts`, `react/context.tsx`), pseudo-locales `en-XA` and `ar-XB`, `languages-15.test.ts`, `package.json` exports and scripts (`check` now also runs `oversight-catalogs.mjs --check`), README lines |
| `apps/academorix/help/src/internal/oversight/*` | this folder (new in this run): `BACKEND-BRIEF.md`, `HANDOFF-NOTE.md`, `FINAL-PASS-LIST.md`, `CONFORMANCE-STATUS.md` |

Not touched, by rule: `.github`, `services`, `apps/academorix/console` (read only), `apps/academorix/mobile`, `apps/web`, `frontends.yml`,
`deploy-frontends.sh`.

## 3. Lockfile importer blocks changed

`pnpm-lock.yaml` gained 116 lines and no removal, in two importer blocks. `apps/oversight`: workspace links
`@academorix/brand`, `@academorix/i18n`, `@academorix/oversight-api`, `@academorix/theming`; dependencies
`@fontsource/barlow`, `@fontsource/barlow-condensed`, `@fontsource/geist`, `@gravity-ui/icons`, `@heroui-pro/react`,
`@heroui/react`, `@heroui/styles` (the three from the catalog), `@tanstack/react-query`, `@types/geojson`, `clsx`, `maplibre-gl`,
`react`, `react-dom`, `react-router`, `recharts`; dev dependencies `@tailwindcss/vite`, `@types/node`, `@types/react`,
`@types/react-dom`, `@vitejs/plugin-react`, `tailwindcss`, `typescript`, `vite`, `wrangler`. `packages/oversight/api`:
its one workspace dependency `@academorix/domain`; dev dependencies `@tanstack/react-query`, `@types/node`, `@types/react`,
`react`, `tsdown`, `typescript` (6.0), `vitest`. No dependency was added in the finishing run. `postinstall` of the app runs `packages/academorix/cli/src/core/scripts/deploy/heroui-pro-install.script.mjs @heroui-pro/react`, which skips
itself without `HEROUI_AUTH_TOKEN` or a macOS keyring (the HeroUI Pro payload is then absent: see section 9).

## 4. `.oxfmtrc.json` ignore lines

`**/*.generated.json` and `apps/academorix/help/src/internal/specs/oversight-api.openapi.json`. The generated files are
`packages/oversight/api/src/core/http/schemas.generated.json` and the OpenAPI file. Both are written by
`pnpm --filter @academorix/oversight-api gen:spec` and checked by `gen:spec:check`.

## 5. What `ba83a0d643:ci/scripts` holds, and the wiring the build lane must add

Additions (all under `ba83a0d643:ci/scripts/`): the bundle budget (`oversight-bundle-budget.{json,mjs}` and its test), one entry in
`illustration-allowlist.json` per drawn mark, one line in `query-keys-baseline.json`. The app's `build` script runs the
budget itself (`vite build && node scripts/check-no-fixtures.mjs --dist && node ../../ci/scripts/oversight-bundle-budget.mjs`);
`--report` prints the table.

To wire (do not edit in this branch). Also listed in `apps/oversight/console/README.md` "What the build lane must wire for production":

1. `.github/workflows/frontends.yml`: path filter `apps/oversight/**`, `packages/oversight/api/**`,
   `packages/figentra/i18n/assets/lang/*/oversight.json`, `ba83a0d643:ci/scripts/oversight-*`; jobs for the checks of section 8; a build in
   each mode (`VITE_OVERSIGHT_MODE=demo` and `=production`, `OVERSIGHT_BUILD_ID` from `GITHUB_SHA`); the bundle budget; the
   accessibility scan (`apps/oversight/console/__tests__/a11y/run.mjs`) and the authority-host journeys (`tests/e2e-auth/run.mjs`, mock mode).
2. `packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh` (and `rollback-frontends.sh`): a target `oversight` beside `operator`: build in the
   environment's mode, then `wrangler deploy --env <name> --var BUILD_ID:<commit short id>`. `--env demo` is a `demo` mode
   build on `oversight-demo.academorix.com` (a Worker Custom Domain); `dev` and `staging` and `production` are `production` mode
   builds. Never deploy a build made with a `VITE_OVERSIGHT_MOCK*` flag (`check-no-fixtures --dist` fails one).
3. `figentra.yaml` of the app: still says "Beta demo SPA on sample data" and `compliance: { pii: none }`; a production Worker
   serves real officials' work. `infra-dns`, monitors, residency, a11y routes and the size check are the build lane's.
4. Cloudflare for SaaS custom hostnames (the authority's `oversight.`, `register.`, `portal.` hosts as custom hostnames of the
   Worker; the realm registry holds the same hosts), `apps/academorix/help/src/internal/runbooks/domains.md` line and the ADR 0014 host map.
5. The server halves owed: the Worker's portal-host hand-off, the sign-in host's `/authority-invitation` page, the portal session
   mapping in the HTTP adapter, `GET /public/sign-in/context` carrying `indexing`, `OBJECT_STORE_ORIGIN` once the object store has a
   host, a passkey step-up endpoint. `apps/academorix/help/src/internal/oversight/backend-brief.md` section 10 lists every open gap.

## 6. Environment variables and bindings (names only, no value is a secret)

Build variables (public configuration, read once in `src/lib/config.ts`; a key in an address is refused; a wrong value stops the
app naming the variable, never the value):

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_OVERSIGHT_MODE` | `demo` | `demo` or `production`; the other mode's code is absent from the build |
| `VITE_OVERSIGHT_API_URL` | `/api` | the API base (`/api` is the page's own host proxying it) |
| `VITE_OVERSIGHT_MAP_STYLE_LIGHT`, `VITE_OVERSIGHT_MAP_STYLE_DARK` | CARTO Positron, Dark Matter | map style documents, `https`, no key |
| `VITE_OVERSIGHT_BUILD_ID` | commit short id, else `dev` | the build id support asks for (`OVERSIGHT_BUILD_ID` or `GITHUB_SHA` fills it) |
| `VITE_OVERSIGHT_SENTRY_DSN` | unset | the public DSN of a reporter, when one is wired (`src/lib/error-reporting.ts`) |

Never set in a deployment: `VITE_OVERSIGHT_DATA`, `VITE_OVERSIGHT_DATA_<DOMAIN>` (25 per-domain switches, demo builds only),
`VITE_OVERSIGHT_MOCK`, `VITE_OVERSIGHT_MOCK_SERVICES`, `VITE_OVERSIGHT_ALL_LOCALES`.

Worker bindings (`apps/oversight/console/wrangler.jsonc` `vars`): `API_ORIGIN` (required), `AUTH_ORIGIN` (required), `ENVIRONMENT`
(`local`, `demo`, `staging`, `production`; `demo` is never indexed and never asks the API about a host), `BUILD_ID`,
`MAP_TILE_ORIGINS` (default CARTO's two origins), `OBJECT_STORE_ORIGIN` (unset), and the optional secret binding name
`EDGE_WORKER_SHARED_SECRET` (the owner sets the value through Infisical first, then the repository's sync scripts; never a direct
`wrangler secret`). Environments (`wrangler deploy --env`): none (local), `demo`, `dev`, `staging`, `production`; `staging` and
`production` hold placeholder origins for the build lane to confirm. CI secret names: `CLOUDFLARE_API_TOKEN`,
`CLOUDFLARE_ACCOUNT_ID` (path `/ci`).

## 7. Real front end, and what needs the backend

**Real, and done as production code over the contract** (a screen only calls hooks; the fixture answers in the demo, the HTTP
adapter in production):

- The whole command canvas (106 boards in English and Arabic, light and dark): wall, overview, national view, academies,
  compare, the map as a work surface, alerts and the rules editor, standards and evidence, inspections and the inspector
  app (offline outbox, installable), cases, appeals and the ladder, safeguarding counts, participation, reports (schedule,
  change, send now, sent reports with delivery state), requests (level D), the approvals inbox and decisions, the call desk
  state machine, registration intake, the portal (door, report, cases and appeals), the Assistant over runs, the live
  feed, settings (officials and roles, sign-in and directory, security log, API keys, connections, boundaries, brand, plan,
  devices).
- One behaviour for every data view (states), intent keys and revision tokens on every write, cursor paging and
  server-owned sorting on every list, files through one upload control, exports as server jobs, signed document links.
- Real authentication on the front end: the authority-host Worker (PKCE start and callback, `__Host-amx_session`, the
  allow-listed same-origin `/api` proxy), the sign-in gate from `GET /public/sign-in/context`, the step-up sheet, the
  invitation and signed-out pages, the devices page.
- The HTTP adapter over the route table (`createHttpOversightApi`), proven against the mock server by the parity test; the
  mock server; the generated OpenAPI and JSON Schemas; the privacy and approvals modules.

**Needs the backend** (nothing has run against a real `services/oversight`): every Oversight data route (307), the figures
feed, files and exports as real jobs, the Assistant, telephony, delivery of reports and invitations, the object store host,
single sign-on and SCIM against a real provider, the portal session's server half, the academy's console calling the academy
side. The authority principal and realm hosts are the sign-in session's (ADR 0056, 0057).

**Stays demo only** (decision): the academy side screens (in the real product they live in the academy's own console), the
Demo menu, the sample sign-in and the invitation-code gate, the demo's "Reset demo data".

## 8. Demo and production mode

One build flag, `VITE_OVERSIGHT_MODE` (`src/lib/mode.ts`), decides what the app is. It is proved in three layers, none of which
needs a browser: source (`scripts/check-no-fixtures.mjs`: only `lib/backend.ts` imports an adapter; the demo's files load only
through a dynamic `import()` inside an `isDemo` branch), catalogue (`scripts/mode-catalogue.mjs`: a key `X@production` is the
production wording of `X`; a production wording may not say demo, beta or sample), and build output (`check-no-fixtures --dist`:
a production build fails on any fixture string, demo key, demo-only sentence, mock flag, sample crest or portrait, robots tag,
or a `dist/build.json` that does not say `production`). In production: the HTTP adapter only, no Demo menu, no invitation
code, no academy side, no sample crests, the strip "Preview environment · test data only" only where the server says its
environment is `beta`. In the demo: the fixture, the strip "Beta preview · sample data" on every screen, the Demo menu. The
service worker registers in a production build only.

## 9. How to run each check

All paths from the repository root. The finishing run ran only the static checks, in this order, on the branch head: oxfmt
check, typecheck of both packages, lint of both, `gen:spec:check`, `pnpm --filter @academorix/i18n check`.

| What | Command |
| --- | --- |
| Format | `pnpm exec oxfmt -c .oxfmtrc.json --check <paths>` (apps/oversight, packages/oversight/api, docs) |
| Typecheck, contract package | `pnpm --filter @academorix/oversight-api typecheck` |
| Typecheck, app | `pnpm --filter @academorix/oversight-console typecheck`. **On a box without the HeroUI Pro payload** (no `HEROUI_AUTH_TOKEN`, no macOS keyring: `node_modules/@heroui-pro/react/dist` holds only `postinstall`) this reports about 80 errors that exist without the package (`Cannot find module '@heroui-pro/react/...'`, the implicit-any callback parameters that follow, and `Cannot find namespace 'GeoJSON'`). Filter them: `pnpm --filter @academorix/oversight-console typecheck 2>&1 \| grep "error TS" \| grep -v "heroui-pro\|TS7006\|TS7031\|GeoJSON"` must print nothing. With the payload installed the plain command must pass |
| Lint, app | `pnpm --filter @academorix/oversight-console lint` (oxlint, then the check scripts: no-fixtures, strings, pressables, pickers, info icons, toggles, notices, platform, cursors, ai mark, rtl, query keys, illustrations) |
| Lint, package | `pnpm --filter @academorix/oversight-api lint` (oxlint, rtl, query keys). Both lints exit 0 on the head with oxlint warnings only (about 218 in the app, mostly `no-unstable-nested-components` and effect rules; about 162 in the package, mostly `no-conditional-expect` in tests); none is an error |
| Spec | `pnpm --filter @academorix/oversight-api gen:spec` after a contract change, then `gen:spec:check` |
| i18n | `pnpm --filter @academorix/i18n check` (includes the Oversight catalogues and the coverage file); `pnpm --filter @academorix/i18n oversight:coverage` rewrites the coverage file |
| Package shape | `node packages/academorix/cli/src/core/scripts/structure/check-package-shape.script.mjs packages/oversight/api --strict` |
| Contract tests | `pnpm --filter @academorix/oversight-api test` (vitest; 102 test files; one privacy test in `contract.test.ts` can time out at 5 s under load: raise its timeout, it passes alone) |
| App tests | `pnpm --filter @academorix/oversight-console test` (node test runner over `src/lib/*.test.ts` and `worker/*.test.ts`) |
| Bundle budget test | `node --test packages/academorix/cli/__tests__/check/oversight-bundle-budget.test.mjs` |
| Builds | `pnpm --filter @academorix/oversight-console build` (demo) and `VITE_OVERSIGHT_MODE=production pnpm --filter @academorix/oversight-console build`; each ends with `check-no-fixtures --dist` and the bundle budget |
| Accessibility scan | `node apps/oversight/console/__tests__/a11y/run.mjs` against a dev or preview server (`tests/a11y/README.md`); one browser at a time |
| Authority-host journeys | `node apps/oversight/console/__tests__/e2e-auth/run.mjs --mode mock --dist <hybrid build>` (runs anywhere); `--mode live` needs the sign-in session's Encore instance and signs the inspector out of every other device: a local database only |
| Parity against a real server | the contract tests with the HTTP adapter added to `ADAPTERS`, and `http.parity.test.ts` pointed at `services/oversight` (`PARITY_REPORT=1`) |

## 10. The final pass

`apps/academorix/help/src/internal/oversight/final-pass-list.md` gathers every "not seen in a browser" item and every gap from the agents' notes and
commit messages, grouped by screen, with what to look at in English, Arabic, light, dark, phone and tablet. The owner's method:
one pass at the end of the web work: browser look in en and ar, light, dark, phone, tablet; axe; e2e (mock and live); both
builds; the tests listed above (everything written in this run for pure logic is **written and not run**); one independent
review; then a fix wave. Known to be flaky: the one privacy test (above) and the map's tile requests (CARTO, network needed).

## 11. Decisions the build lane inherits

Stated as decisions (also in `BACKEND-BRIEF.md` section 2): the academy side is demo only in this app; the portal has its own
sign-in door on the portal session and the build lane owes its server half; no visit-pack call exists (the pack is
`getVisitChecklist` per visit); WebAuthn sign-off is a documented seam; writes are never queued offline in the app shell
(the inspector app has its own outbox); a write refused for step-up is not replayed automatically; `createDownload` is the
document link call and `createPreview` is the brand image preview; the fine appeal window defaults to 14 days
(`appealWindowDays`, owner decision of 15 Nov 2026).
