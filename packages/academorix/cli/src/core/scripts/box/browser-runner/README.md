# Browser runner (box 2)

The one shared browser runner on box 2 (CTO 29 Nov). Agents never start a browser or a server themselves: they queue a
job and read its verdict. This folder is the source of `/work/browser-runner` on box 2, committed so a box rebuild
cannot lose it again (3 Dec). Install: copy the files to `/work/browser-runner`, then `npm ci` there and
`npx playwright install chromium chromium-headless-shell` with `PLAYWRIGHT_BROWSERS_PATH=/work/browser-runner/browsers`
(networked; versions from `package.json` and `package-lock.json`, so a lockfile review comes first).

| File | What it does |
| --- | --- |
| `browser-job` | `submit <spec.json>`, `status [id]`, `result <id>`, `wait <id>`; queue in `/work/state/browser-jobs`, results in `/work/state/browser-runs/<id>/` |
| `drain.sh` | runs queued jobs, one flock slot each (`BROWSER_SLOTS`, 2 normally); hard limit 10 min per page job, a `playwright-suite` job gets its `timeoutSec`, at most 60 min |
| `run-job.mjs` | a page job: screenshots per page x width x theme x locale, `expect` checks, console log, trace |
| `run-suite.sh` | a `playwright-suite` job: the repo's `apps/e2e` projects in a clean worktree, retries 0, per-test timeout 60 s, at most 2 workers, json + list reporters, traces only on failure |
| `nightly-e2e.sh` + `nightly-e2e.service` / `.timer` | the nightly e2e (01:30 UTC): development tip, smoke + smoke-phone against staging, an alone re-run of the reds, one line in `/work/state/nightly-e2e/history.tsv` |

## Nightly e2e: staging environment

`/work/state/nightly-e2e/staging.env`, mode 600, owned by `build`, placed by the owner: secret values stay with the owner, and no
agent writes or reads the file. Exactly these variables (as `apps/e2e/src/__tests__/smoke/support/env.ts` reads them):

| Variable | Value |
| --- | --- |
| `SMOKE_WEB_URL` | the staging landing origin |
| `SMOKE_CONSOLE_URL` | the staging console origin |
| `SMOKE_API_URL` | the staging API origin |
| `SMOKE_USER_EMAIL` | `reem@elite.academy`: the seeded demo guardian, a TEST account on staging only |
| `SMOKE_USER_PASSWORD` | the staging demo-account password (Infisical `DemoAccountPassword`, env `staging`, path `/services/backend`) |
| `SMOKE_COACH_EMAIL` | `omar@elite.academy`: the seeded demo coach, a TEST account on staging only |
| `SMOKE_COACH_PASSWORD` | the same staging demo-account password |
| `SMOKE_ACADEMY` | `Elite Sports Academy` (the academy picker name for those two accounts) |
| `SMOKE_ALLOW_WRITES` | optional, default `0`; `1` only for a dedicated staging smoke tenant |

These are the demo seed accounts on the staging test data (`apps/academorix/docs/src/internal/runbooks/uae-environment-checklist.md`),
never a real person's account and never production. The three URLs must be staging hosts (`*.academorix.online`,
`staging*.academorix.com`); anything else stops the run. Without the file the run ends `error: not configured` and
names each missing variable.

After every run the saved smoke sessions (`apps/e2e/.cache/smoke/*.json`) and the sign-in setup's traces are deleted, so
nothing that can sign in stays on disk. Reds go through the alone re-run (`alone.txt`: FAILS-ALONE / PASSES-ALONE)
before anything is filed in Triage.

## Browser builds

The runner's browsers must match the Playwright version that runs: `run-job.mjs` uses the runner's own `playwright`
(`package.json`); `run-suite.sh` uses the repo's `@playwright/test` (the catalog version in `pnpm-workspace.yaml`). A
missing build ends the job `error: the runner has no browser build for playwright <version>`.
