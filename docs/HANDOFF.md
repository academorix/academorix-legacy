# Handoff — state of Academorix on 2026-10-04 (evening)

> **Superseded 2026-10-14:** the legacy GitHub repo `academorix/academorix` is removed. The only repo is
> `figentra/academorix` (remote `origin`); no `academorix` remote, no `academorix-user` token, no mirroring.
> Commands below are kept as history only.

Read this first when a new session starts. Then `docs/BACKLOG.md` (everything open), then
`docs/plans/glm-week.md` (the executable plan for opencode + GLM-5).

## 1. Code

- Repo `academorix/academorix` (GitHub), remote name **`academorix`** (the `origin` remote is dead).
- `main` contains everything merged today: PRs #19–#36 (seed coverage opt-in, master backlog, verify CI fix,
  13 RLS-only queries fixed, operator second factor, rate limits, landing pricing, App Store listing as code,
  workflow prod deploy, concurrency, tablet auth layout, prod review academy, Arabic RTL/typography, sign-out
  isolation + hidden off-modules, spec 050 mobile e2e, complete demo seed, Russian locale + mobile 100% en/ar/ru,
  unified theme with borderless filled fields).
- **Every agent worktree starts from an old commit.** Before any work: fetch and branch from `academorix/main`
  (commands in `docs/plans/glm-week.md` §1).
- `gh` may switch to the wrong account (another session uses figentra-usr). Always prefix GitHub commands with
  `export GH_TOKEN=$(gh auth token -u academorix-user)` and push with
  `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push ...`.

## 2. Environments

| Env | Backend (Encore app `academorix-xt52`) | Console | Notes |
|---|---|---|---|
| local | `encore run` (needs OrbStack/Docker running) | `pnpm --filter @academorix/console dev` | seed: `curl -X POST localhost:4000/dev/seed` |
| staging | last deployed **72e2972** (old) — needs a deploy of `main` | `staging.console.academorix.com` (deployed today from main) | `staging.api.academorix.com`; demo seed not yet run |
| prod | **never deployed** (every earlier build failed; fixed by #19) | `console.academorix.com` (deployed today) | `api.academorix.com` returns "app not found" until the first rollout |

**Deploying:** GitHub Actions is blocked by a GitHub billing hold ("recent account payments have failed").
Until GitHub Support clears it, deploy from the Encore dashboard: app `academorix-xt52` → Environments →
`staging` / `prod` → Deploy → latest `main` commit. When Actions works again:
`gh workflow run backend.yml --repo academorix/academorix --ref main -f skip-tests=true -f env=staging` (and `env=prod`).

After the first prod rollout:
1. Run the review academy (PR #30): `POST https://api.academorix.com/ops/seed-demo` with headers `X-Seed-Key`
   (prod `SeedKey` from Infisical, read from stdin, never printed) and `Idempotency-Key`, body `{"mode":"review"}`.
   Runbook: `docs/staging.md`.
2. Staging: `tools/scripts/seed-env.sh staging`.

## 3. Mobile / App Store

- App Store Connect app id `6818081943`, bundle `app.academorix.mobile`, team X9L33G82W3 (the owner is App Manager).
- Listing text EN + AR pushed with `eas metadata:push` (`apps/mobile/store.config.json`).
- English screenshots uploaded (6 iPhone 6.5", 6 iPad 13"); `06-payments` deliberately left out. Files and the
  regenerator: `apps/mobile/store/screenshots/` (`compose.mjs`, `captions.json`). Arabic set must be re-captured
  after the RTL + i18n merges.
- App Review info filled (username `review@academorix.com`, notes); password = prod `DemoAccountPassword`
  (Infisical prod `/services/backend`), entered by the owner.
- **No build uploaded yet.** All earlier EAS builds failed: HeroUI Pro postinstall "Invalid or inactive CI/CD
  license key". The owner updated EAS env vars. A production build (#5) was started in the app terminal and was
  waiting at "log in to your Apple account? (Y/n)" — answer `n`. Command to start again:
  `cd apps/mobile && EXPO_NO_CAPABILITY_SYNC=1 npx eas-cli@latest build --platform ios --profile production --auto-submit`.
- Before "Add for Review": build attached, App Privacy answers (`apps/mobile/store/APP-PRIVACY.md`), Pricing (Free),
  prod deployed + review academy seeded, **in-app account deletion** (spec 050 task 15 — not built).

## 4. Portraits (demo photos)

- Generator ready: `tools/portraits/gen/gen_gemini.py` (Gemini "Nano Banana") and `gen.py` (Bedrock Stability);
  cast of 54 in `tools/portraits/gen/cast_prompts.json`. Both blocked on billing (Google: no free image quota;
  AWS Marketplace: INVALID_PAYMENT_INSTRUMENT).
- Owner's latest choice: free stock photos (Pexels API key issuance is paused → download from pexels.com pages
  by hand, record each in `services/lib/seed/assets/portraits/LICENSES.json`). Rule: adults = portraits; children =
  action shots without an identifiable face. The seed already uploads any file found at
  `services/lib/seed/assets/portraits/<group>/<slug>.jpg` (+ `-cutout.png`).

## 5. Secrets (names only; values live in Infisical EU, project `academorix`)

- `/services/backend` per env: BetterAuthSecret, SeedKey, DemoAccountPassword (prod 26 chars, staging 22),
  SettingsEnvelopeKey, provider secrets (several prod ones intentionally empty).
- `/agents` (staging env): GEMINI_API_KEY, HEROUI_PERSONAL_TOKEN, UNIWIND_AUTH_TOKEN, CONTEXT7_API_KEY, TURBO_*.
- `/ci`: Encore OAuth client, HEROUI_AUTH_TOKEN (CI/CD key), Cloudflare.
- Never print a value; check presence with `infisical secrets get NAME --env=… --path=… --plain --silent | wc -c`.

## 6. Owner actions outstanding

1. GitHub Support: clear the Actions billing hold for org `academorix`.
2. Encore dashboard: deploy `main` to prod and staging.
3. Terminal: answer `n` for the EAS production build (or restart it with the command in §3).
4. Pick stock photos (or enable billing for Gemini/AWS) for portraits.
5. Decisions in `docs/BACKLOG.md` §8 (18 items) and spec 050 (iPad orientations, account-deletion policy,
   Notes tab).

## 7. Work in flight when this was written

- GLM (opencode) runs queued: `emails-ru` (worktree `.claude/worktrees/glm-emails-ru`), `landing-ru`
  (`.claude/worktrees/glm-landing-ru`). Logs: `.agents/briefs/logs/` in each worktree and
  `/private/tmp/claude-501/glm-*.log`. Review and commit them per `docs/plans/glm-week.md` §3.
- Claude agent: Cyrillic font + studio inputs → new PR from branch `feat/theme-cyrillic`.
