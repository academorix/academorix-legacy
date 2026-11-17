# Academorix: handover for the next agent

> **Historical snapshot (18 Oct 2026, OpenCode takeover). Not the current state or rules.** Current state: `STATE.md`; verify and git rules: `AGENTS.md` ("Verify", rule 9); pipeline: `docs/runbooks/ci.md`; work: `REMAINING-TASKS.md`; lane rules and hand-overs: the box rules in `/work/worktrees/CLAUDE.md`. Where this file disagrees (all workflows disabled vs active, `--no-verify`, Mac-based hooks, "work in flight", open PR counts), those win. Kept in place because `.opencode/` loads it by path; archive target when `.opencode` is retired: `docs/archive/2026/HANDOVER-2026-10-18.md`.

Written 2026-10-18 by the coordinator session; §1 refreshed 2026-10-18 (evening, wave-0 prep); §5.1 rewritten
2026-11-10 (CI on GitHub-hosted runners only, the EC2 test boxes are retired). **Read it first, then
REMAINING-TASKS.md and the Linear projects.**

This file holds **no secret values**, only names and where each one lives.
Update it when the state changes, and keep the date line current.

---

## 0. Start here: OpenCode takeover (18 Oct 2026, evening)

**Paste-ready prompts** for working through every Linear issue (In Review, In Progress, Backlog, by phase) are in **`docs/OPENCODE-PROMPTS.md`**.

Claude stopped all its background work so OpenCode can take over, to save credit. Nothing is running for Academorix except the scheduled Buffer queue (Mon 05:00 GST). Old run 4 may still be going: the owner stops `implement-run4` in the Claude app.

**Always delegate:** the main OpenCode session never does the work itself. Every task goes to a subagent with a self-contained brief, and the main session only plans, reviews and reports. See `.opencode/rules/coordination.md`.

**Work this queue in order, one item at a time.** Use `/state` first, then `/implement-row` or a plain task. Tests run in CI on the pull request (GitHub-hosted runners).

1. **Staging seed crash.** Branch `fix/seed-staging-oom` (WIP commit `4220179f`, unreviewed).
   - **Symptom:** `seed-env.sh staging --reset` failed twice. About 70–126 s in, every internal RPC from the tenancy `demo-seed-worker` got `tcp connect error 127.0.0.1:<port>`, meaning the staging App Run instance restarted mid-seed (likely memory or CPU under the parallel RPC burst). The run status lived in the cache and was lost, hence the CLI's 404s.
   - **The WIP so far:** a DB-backed run store (`demo-run-store.ts`, migration `23_demo_seed_runs`), with changes in `demo-run.ts`, `demo-purge.ts`, `lib/seed/purge-all.ts` and `tenant-data.ts`.
   - **To finish:**
     - bounded concurrency in the seed;
     - the run status read from the DB;
     - renumber the migration if 23 is taken;
     - typecheck;
     - `encore test` for tenancy and seed in CI (`backend.yml`);
     - open a PR and merge it.
   - **Then the owner** redeploys staging and runs `bash tools/scripts/seed-env.sh staging --reset` once more, which must end `coverage: N/N`. Check Encore metrics for memory: if the instance is the cause, recommend a bigger staging instance to the owner.
2. **API e2e fixes: PR #627** (`fix/phase2-api-e2e-2`, ready, not merged).
   - **The fixes:** coach enrolments are stored under the coach's team; dev-seed coaches get credentials; the series test moves to 05:30.
   - **To finish:** run the API e2e in CI (`api-e2e.yml`). If green, merge with `--admin`. Then fix the remaining scenario drift among the 21 failures.
3. **Console e2e:** re-run with the tours-off fix (#617) in CI (`ci.yml`; the HeroUI token is a GitHub Actions secret). Fix the failures.
4. **`act`:** re-run the API e2e job. The backend-tests job can't run Encore inside act; it's documented as covered by the direct `encore test`. Once at least 95% is green, re-enable the GitHub workflows (§5.3).
5. **Store screenshots.** These need the staging seed (item 1).
   - **The command** (owner-run; the demo passwords stay in their shell): `export EMAIL_SARA=… EMAIL_LINA=… DEMO_PASSWORD=…` then `~/.local/bin/exclusive.sh "academorix screenshots" bash apps/mobile/scripts/store-screenshots-all.sh`, from `~/Projects/academorix/.claude/worktrees/mobile-release`.
   - **Targets:** the simulators `academorix-shots-phone` and `academorix-shots-ipad` are ready; build `9ad80ddb` points at staging.
   - **Upload:** `apps/mobile/store/screenshots/play/{en,ar}` goes to the Play listing drafts (en, ar, ru are saved).
6. **Settings slices.** Branch `bl/settings-1-keys` (WIP commit `413b0e38`, unreviewed) holds slice 1, the 24 v1.0 keys, partly done.
   - **To finish:** complete slice 1, then slices 2 → 3–6 → 7 → 8–13 per `docs/plans/settings-magento-audit-2026-10-18.md` §6, on stacked branches `bl/settings-<n>-<name>`.
   - **Defaults:** VAT-inclusive is the confirmed default. Slice 2 (numbering) changes invoice numbering in the money tables: careful review, idempotent backfill, never renumber issued documents.
7. **Frontend deploys** (CI, §5.4): `frontends.yml` with `env=staging`, then the CORS edit (row 20.37), then `env=prod target=all` (waits for the owner's `production` approval). The checks are in `docs/releases/v1.0.0.md`.
8. **Mobile release:**
   - check that the EAS production build of `8e5d5495` succeeded;
   - upload the `.aab` to Play Internal testing by hand;
   - iOS submit needs the owner's Apple **Admin** role.
9. **Post-launch batches** (§4): train the run-4 v1.1 drafts, then the v1.1 implementation run. Use one item per agent and quote the owner's decisions in every brief.

**Models:** coordinator and builders on Kimi K3 (Global, Bedrock); reviewer and merge-train on GLM-5.3. Never use the free models.

**Working copy:** OpenCode works in `~/Projects/academorix-opencode` (branch `opencode/work`, fast-forward to origin/main before each task). Builders cut their own branches from fresh origin/main. **Never use the main checkout `~/Projects/academorix`:** it's on the old branch `bl/2-48` with the owner's uncommitted edits.

---

## 1. Snapshot

| What | State |
| --- | --- |
| `main` | `1af472ab` (PR #634 docs/opencode-prompts). **Verify:** at this edit origin/main already answered `4331f440` (PR #636 fix/mobile-release-deps) — newer than `1af472ab`; confirm which is current |
| **Production backend** (Encore `academorix-xt52`, env `prod`) | **Live on `f17d68d9`** since 18 Oct, 14:52 GST (latest rollout success after 3× `provisioning_failed`). `https://api.academorix.com/health` returns 200 `{"ok":true}` |
| **Staging backend** (env `staging`) | **Live on `f17d68d9`**. `/health` returns 200. Latest rollout `roll_225jqqsb0mg0ejkihr20` @ `f17d68d9` **success** — the earlier `deploy_failed` rollout (`roll_225ja04b0mg0ejki97v0`) was superseded |
| Console and landing (Cloudflare Workers) | **Still on the 17 Oct build** (`academorix-console[-staging]`, `academorix-web[-staging]`). Not redeployed yet; see §5.4 |
| Mobile | EAS production builds **FINISHED both platforms** (Android `versionCode` 10 at 12:28, iOS `buildNumber` 22 at 12:37) — **but on commit `86605a61`, not `8e5d5495`** (needs owner confirmation that this is the intended commit). Next: upload the `.aab` to Play Internal testing by hand; iOS submit needs the owner's Apple Admin role |
| GitHub Actions | **All 7 workflows disabled on purpose** (owner: no GitHub CI until local `act` is ~95% green). See §5.3 |
| Open PRs | 35 open: 31 `bl/*` drafts (v1.1/v1.2/Later from run 4; **hold until after launch**) + #425 + #242 held; **#627 ready** (API e2e coach fixes — merge once its suite passes on a box); #622 draft (not bl/*) |
| Linear (team ACA) | Post-sync 18 Oct — 29 moved to Done, 8 created (ACA-491–498, owner steps, `owner: you`). Projects: **v1.0 Launch (pilot)**, **v1.1**, **v1.2**, **Later** |

---

## 2. Work in flight (check each one before starting anything new)

| Item | Where | State and what to do |
| --- | --- | --- |
| **Phase 2: tests and fixes** | Background agent of the coordinator session | **Open: #627** (API e2e coach fixes: enrollments under the coach's team, dev-seed coach credentials, series time) and **#626** (release-record host checks), merging once their suites pass on a box. **Owner-run:** `bash tools/scripts/seed-env.sh staging --reset` needs the staging SeedKey from Infisical; the full-cycle and prod sign-in need demo passwords. Backend `encore test`: 2,328 pass, 1 flaky. API e2e: 21 failures. Console e2e: 126 pass / 138 fail; the tours-off fix is in #617 but has not been re-run. `act`: 1 of 3 runnable jobs. Its last brief: run every suite on the EC2 boxes against `f17d68d9` and fix the API and console e2e failures. On staging: seed, smoke checklist and the full cycle for each role. On prod: a read-only smoke. Results go in `docs/releases/v1.0.0.md` |
| **Settings run** | Workflow `wf_da1644f5-163`, script `settings-v1-slices.js` | Builds the 13 slices of the settings audit (PR #593) on **stacked branches** `bl/settings-*`: v1.0 slices 1–7, v1.1 slices 8–12, Later slice 13. **At the time of writing, slice 1 had started but not finished after a long time. Check the journal.** If it's stuck, resume it with `resumeFromRunId` or re-launch it |
| **Run 4** (`implement-run4`, `wf_efd9c43f-541`) | Started before a session reload, so it can't be stopped from the coordinator session | **The owner has to stop it** in the app's workflows view. It builds v1.2 and Later rows; about 130 agents have started. Its PRs stay as drafts |
| **Mobile agent** | Background agent | Preparing the store-screenshot capture: installs the e2e simulator build `9ad80ddb`, checks that it points at staging, and gives the owner one command. Play Console won't save the listing without screenshots |
| **Buffer queue** | Scheduled task "Academorix: queue the 78 Buffer launch posts" | Runs Mon 19 Oct at 05:00 GST (04:00 on the Mac clock). It runs `node queue.mjs` from the marketing session's notes folder `buffer-queue/` and reports to #acx-marketing. **The app has to be open** at that time |
| Marketing session | `local_0ad367d1-…` | Done apart from the Buffer queue. Archive it once the queue report arrives |
| GitHub org session | `local_510c22b7-…` | Repos renamed: `figentra/muslin` (was retail-os) and `figentra/juristra` (was legal-os). Folder renames (`~/Projects/retail-os` → `muslin`, `legal-os` → `juristra`) happen only after the sessions using those folders go idle |
| Muslin settings audit | Session `local_1a2f7098-…`, in `~/Projects/retail-os` | Magento 2-style POS/retail settings audit: one doc PR in figentra/muslin |

---

## 3. What's left for the v1.0 pilot launch

### 3.1 Claude work
1. **Phase 2:**
   - API e2e to green (coach "athlete not found", coach credentials in the dev seed, the double-booked seeded coach, scenario drift);
   - console e2e to green;
   - `act` at ≥ 95%.
2. **Staging checks:**
   - seed: `bash tools/scripts/seed-env.sh staging --reset` must end `coverage: N/N`;
   - smoke checklist: `docs/standards/release-smoke-checklist.md`;
   - full cycle for each role: sign-up → subscription → setup → invite coach and family → enrol → invoice and pay → session → attendance → messages.
3. **Settings slices 1–7** (the "Sales & billing" settings). Land them in a merge train after review; slice 2 changes invoice numbering in the money tables.
4. **Re-enable GitHub Actions** (§5.3) once `act` is ≥ 95%.
5. **Store screenshots:** en and ar, phone plus 7" and 10" tablet for Play, and the App Store sizes.

### 3.2 Owner steps (also in Linear, assigned to the owner)
- **Console and landing deploys** (`deploy-frontends.sh`): staging, then prod. **Before prod:**
  - the CORS edit in `services/encore.app` for `https://app.academorix.com`, `https://auth.academorix.com` and `https://*.academorix.com`;
  - `X-Tenant-Hint` added to `allow_headers` (row 20.37, ACA-465).
- **Sentry:** the EU org `academorix` already exists, with projects backend, console, mobile and web, IP scrubbing on and the DSNs set. **Still missing:** `SENTRY_AUTH_TOKEN` in EAS, for mobile source maps.
- **Stripe:**
  - Tax setup (ACA-466);
  - Radar list `low_tier_countries` = EG, MA, TN, DZ, IQ, PK (only matters if Radar for Fraud Teams is enabled; it's skipped for the pilot).
- **GuardDuty S3 malware protection, AWS side** (row 18.5, ACA-268).
- **Resend:** bounce/complaint webhook (ACA-267). **Sanity:** seed (ACA-275). **Device QA** on real phones (ACA-75).
- **Demo-account secrets** on prod for store review (ACA-467, row 19.3).
- **Apple:**
  - the owner's Apple ID needs **Admin** on team `X9L33G82W3`, or the Account Holder creates the App Store Connect API key, before iOS `eas submit` can work (it currently returns 403);
  - rotate the exposed key `5N7FA2XD53`.
- **Google Play Console:**
  - App content forms: answers in `apps/mobile/store/PLAY-CONSOLE.md`; target age recommended 13+;
  - Data safety, using the table in that file;
  - store listing (saved as a draft; screenshots missing);
  - upload the first `.aab` by hand to Internal testing;
  - a service account for EAS auto-submit.
- **Fill real values for the 19 secrets set empty** (§6.1), when each feature is wanted.
- **Expo:** disconnect the GitHub build trigger on expo.dev (project → GitHub). Branches cut before `f17d68d9` still contain the old e2e trigger.
- **Encore:** relink the app to `figentra/academorix` (row 18.1). Deploys work today through `backend.yml` (§5.4), which rolls out by commit SHA.

---

## 4. Batches to fire after launch (in this order)

1. **Merge train for the settings slices.** Use the trains recipe (§7) on the `bl/settings-*` branches, in stack order 1 → 2 → 3–6 → 7 → 8–13.
2. **Merge train for run 4's v1.1 drafts.** Only the rows in Linear project **v1.1**. Drafts for v1.2 and Later wait for their phase.
3. **v1.1 implementation run.** The list comes from Linear project v1.1:
   - UAE PASS (§16), KYC (§17);
   - mobile staff mode (15.12, 15.50);
   - ops console (20.19), custom domains (20.27), billing usage meters (20.32), integrations (20.36);
   - durable workflows (14.15);
   - Maestro CI (4.28, 4.31);
   - the Resolve button on the subscription country flag;
   - the low-price-tier display on the landing page;
   - payer residency.

   Use one workflow per phase, starting from the existing branches and draft PRs. The script template is the `implement-*.js` pattern, but keep the RULES block **and quote the owner's authorization** in it, or agents refuse.
4. **v1.2:** the P2 rows. **Later:** the P3 rows.
5. **Linear sync** after every train (create, link and move issues; never move one backwards).

Agent budget: up to 5 builder agents per session (owner, 2026-10-18; 10 later), and workflows use 4–5 lanes. Before each batch, post the overview (scope, expected results, cost, risks). Don't fan out widely without telling the owner.

---

## 5. How CI/CD and testing work now

### 5.1 Heavy tests run in CI, never on the Mac
- Every workflow in `.github/workflows` runs on **GitHub-hosted runners** (`ubuntu-latest`; `macos-15` for the mobile e2e). There is no self-hosted test box: the EC2 `ci-box` fleet, its runner setup script and its runbook were removed on 2026-11-10 (backlog K3).
- The backend deploys **to Encore Cloud** today (`backend.yml`, or `tools/scripts/deploy-backend.sh staging|prod` when Actions can't run). Two AWS-hosted Encore environments now exist but are **not deployed yet**: `staging-aws` (Development) and `prod-aws` (Production), in the company AWS account 393764321955, region `me-central-1` (UAE; owner rule: all data stays in the UAE). The Encore Cloud `staging` / `prod` environments stay until the cutover.
- To run the heavy suites, push the branch and open a pull request:
  - `ci.yml` runs verify (format, lint, typecheck, build, unit tests, console e2e);
  - `backend.yml` runs `encore test` for changes under `services/` or `packages/`;
  - `api-e2e.yml` (the API e2e sweep) is a **manual run only** (Actions → api-e2e → Run workflow): it takes about 45 minutes and is red on a known baseline of schema gaps, so it gates no pull request.
- The licensed installs read `HEROUI_AUTH_TOKEN` and `UNIWIND_AUTH_TOKEN` from GitHub Actions secrets (names only here; the owner sets the values).

### 5.2 On the Mac
- **`~/.local/bin/exclusive.sh "<who> <what>" <cmd>`** is the machine-wide lock for the iOS simulator, Maestro, Remotion and Tauri. `--status` shows who holds it.
- **`.agents/bin/heavy.sh pnpm --filter <pkg> typecheck|lint`** gives 2 slots and caps Node memory. Implementation agents typecheck and lint only.
- **Never** run `encore test`, e2e or `act` on the Mac.
- Pre-commit and pre-push hooks run the full test suite and flake when the machine is busy. For docs-only changes, or after running the checks by hand, use `--no-verify`, and say so in the PR.
- **Resource watcher:** `~/.local/bin/resource-watch.sh` (running) logs to `/tmp/figentra-resources.log` every minute and marks `HIGH-LOAD`, `LOW-MEM` and `LOW-DISK`.

### 5.3 GitHub Actions: active on `academorix/academorix-legacy`
- Active (checked 2026-10-28 with `gh workflow list --repo academorix/academorix-legacy --all`): release 369680638, backend 374635874, api-e2e 380607225, ci 382783704, frontends 391625667, Dependabot Updates.
- Still disabled by hand: desktop-e2e 387643493, desktop-release 387643497, mobile-e2e 387763975. Re-enable with `gh workflow enable <id> --repo academorix/academorix-legacy`.
- `ci.yml` is a reusable workflow from a private repo and needs `NPM_FIGENTRA_TOKEN`.

### 5.4 Deploys (CI first; by hand only when Actions is down)
**Deploy model (owner, 2026-10-28):** agents develop and deploy end to end. Dev and staging deploy without asking, through CI that an agent triggers. Production waits on **one owner approval** of the `production` (or `mobile-production`) GitHub Environment. Secret values stay with the owner: agents never set, rotate or read them.
- **Backend (Encore), `.github/workflows/backend.yml`:** a push to `main` that touches `services/**` or `packages/**` tests, then rolls out that SHA to staging. An agent redeploys or rolls back with `gh workflow run backend.yml --repo academorix/academorix-legacy --ref main -f env=staging [-f skip-tests=true | -f sha=<full sha>]`. `-f env=prod` runs in the `production` environment and waits for the owner's approval.
  - A **new `secret()` must exist in that environment first**, otherwise provisioning fails with `secret key(s) not defined`. Ask the owner to set it.
  - "not yet serving traffic" after about 4 minutes is a slow App Run switchover. Check `/health`; redeploy without rebuilding only if it's really down.
  - Read the stages with the Encore Cloud MCP: `rollout_list`, `rollout_get`, `rollout_logs`, `build_logs`.
- **Console, landing and ops console, `.github/workflows/frontends.yml`:** a push to `main` deploys staging. An agent runs `gh workflow run frontends.yml --repo academorix/academorix-legacy --ref main -f env=staging -f target=all|console|web|operator`; `-f env=prod` waits for the `production` approval.
- **Outage fallback only** (Actions cannot start; `docs/runbooks/ci-fallback.md`): the owner deploys the backend in the Encore dashboard → academorix-xt52 → Environments → staging or prod → Deploy → **commit hash** → tick Skip Tests; frontends go out with `bash tools/scripts/deploy-frontends.sh staging|prod [console|web|all]` from a clean checkout of the commit (a worktree at origin/main). It reads `CLOUDFLARE_*` and the optional public keys from Infisical `/ci`.
- **Mobile (EAS), `.github/workflows/release.yml`:** an agent runs `gh workflow run release.yml --repo academorix/academorix-legacy --ref main -f mobile=true`; the build and submit wait for the owner's approval of the `mobile-production` environment, which gates cost (every EAS build is paid) and the stores.
- **Mobile by hand (fallback):** use **`pnpm mobile:build [ios|android|all]`**, **`pnpm mobile:submit`** or **`pnpm mobile:release`** (build plus auto-submit) from the repo root. `tools/scripts/mobile-release.sh` always builds a clean `origin/main` worktree (`.claude/worktrees/mobile-release`), shows the commit and asks for confirmation. The notes below are for doing it by hand.
  - **always run from `apps/mobile`, never from the repo root.** A stray root `app.json` or `eas.json` means it was run from the root; delete them.
  - `npx eas-cli build --platform all --profile production`, then `npx eas-cli submit --platform all --latest`.
  - EAS workflows (`apps/mobile/.eas/workflows/*.yml`) are **manual only**. #624 stopped a loop of paid builds that cost about $289 in overage.
  - **Every EAS build costs money:** the Starter plan's $45 credit is used up and the account is pay-as-you-go.
- **Cloudflare:** the `academorix.com` zone `92ee59481d0f70511e94ad46d7a09332`, account `8c6048c0174bc3ae148c88792e7db5a9`.
  - Records `AAAA *` and `AAAA tenants` (both proxied) and the custom-hostname fallback origin `tenants.academorix.com`.
  - Worker route `*/*` → `academorix-console`, which is also declared in `wrangler.jsonc` (#621).
  - Use the `cloudflare-api` MCP or wrangler; both are logged in as figentra@gmail.com.

---

## 6. Environments, secrets and where values live (names only)

Rule (owner's `secrets.md`): **setting, copying or reading a secret value is a human's job.** Agents declare `secret("Name")`, report the name, and debug owner scripts only by reading them or by dry-running a copy with the writes stubbed out. **Never** run them, not even with `sh -x`.

### 6.1 Encore application secrets (61 declared on main; all exist in staging and prod)
- **Empty (feature off until a real value is set):**
  - AppleSignInKeyId, AppleSignInPrivateKey, AppleTeamId;
  - AppleWalletCertificate, AppleWalletPassTypeId, AppleWalletPrivateKey, AppleWalletTeamId, AppleWalletWwdrCertificate;
  - DiditApiKey, DiditKycWorkflowId, DiditWebhookSecret;
  - GoogleWalletIssuerId, GoogleWalletPrivateKey, GoogleWalletServiceAccountEmail;
  - SlackOpsWebhook;
  - TwilioApiKeySecret, TwilioApiKeySid;
  - UaePassClientId, UaePassClientSecret.
- **Generated:** ShortLinkSigningKey, LeadUnsubscribeSigningKey, WebhookSecretKeyring (format `k1:<base64 32 bytes>`).
- **Helper (owner-run):** `.agents/bin/sync-secrets.sh <infisical-path> <env>` (untracked). For each missing name it copies from Infisical, generates, or sets the name empty.
  - It reads the declared names from `origin/main`.
  - Its "already set" check uses `encore secret list` and missed every name in the owner's prod run. **Verify afterwards** with `encore secret list`, comparing against `git grep 'secret("' origin/main -- services`.

### 6.2 Infisical (EU, `https://eu.infisical.com`)
- `/agents` (env `dev`): developer and MCP tokens, e.g. `HEROUI_PERSONAL_TOKEN` and the Buffer key. `tools/scripts/mcp.sh` reads them; agents never read them.
- `/ci` (envs `staging`, `prod`): `CLOUDFLARE_*`, `HEROUI_AUTH_TOKEN`, and the optional public keys for frontends: `VITE_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, Google client id, PostHog, GA.
- `/academorix`: the folder `sync-secrets.sh` copies from. Today it doesn't hold Didit, Twilio API key, UAE PASS or Wallet values.

### 6.3 EAS environment variables (project `@academorix/academorix`, id `87186970-dd0a-46c3-9e24-eefae491db46`)
- **Plaintext / sensitive:** EXPO_PUBLIC_API_URL, EXPO_PUBLIC_APP_ENV, EXPO_PUBLIC_SENTRY_DSN, EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY, SENTRY_ORG, SENTRY_PROJECT.
- **Secret:** HEROUI_AUTH_TOKEN, UNIWIND_AUTH_TOKEN.
- **File:** GOOGLE_SERVICES_JSON (and GOOGLE_SERVICE_INFO_PLIST if set).
- **Missing:** SENTRY_AUTH_TOKEN, GOOGLE_IOS_URL_SCHEME.
- Bundle and package id: `app.academorix.mobile`. Apple team `X9L33G82W3`.

### 6.4 Other places
- **GitHub repo variables:** `VITE_SENTRY_DSN`, `ACADEMORIX_DESKTOP_SENTRY_DSN` (desktop release).
- **Sentry:** `~/.sentryclirc` holds the CLI token. Use it inside commands only; never print it.
- **Local Encore dev overrides:** `services/.secrets.local.cue` (gitignored; never stage it).

---

## 7. Merge-train recipe (unchanged)
1. Create a fresh worktree `integration/landing-N` from origin/main, and merge the PRs in PR-number order.
2. Renumber colliding migrations (next free number per service) and ADRs. Keep i18n en, ar and ru complete; the i18n test requires `ru`.
3. Regenerate: settings registry (`pnpm settings:gen`), Encore client, route inventories, query-key baseline.
4. Typecheck and lint each touched package via `heavy.sh`. Tests run in CI on the pull request.
5. Open the landing PR and merge it with `gh pr merge --admin --merge`. Then a tasks PR marks the rows "Landed (#N)" in REMAINING-TASKS.md.
6. Post `academorix train X landed: <url>, main=<sha>` to Slack #claude-coord (C0C9WPEK0TX).
7. Never stage `.agents/`, `.mcp.json`, `services/encore.app`, `services/.secrets.local.cue`, `apps/web/next-env.d.ts` or `apps/mobile/uniwind-types.d.ts`. Never touch `mkt/*`, `backup/*` or `parked/*`.
8. Commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. PR bodies end with the Claude Code line.

---

## 8. Where to look (logs and state)
| What | Where |
| --- | --- |
| Encore deploys, traces, DB | Encore Cloud MCP (`rollout_*`, `build_*`, `trace_*`, `db_query`) and app.encore.dev |
| EAS builds | Expo MCP (`build_list`, `build_logs`, `workflow_list`) and expo.dev → Builds |
| Cloudflare | `cloudflare-api` MCP: Worker deployments, DNS, routes |
| Workflow runs | `~/.claude/projects/-Users-akouta-Projects-academorix/<session>/subagents/workflows/<run-id>/journal.jsonl`; one `result` line per item |
| Machine load | `/tmp/figentra-resources.log` |
| Coordination | Slack #claude-coord (C0C9WPEK0TX). Marketing: #acx-marketing. Blockers: #acx-blockers |
| Release record | `docs/releases/v1.0.0.md` |
| Owner decisions | `docs/runbooks/owner-decisions-2026-10-18.md` (plus the memory file `owner-decisions-2026-10-18.md`) |
| Phases and plan | Linear projects v1.0, v1.1, v1.2, Later; `REMAINING-TASKS.md`; sync report `docs/archive/2026/sync-report-2026-10-18.md` |
| Mobile publishing | `docs/blueprints/mobile-app-publishing.md`, `apps/mobile/store/PLAY-CONSOLE.md`, `apps/mobile/store/APP-PRIVACY.md` |
| Settings audit | `docs/plans/settings-magento-audit-2026-10-18.md` |
| Bots (figbot) | `docs/runbooks/bots.md`. The apps aren't created yet; that's the owner's click-through |

---

## 9. Decisions made today (details in the owner-decisions runbook)
- **Pricing:**
  - the Gulf price list (v2) is confirmed;
  - price book v3 adds Egypt in EGP (1,249 / 2,249 / 3,999 / 12,499) and MA, TN, DZ, IQ, PK in USD (25 / 45 / 79 / 249);
  - VAT-inclusive display is the default (confirmed by the accountant);
  - a country mismatch moves the subscription to the higher price automatically;
  - resident pricing is per academy and needs a verified Emirates ID, GCC ID, national ID or passport.
- **Access and money flows:**
  - households: editors plus branch managers (`households.view`); finance and medical are excluded;
  - a cancelled order voids its unpaid invoice automatically; paid ones go to the refund flow;
  - 2FA for owner, admin and finance with 14 days' grace;
  - founding offer until 2026-12-31; a referral gives one free month to each side.
- **Product:**
  - presence ships in v1.0; Live Boards in v1.1;
  - GuardDuty S3 malware scanning;
  - legal: the pilot runs on drafts plus a signed pilot agreement;
  - Sentry: EU org, free plan;
  - the console bundle was split (no budget raise);
  - Expo Insights is in; Expo Observe was rejected (children's data);
  - Play target age: 13+ is recommended (the owner confirms in the console).
