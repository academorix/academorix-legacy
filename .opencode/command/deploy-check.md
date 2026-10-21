---
description: "Read-only deploy health: API /health, Encore rollouts, Cloudflare Workers, EAS builds, secrets drift (names only)"
agent: inspector
subagent: true
---

Check deploy health. **Read-only** — deploy nothing, set nothing, start no build. Scope: $ARGUMENTS
(default: staging and prod).

1. **API health:** webfetch `https://api.academorix.com/health` and
   `https://staging.api.academorix.com/health` — expect 200 `{"ok":true}`.
2. **Encore (`encore-cloud` MCP, app `academorix-xt52`):** `rollout_list` per env → latest rollout id,
   commit, status; for a failure `rollout_get` + `rollout_logs` (stage that failed, message).
   `deploy_failed` with a healthy `/health` is usually the slow App Run switchover (HANDOVER §5.4).
   Compare the deployed commit with `git log -1 origin/main`.
3. **Secrets drift (names only):** `git grep -h -o 'secret("[A-Za-z0-9]*")' origin/main -- services | sort -u`
   vs the `encore-cloud` MCP `secret_list` per env. Report missing names; **never** read or set values.
4. **Cloudflare (`cloudflare-api` MCP):** latest deployment of `academorix-console`,
   `academorix-console-staging`, `academorix-web`, `academorix-web-staging` (version id, date); the
   `*/*` route → `academorix-console`; DNS `AAAA *` and `AAAA tenants` proxied.
5. **EAS (`expo` MCP):** `build_list` last 5 for `@academorix/academorix` (platform, profile, status,
   version/build number, commit). Flag any build not started by the owner and any EAS workflow with a
   `push`/`pull_request` trigger in `apps/mobile/.eas/workflows/` (cost trap).
6. Output a table: Surface | Env | Deployed version/commit | Health | Drift vs main | Owner action.
   Owner actions name the exact command from `.opencode/rules/deploys.md`.
