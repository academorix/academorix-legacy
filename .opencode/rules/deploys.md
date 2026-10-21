# Deploys — manual, owner-run

Source: docs/HANDOVER.md §5.4 and §6, memory `reference-manual-deploy`, `reference-ci-box-ec2`
(EAS cost trap), `docs/standards/release-smoke-checklist.md`, `docs/releases/v1.0.0.md`.

Agents **prepare and check** deploys; the owner runs them. Every command below is behind an `ask`
permission. Read-only health checks are `/deploy-check`.

## Backend (Encore app `academorix-xt52`, envs `staging`, `prod`)
- Owner: Encore dashboard → Environments → env → Deploy → **commit hash** → tick Skip Tests.
- A **new `secret()` must exist in that environment first** or provisioning fails with
  `secret key(s) not defined`. Compare `git grep 'secret("' origin/main -- services` with the
  Encore Cloud MCP `secret_list` (names only) and hand the owner the missing names.
- "not yet serving traffic" after ~4 min is a slow App Run switchover. Check
  `https://api.academorix.com/health` / `https://staging.api.academorix.com/health` before calling it down.
- Read stages with the `encore-cloud` MCP: `rollout_list`, `rollout_get`, `rollout_logs`, `build_logs`.
- Staging first, then prod **from the same commit**, only after tests are green and the staging smoke
  checklist passes. Record rollout ids in `docs/releases/v1.0.0.md`.
- Rollback scripts exist (`tools/scripts/rollback-backend.sh`, `rollback-frontends.sh`) — owner-run.

## Console and landing (Cloudflare Workers)
- Owner: `bash tools/scripts/deploy-frontends.sh staging|prod [console|web|all]` from a **clean
  checkout of the commit** (a worktree at origin/main), never the dirty main checkout. It reads
  `CLOUDFLARE_*` and optional public keys from Infisical `/ci`.
- Workers: `academorix-console[-staging]`, `academorix-web[-staging]`. Zone `academorix.com`.
- Before prod: CORS in `services/encore.app` (owner edits) and `X-Tenant-Hint` in `allow_headers`.

## Mobile (EAS) — every build costs money
- **Always from `apps/mobile`, never the repo root.** A root `app.json` / `eas.json` means someone ran
  it from the root: delete those strays, don't commit them.
- `npx eas-cli build --platform all --profile production`, then
  `npx eas-cli submit --platform all --latest`. The Starter credit is used up — the account is
  pay-as-you-go. Ask before every build; never loop builds to "try again".
- EAS workflows in `apps/mobile/.eas/workflows/*.yml` are **manual only**. Never add a
  `pull_request` / `push` trigger: a PR-triggered e2e build cost ~$289 in overage (fixed by #624).
  Branches cut before `f17d68d9` still carry the old trigger — check before pushing one.
- iOS submit needs the owner's App Store Connect API key (Admin on team `X9L33G82W3`).
- Build-time tokens (`HEROUI_AUTH_TOKEN`, `UNIWIND_AUTH_TOKEN`) are EAS secrets; the HeroUI Pro
  installer fails without them on EAS and on Encore builds — that is an owner item, not a code fix.
