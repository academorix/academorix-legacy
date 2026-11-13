# CI: what runs where, and why

Status as of 2026-11-13. Two gate checks: **encore tests** (`.github/workflows/backend.yml`) and **verify**
(`.github/workflows/ci.yml`). Both always report. Values are never written here, only names. When Actions itself
is down, see `ci-fallback.md`.

**Nothing enforces these gates today.** This is a private repository on the GitHub Free plan, where rulesets and
required status checks are not enforced: the `main` ruleset lists both checks, but GitHub will merge a pull request
with them red, missing or still running, and will accept a force-push to `main`. Until the owner upgrades the
organization to GitHub Team (or makes the repository public), enforcement is discipline: no agent or person merges
a pull request unless **encore tests** and **verify** are green on its latest commit, nobody pushes to `main`
directly, and nobody force-pushes it. Nothing in CI below relies on the ruleset being enforced.

## 1. The gates

| Event | encore tests (backend.yml) | verify (ci.yml) |
| --- | --- | --- |
| Pull request into `integrate/**` | the **affected** Encore tests, on as few shards as they need | affected workspaces (`turbo --affected`) when every change sits in a workspace tree, else everything |
| Pull request into `main` | the **full** suite, 24 shards (nothing only when every changed file is a note, `*.md`) | everything |
| Push to `integrate/**` | the **full** suite, every commit, never cancelled | everything |
| Push to `main` | the **full** suite before the staging deploy, unless this exact tree already passed it (§4) | everything |
| Manual run | full suite, or none for a deploy-only run (`skip-tests` / `sha`) | everything |

A pull request into `integrate/**` gets a fast, focused answer; everything that lands is still tested in full on the
push that follows the merge, and a pull request into `main` runs the full suite (merging it only on green is the
discipline above). Pushes run
backend.yml when anything an Encore test reads changes: `services/`, `packages/`, `apps/`, `docs/`, `tools/`,
`tests/`, `ci/scripts/`, the root manifests and the backend CI.

The demo seed coverage job (`encore test (seed)`, hours, never gating) runs on pull requests into `main` only.

## 2. Which Encore tests a pull request into integrate runs

The `changes` job runs `node ci/scripts/encore-affected.mjs --github-output` on GitHub's merge commit, so the change
set is `HEAD^1..HEAD`: exactly what the tested tree changes on its base. It is read with
`git -c core.quotePath=false diff -z` (`ci/scripts/changed-files.mjs`), so a non-ASCII name is not turned into a
quoted string that matches nothing; any path outside plain printable ASCII (or with a space, quote or backslash)
runs the full suite. The same module chooses the local pre-push hook's nearest tests (`planEncoreTests`).

**Full suite** when any of these changed (shared foundations every test stands on): `services/lib/**`,
`services/scripts/**` (test runner, shard packing, weights), a file at the root of `services/` (`encore.app`,
`package.json`, `tsconfig.json`, `vite.config.ts` …; not `endpoints.json` or `figentra.yaml`), a workspace
package the backend depends on directly or through another package (today: `api`, `brand`, `domain`, `emails`,
`footbar`, `audit`, `backend-kit`, `collaboration`, `db`, `forms`, `iam`, `identity`, `pdf`, `settings`, `theming`,
`workflows`; its tests, stories and notes excepted), `pnpm-lock.yaml`, the root `package.json`,
`pnpm-workspace.yaml`, `.npmrc`, `tsconfig.base.json`, `backend.yml`, `.github/actions/**`, or the selection
scripts themselves.

**Otherwise**, starting from the changed files:

1. every changed test file, and every test file of a changed service (nearest `encore.service.ts`);
2. **tests that read the code base** (`ALWAYS` in the module: the audit, config and iam catalog-coverage tests,
   AI sensitive endpoints, commerce financial tags, tenancy domain-connect and review-run scans, support ops jobs,
   config sentinel, consent text, help corpus, the lib secret / error-code / provider-mode scans) run on any
   backend change;
3. **data read at run time outside `services/`** (`READS`): a change under `packages/figentra/i18n/locales/`,
   `docs/domain-connect/`, `tests/e2e/preview/support/`, `apps/` or `packages/` runs the tests that read it,
   even with no backend change. A guard test fails when a test starts reading the file system beyond its folder
   without being listed;
4. **imports**, at any depth: a file importing (static, re-export, side-effect or dynamic) an affected file is
   affected, including relative imports from `services/` into the rest of the repository;
5. **service calls**, up to two deep (`MAX_CALL_HOPS`): an affected file affects the endpoints it declares
   (`export const x = api(…)`); a file calling one of them through `~encore/clients` is affected. A changed
   migration, JSON or asset, or an affected `encore.service.ts` (middleware), affects every endpoint of its
   service. A client imported without a visible member call counts as calling all of that service;
6. **databases by name**: a changed migration runs every file that reaches that database with
   `SQLDatabase.named("x")` from another service;
7. **Pub/Sub**: an affected subscriber runs the test files that import its topic's module;
8. no test reached but backend code changed: `lib/errors.test.ts` still runs, because `encore test` builds the
   whole app first.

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
`encore test affected (n/N)`; full-suite shards `encore test (n/24)`. Step outputs are written as
`name<<delimiter` blocks and a value with a control character is refused.

**Reading a run.** The `backend changes` job's summary shows the mode, the reason and the file list. Reproduce
locally:

```bash
node ci/scripts/encore-affected.mjs --base origin/integrate/launch   # this branch vs integrate
git diff -z --name-only <base> <head> | node ci/scripts/encore-affected.mjs --changed-from -
```

**"encore tests" is green only when** the `changes` job succeeded and either every planned shard passed (full or
affected) or no shard was due (notes only, no backend change, a proven tree on `main`, a deploy-only run). A failed
or cancelled shard, a planned shard that did not run, or a failed `changes` job is red.

## 3. verify on pull requests

`ci.yml` checks out the merge commit with its first parent (`fetch-depth: 2`) and asks
`node ci/scripts/changed-files.mjs verify-scope` whether it may narrow. It runs `turbo run lint typecheck build` and
`turbo run test` with `--affected` (`TURBO_SCM_BASE=HEAD^1`) only for a pull request into `integrate/**` whose every
non-note change sits under `apps/`, `packages/`, `services/` or `tests/`. Turbo maps anything else (`tools/**`, such
as the backend lint's `guard-queries.mjs` and `event-versions.mjs`; `.github/**`; `ci/**`; root manifests; docs
data) to no package and would verify nothing, so those, odd paths and every pull request into `main` verify
everything. Turbo itself fails rather than narrows when it cannot read the base. Format, the `ci/scripts` tests and
the illustration check always run in full. Pushes verify everything.

## 4. Push to main: one full run gating the deploy

The deploy job needs **encore tests** green on the pushed commit. The `changes` job skips the suite (mode
`reused`) only when it can prove this exact tree already passed it. GitHub lists no `pull_requests` on a merged
pull request's runs, so each pull request run records what it tested: when **encore tests** is green it uploads an
artifact `encore-proof` (30 days) with `base_ref`, `base_sha` (the tested merge commit's first parent), `head_sha`
(its second parent), `merge_sha`, `mode` and `shards`. The proof:

1. the push merged a pull request into `main` (`commits/{sha}/pulls`); `main` before the push
   (`github.event.before`) is an ancestor of that pull request's head; the pushed commit's tree equals the head's
   tree (merge, squash and rebase all qualify);
2. a `backend.yml` run on that head carries an `encore-proof` with `base_ref` `main`, `mode` `full`, 24 shards and
   `head_sha` equal to the head, and its `base_sha` is an ancestor of the head: the merge it tested then has the
   head's tree, which is the pushed tree. This holds without trusting that `main` was never force-pushed;
3. that run's latest attempt shows every shard number 1–24 of `encore test (n/24)` green (distinct numbers) and
   **encore tests** green (read from the jobs API, not from the artifact).

Tree equality also means the workflow that wrote the artifact is the one on `main`. Anything unproven (a pull
request that was behind `main`, a fork's pull request, an expired artifact) runs the full suite as before. The
proof and its run id are in the job log and summary.

## 5. Turbo remote cache (infra pending)

A cache hit replays a task's result, so whoever can write the cache can make `verify` skip work. The rule: **no
write credential ever reaches a pull request**, including pull requests from branches of this repository, whose
code can read every repository secret.

| Run | Credential | Turbo |
| --- | --- | --- |
| Pull request | `TURBO_READ_TOKEN` (repository secret); the server must refuse every write with it | `TURBO_CACHE=local:rw,remote:r` |
| Push to `main` / `integrate/launch` | a short-lived write token, traded for the job's GitHub OIDC token | `local:rw,remote:rw` |
| Push to another `integrate/*` branch | `TURBO_READ_TOKEN` (the exchange is refused) | `local:rw,remote:r` |
| Anything unset | none | local cache only (a no-op until the infra exists) |

The write exchange: the job (permission `id-token: write`) requests an OIDC token with audience `turbo-cache` and
sends it as `Authorization: Bearer <jwt>` to `POST $TURBO_API/ci/token`, which answers `{"token": "<write token>"}`.
The server must verify the JWT against GitHub's issuer (`https://token.actions.githubusercontent.com`, its JWKS),
`aud == "turbo-cache"`, `repository == "figentra/academorix-legacy"`, `event_name == "push"`, `ref` exactly
`refs/heads/main` or `refs/heads/integrate/launch` (no other integrate branch), and `job_workflow_ref` exactly
`figentra/academorix-legacy/.github/workflows/ci.yml@<that ref>`, then mint a write token valid for at most 2
hours. A pull request's OIDC token carries `event_name: pull_request` and `ref: refs/pull/<n>/merge`, so it never
gets one; nor does a push to any other branch. If the exchange fails the push reads only.

Future requirement: once the plan enforces branch protection (GitHub Team), also require `ref_protected == "true"`.
Today the claim is `"false"` for every branch, and because nothing stops a direct push to `main` (see the top),
the write token is only as safe as the discipline that keeps `main` and `integrate/launch` reviewed.

Stack for the CDK app on `feat/infra-platform` (account and region per the data-residency rule: `me-central-1`):

| Piece | What |
| --- | --- |
| S3 bucket | private, Block Public Access on, SSE-S3 (or KMS), lifecycle: expire objects after 14 days; build outputs only, never personal data |
| Cache server | the open-source `ducktors/turborepo-remote-cache` (MIT) with `STORAGE_PROVIDER=s3`, `STORAGE_PATH=<bucket>`, `AWS_REGION=me-central-1`, on Lambda (function URL) or one small Fargate task behind an ALB with TLS |
| Auth in front of it | it has one kind of token, so put an authorizer in front (API Gateway Lambda authorizer, or a small proxy): `GET` / `HEAD` artifact routes accept the read token or a write token; `PUT` / `POST` artifact routes accept a write token only; `POST /ci/token` does the OIDC exchange above |
| IAM | the server's role: `s3:GetObject`, `s3:PutObject` on `arn:aws:s3:::<bucket>/*` and `s3:ListBucket` on the bucket; the authorizer needs none |
| Secrets | Infisical `/ci`: `TURBO_API` (the server URL), `TURBO_TEAM` (e.g. `team_academorix`), `TURBO_READ_TOKEN`; synced to the repository's Actions secrets. The write-token signing key stays server-side only |
| Optional | `TURBO_REMOTE_CACHE_SIGNATURE_KEY` with `remoteCache.signature: true` in `turbo.json` (HMAC-signed artifacts; detects tampering in the bucket) |

Fork pull requests get no secrets and no remote cache.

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
