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

`/work/state/nightly-e2e/staging.env`, mode 600, owned by `build`, placed by the owner (the values are staging smoke
accounts; no agent writes or reads them). Names (see `apps/e2e/src/__tests__/smoke/support/env.ts`):
`SMOKE_WEB_URL`, `SMOKE_CONSOLE_URL`, `SMOKE_API_URL`, `SMOKE_USER_EMAIL`, `SMOKE_USER_PASSWORD`,
`SMOKE_COACH_EMAIL`, `SMOKE_COACH_PASSWORD`, optional `SMOKE_ACADEMY`, `SMOKE_ALLOW_WRITES` (default 0).
The three URLs must be staging hosts (`*.academorix.online`, `staging*.academorix.com`); anything else stops the run.
Without the file the run ends `error: not configured` and names the missing variables.

After every run the saved smoke sessions (`apps/e2e/.cache/smoke/*.json`) and the sign-in setup's traces are deleted, so
nothing that can sign in stays on disk. Reds go through the alone re-run (`alone.txt`: FAILS-ALONE / PASSES-ALONE)
before anything is filed in Triage.

## Browser builds

The runner's browsers must match the Playwright version that runs: `run-job.mjs` uses the runner's own `playwright`
(`package.json`); `run-suite.sh` uses the repo's `@playwright/test` (the catalog version in `pnpm-workspace.yaml`). A
missing build ends the job `error: the runner has no browser build for playwright <version>`.
