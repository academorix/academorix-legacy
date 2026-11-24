# Incident runbook: monitoring, on-call, rollback

Backlog 1.2. Names only; no values. Owner steps are marked **You**.

## 1. Monitoring (set up once)

| Piece | What | Who |
| --- | --- | --- |
| Better Stack uptime monitors | `https://academorix.com`, `https://console.academorix.com`, `https://api.academorix.com/health` (public, expect 200 with `{"ok":true}`; a database failure answers 5xx), plus the three `staging.` twins at lower priority | You (account) |
| Status page | Better Stack status page, custom domain `status.academorix.com` (CNAME in Cloudflare DNS, DNS only); the landing already links to `STATUS_URL` in `apps/web/lib/marketing/site.ts` | You |
| Alerts | Confirm after 2 failed checks from 2 regions; email + phone call for prod monitors | You |
| On-call | The owner (no rota) | You |
| Backend signals | Encore Cloud tracing, metrics, logs (Encore MCP `trace_list`, `metrics_query`) | Claude (read-only) |

**Deep health.** `https://api.academorix.com/health/deep` (public, no sign-in) is the deeper signal for the status page: it answers `{"ok":true|false,"checks":{"database":"ok|fail","jobs":"ok|stale|unknown"},"checkedAt":"…"}` with 200 when ok and 503 otherwise. `database: ok` proves the config service's database answers a `SELECT 1`. `jobs: ok` proves the cron-driven background work is running: the every-minute notifications delivery run recorded a heartbeat within the last 15 minutes (`stale` after that, which also fails the check); `unknown` means no run was ever recorded (a fresh environment, or none for 30 days) and does not fail it. The answer is cached in memory for 15 seconds and carries no tenant, person, secret, version or host name. Point a second Better Stack monitor at it (expect 200); keep `/health` as the plain "API answers" monitor.

## 2. Incident steps

1. **Acknowledge** the alert. Open an incident on the status page ("Investigating") within 10 minutes.
2. **Triage.** Which surface: landing, console, API, mobile? Did a deploy go out in the last hour (Encore MCP `rollout_list`, Actions run list, `wrangler deployments list`)?
3. **Mitigate first, diagnose after.** If a recent deploy is the likely cause, roll back (section 3). A rollback needs no root cause.
4. **Communicate.** Update the status page at least every 30 minutes. For a suspected exposure of personal data, also start the breach procedure (`docs/runbooks/breach-procedure.md`) at once: tell the owner and Qossai, open the incident record, and note the time we became aware. The notice to each affected academy is due within 48 hours of that time.
5. **Resolve.** Mark resolved on the status page, then write a short post-mortem in the issue (timeline, cause, fix, prevention).

## 3. Rollback (one command or click per surface)

| Surface | Action |
| --- | --- |
| Console + landing Workers | `bash tools/scripts/rollback-frontends.sh <staging\|prod> [console\|web\|all]` (wraps `wrangler rollback`; prod asks you to type `prod`) |
| Backend (Encore) | `bash tools/scripts/rollback-backend.sh <staging\|prod> <full-sha>` (starts the `backend` workflow with `sha`: no test run, the SHA must be on main; prod asks you to type `prod` and waits for the owner's `/approve` on the approval issue, `docs/runbooks/ci.md`). Find the previous good SHA with the Encore MCP `rollout_list` or the release notes. Actions down: Encore Cloud dashboard → `academorix-xt52` → Environments → env → redeploy that SHA (`docs/runbooks/ci-fallback.md`) |
| Mobile JS update | `eas update:rollback` from `apps/mobile`; a bad native build is superseded by a new build |
| Database | Migrations are forward-only. Do not roll the backend back past a migration that already ran without checking backward compatibility; PITR restore is a last resort: `backups-and-restore.md` §5a |

Record the previous rollout id and Worker version per env in the release notes before every prod deploy, so the rollback target is known in advance.
