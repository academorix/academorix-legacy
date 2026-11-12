# CI: what runs where, and why

Status as of 2026-11-13. Two required checks on `main`: **encore tests** (`.github/workflows/backend.yml`) and
**verify** (`.github/workflows/ci.yml`). Both always report. Values are never written here, only names.
When Actions itself is down, see `ci-fallback.md`.

## 1. The gates

| Event | encore tests (backend.yml) | verify (ci.yml) |
| --- | --- | --- |
| Pull request into `integrate/**` | the **affected** Encore tests, on as few shards as they need | affected workspaces (`turbo --affected`) |
| Pull request into `main` | the **full** suite, 24 shards (nothing when the backend is untouched) | affected workspaces |
| Push to `integrate/**` | the **full** suite, every commit, never cancelled | everything |
| Push to `main` | the **full** suite before the staging deploy, unless this exact tree already passed it (§4) | everything |
| Manual run | full suite, or none for a deploy-only run (`skip-tests` / `sha`) | everything |

A pull request into `integrate/**` gets a fast, focused answer; everything that lands is still tested in full on the
push that follows the merge, and nothing reaches `main` without a full run on the pull request into it.

## 2. Which Encore tests a pull request runs

The `changes` job runs `node ci/scripts/encore-affected.mjs --github-output` on GitHub's merge commit, so the change
set is `HEAD^1..HEAD`: exactly what the tested tree changes on its base. The same module chooses the local
pre-push hook's nearest tests (`planEncoreTests`), so the two never drift apart.

**Full suite** when any of these changed (shared foundations every test stands on): `services/lib/**`,
`services/scripts/**` (test runner, shard packing, weights), a file at the root of `services/` (`encore.app`,
`package.json`, `tsconfig.json`, `vite.config.ts` …; not `endpoints.json` or `figentra.yaml`), a workspace
package the backend depends on directly or through another package (today: `api`, `brand`, `domain`, `emails`,
`footbar`, `audit`, `backend-kit`, `collaboration`, `db`, `forms`, `iam`, `identity`, `pdf`, `settings`, `theming`,
`workflows`; its tests, stories and notes excepted), `pnpm-lock.yaml`, the root `package.json`,
`pnpm-workspace.yaml`, `.npmrc`, `tsconfig.base.json`, `backend.yml`, `.github/actions/**`, or the selection
module itself.

**Otherwise**, starting from the changed files under `services/`:

1. every changed test file, and every test file of a changed service (nearest `encore.service.ts`);
2. **imports**, at any depth: a file importing (static, re-export, side-effect or dynamic) an affected file is
   affected;
3. **service calls**, up to two deep (`MAX_CALL_HOPS`): an affected file affects the endpoints it declares
   (`export const x = api(…)`); a file calling one of them through `~encore/clients` is affected. A changed
   migration, JSON or asset, or an affected `encore.service.ts` (middleware), affects every endpoint of its
   service. A client imported without a visible member call counts as calling all of that service;
4. **Pub/Sub**: an affected subscriber runs the test files that import its topic's module;
5. no test reached but backend code changed (a service without tests): `lib/errors.test.ts` still runs, because
   `encore test` builds the whole app first.

Notes (`*.md`) change nothing. A deleted file still reaches its importers through their import text.

**Why two calls deep and not all the way.** The services call each other densely: following calls without a
limit reaches 65–85 % of the suite from almost any service, because most tests provision a tenant through
`tenancy`, whose endpoint files import half the platform, and an endpoint file that imports something for one
endpoint marks all of its endpoints. Two calls cover a test → endpoint → endpoint-that-reaches-the-change chain.
A break that only shows three calls away is caught by the full suite on the push to `integrate/**` (never
cancelled) and again on the pull request into `main`.

**Shards.** One shard per ~5 minutes of measured test time (`SHARD_TARGET_MS`, weights in
`services/scripts/test-weights.json`; an unknown file counts as the median), at least one, at most 24 and the
number of files. Every shard packs the same list by duration and takes its share (`services/vite.config.ts`
`DurationSequencer`), so shards never overlap or miss a file. Affected shards are named
`encore test affected (n/N)`; full-suite shards `encore test (n/24)`.

**Reading a run.** The `backend changes` job's summary shows the mode, the reason and the file list. Reproduce
locally:

```bash
node ci/scripts/encore-affected.mjs --base origin/integrate/launch   # this branch vs integrate
git diff --name-only <base> <head> | node ci/scripts/encore-affected.mjs --changed-from -
```

**"encore tests" is green only when** the `changes` job succeeded and either every planned shard passed (full or
affected) or no shard was due (no backend change, a proven tree on `main`, a deploy-only run). A failed or
cancelled shard, a planned shard that did not run, or a failed `changes` job is red.

## 3. verify on pull requests

`ci.yml` checks out the merge commit with its first parent (`fetch-depth: 2`) and runs `turbo run lint typecheck
build` and `turbo run test` with `--affected` and `TURBO_SCM_BASE=HEAD^1`. Turbo widens the set itself for global
inputs (root config, `turbo.json` `globalDependencies`, the lockfile's shared entries), and fails rather than
narrows when it cannot read the base. Format, the `ci/scripts` tests and the illustration check always run in
full. Pushes to `main` and `integrate/**` verify everything.

## 4. Push to main: one full run gating the deploy

The deploy job needs **encore tests** green on the pushed commit. The `changes` job skips the suite (mode
`reused`) only when it can prove this exact tree already passed it:

1. the push merged a pull request into `main` (`commits/{sha}/pulls`);
2. `main`'s previous commit is an ancestor of the pull request's head: it was up to date, so the merge commit
   GitHub tested (base ⊂ head) has the head's tree (main is never force-pushed, ruleset `non_fast_forward`);
3. the pushed commit's tree equals that head's tree (merge, squash and single-commit rebase all qualify);
4. a `backend.yml` run on that head shows, in its latest attempt, all 24 `encore test (n/24)` shards and
   **encore tests** green.

Tree equality also means the workflow that ran is the one on `main`. Anything unproven (a pull request that was
behind `main`, a multi-commit rebase, a re-run still going) runs the full suite as before. The proof and its
run id are in the job log and summary.

## 5. Turbo remote cache (infra pending)

`ci.yml` uses a remote cache only when the repository secrets `TURBO_API`, `TURBO_TEAM` and `TURBO_TOKEN` are all
set (synced from Infisical `/ci`); until then it is a no-op and the per-job Actions cache of `.turbo/cache` stays
the only cache. Pull requests run with `TURBO_CACHE=local:rw,remote:r` (read, never write); pushes to `main` and
`integrate/**` with `local:rw,remote:rw`. No third-party SaaS: Turbo speaks its Remote Cache HTTP API, so S3
needs a small server in front of it.

Stack for the CDK app on `feat/infra-platform` (account and region per the data-residency rule: `me-central-1`):

| Piece | What |
| --- | --- |
| S3 bucket | private, Block Public Access on, SSE-S3 (or KMS), versioning off, lifecycle: expire objects after 14 days; holds build outputs only, never personal data |
| Cache server | the open-source `ducktors/turborepo-remote-cache` (MIT) with `STORAGE_PROVIDER=s3`, `STORAGE_PATH=<bucket>`, `AWS_REGION=me-central-1`, `TURBO_TOKEN=<token>`; on Lambda (function URL, its Lambda handler) or one small Fargate task behind an ALB with TLS |
| IAM | the server's role: `s3:GetObject`, `s3:PutObject`, `s3:HeadObject` on `arn:aws:s3:::<bucket>/*` and `s3:ListBucket` on the bucket; nothing else |
| Secrets | Infisical `/ci`: `TURBO_API` (the server URL), `TURBO_TEAM` (e.g. `team_academorix`), `TURBO_TOKEN`; synced to the repository's Actions secrets |
| Optional | `TURBO_REMOTE_CACHE_SIGNATURE_KEY` with `remoteCache.signature: true` in `turbo.json` (HMAC-signed artifacts; detects tampering in the bucket) |

Trust: a cache hit replays a task's result, so whoever can write the cache can make `verify` skip work. CI never
writes from a pull request, but a same-repository branch can read any repository secret by editing a workflow.
To close that, have the server accept writes only for a GitHub OIDC token whose claims are `event_name=push` and
`ref` `refs/heads/main` or `refs/heads/integrate/*` (or keep the write token in a GitHub Environment limited to
those branches). Fork pull requests get no secrets and no remote cache.

## 6. Setup cost per shard (run 43277661321, push to integrate/launch, 2026-11-12)

| Step | Seconds | Cached? |
| --- | --- | --- |
| Checkout | 3–5 | — |
| `./.github/actions/setup` (pnpm store 1.09 GB restore ~17 s, frozen install 7.5 s) | 25–42 | pnpm store: yes (`setup-node` `cache: pnpm`) |
| Encore CLI | 2–5 | yes (`encore-cli` action, per version) |
| `encore test` start: build + Postgres + migrations, before Vitest | ~18 | no: a restored daemon socket or database would be stale (`encore-cli` action) |
| Vitest import / transform inside the run | ~15 | no |

About 70 s of overhead per shard, ~28 runner-minutes per 24-shard run, on top of ~115 minutes of tests. In that
run the shards waited 9–15 minutes in the queue before starting: with 24 jobs per run, runner capacity, not test
time, set the wall clock. Fewer shards per pull request is the main saving.
