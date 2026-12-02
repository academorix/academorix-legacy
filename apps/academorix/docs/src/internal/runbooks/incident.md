# Incident runbook: monitoring, on-call, rollback

Backlog 1.2. Names only; no values. Owner steps are marked **You**.

## 1. Monitoring (set up once)

| Piece | What | Who |
| --- | --- | --- |
| Uptime monitors + staging twins | `infra/platform/config/betterstack.json` is the list: website, console, API `/health` (expect 200 with `{"ok":true}`; a database failure answers 5xx), API `/health/deep`, sign-in `/auth/ok`, ops console, help centre and academy websites, each with a `staging.` (or `academorix.online`) twin. `node infra/platform/scripts/betterstack-sync.mjs` plans the changes (dry run); `--apply` creates the missing monitors and aligns the rest. It never deletes or pauses one | Engineering keeps the file; a person runs the sync with the token for that one command |
| Heartbeats | Notifications sender (5 min, grace 5 min), emergency alerts sender (5 min, grace 2 min), scheduled jobs (1 h, grace 10 min); since ACA-2933 also the critical crons after each finished run (late pickup check 5 min, payments outbox relay 1 min, Stripe reconciliation daily, account erasure hourly, medical alert flags hourly, message retention daily) and the Pub/Sub delivery canary (5 min, grace 10 min; its HTTP twin is `GET /health/pubsub`). The canary pings only when BOTH hold: the canary event reached its subscriber on time AND safeguarding routing is healthy (the `safety-dsl-rota` subscription has no grant change delayed past 10 minutes, none retrying and no dead letter; section 5b). So a canary incident means Pub/Sub delivery OR safeguarding routing: **canary down: check the DSL rota first** (section 5b, step 1). `GET /health/pubsub` stays about Pub/Sub only (a public answer says nothing about safeguarding). Production only, URLs in the Encore secrets `BetterStackHeartbeat*` (`services/README.md`). The sync reports a missing or changed one and never creates it | Done 25 Nov |
| Status page | Better Stack status page, custom domain `status.academorix.com` (CNAME in Cloudflare DNS, DNS only); the landing already links to `STATUS_URL` in `apps/academorix/landing/src/functions/marketing/site.function.ts` | Done |
| Alert policy | A failure must be seen from at least 2 regions (eu, us, as, au; confirmation period 60 s) before an incident opens. **Production** pages the on-call by **phone call and email**; **staging** alerts by **email and push** only. Set per monitor by the sync from `alertPolicy` in the file | CTO decision, 26 Nov |
| On-call | The owner (interim) until the senior engineer hire (FIG-83). No separate alert mailbox. A suspected personal-data breach escalates 24/7 to the second decider (Qossai) by hand, `breach-procedure.md` §2a, until a second person and an escalation policy are on the Better Stack rota | CTO decision, 26 Nov; second on-call: **You** (ACA-2559) |
| AWS alarms | The infra alerts topic `academorix-infra-alerts` (me-central-1: CloudTrail, GuardDuty, Config, ops data and upload-scan alarms) sends to Better Stack's **Amazon CloudWatch** integration over HTTPS, so no personal inbox subscription has to be confirmed. The owner puts the integration's endpoint in `BETTERSTACK_CLOUDWATCH_URL` (`apps/academorix/docs/src/internal/runbooks/infra-platform.md` §4); the next infra deploy swaps the alert-email subscription for it | Code done; endpoint: owner |
| Post-deploy smoke | `node infra/platform/scripts/post-deploy-smoke.mjs <prod\|staging> [--surface api,web,…]` probes the same checks once, the way the monitors do, with retries. `backend.yml` runs it (surface `api`) and `frontends.yml` runs it (the apps deployed) after every production deploy and every classic-staging deploy; a red check fails the run | Automatic |
| Log alerts | `logAlerts` in `infra/platform/config/betterstack.json`: an incident opens when the backend logs a named line (two, so far, both at error level, 1 in 5 minutes: `identity.account_erased_dead_letter` and `identity.account_erase_failed`, section 5; `safety.dsl_rota_routing_delayed` is a diagnosis line only and pages through the canary heartbeat instead, section 5b), paging the on-call named in `alertPolicy.onCall` (the owner) as the alert policy says for its environment. The sync prints each one (`log alert …`) for a person to set in Better Stack **Telemetry → Alerts** on the backend's logs source; it never creates them. They fire only once the backend's logs reach a Better Stack logs source: on 29 Nov none does (the account holds only the onboarding sample sources), so connecting the Encore logs is the open step (the forwarder is built and off: `infra-platform.md` §12, ACA-2954) | Engineering keeps the file; **You** connect the logs and set the alert from the sync's line |
| GCP backlog alert | `infra/gcp-app/monitoring.tf`: a Cloud Monitoring alert policy "Academorix safeguarding routing backlog" on the `safety-dsl-rota` subscription's `oldest_unacked_message_age` (over 600 s for a minute), sent to Better Stack's **Google Monitoring** integration through a notification channel named in `betterstack_alert_channel` (`envs/<env>.tfvars`). It sees the true backlog: messages Pub/Sub has not handed to the app yet, which the app's own monitor cannot see. Unset = nothing is created (section 5b) | Code done (plan only); **You** create the webhook channel in each project and set its name; the CTO applies once billing is back |
| Backend signals | Encore Cloud tracing, metrics, logs (Encore MCP `trace_list`, `metrics_query`) | Claude (read-only) |
| Business-type gate fails open | When an academy's business type can't be read (no academy row, or tenancy unreachable), the type gate (`makeTypeGate`: medical, medical records, front desk) and config's `moduleFlag` let the module in: the type decides what an academy shows, not who may see it, and every endpoint's permission checks still apply (FIG-88, 28 Nov). Each such decision writes one warn line with code `module_type_unknown` (fields `module`, `reason` = `no_row` or `tenancy_error`, `tenantId`; never a name): watch it in the Encore Cloud logs (Encore MCP `telemetry_logs_aggregate`, grouped by `module` and `reason`); a run of `tenancy_error` means tenancy is down or slow | Automatic; the on-call watches |
| Core module gate fails open | When config can't answer a module flag (it serves the catalogue default, or is unreachable), the server gate keeps a gated module off, except a `core` module (`flags.gates.ts`: the athlete record, registers, pickup, safeguarding, emergency alerts and the rest no academy can switch off), which takes its default (on) so a config outage never closes it for every academy at once (CTO ruling D2 (a), ACA-2630). Every endpoint's permission checks still apply, and an operator's global override off is honoured whenever config answers. Each such decision writes one warn line with code `module_flag_unreadable` (fields `module`, `reason` = `defaults` or `config_error`, `tenantId`, and on an error only its class name; never a name): watch it in the Encore Cloud logs (Encore MCP `telemetry_logs_aggregate`, grouped by `module` and `reason`); a run of `config_error` means config is down or slow | Automatic; the on-call watches |

**Deep health.** `https://api.academorix.com/health/deep` (public, no sign-in) is the deeper signal for the status page: it answers `{"ok":true|false,"checks":{"database":"ok|fail","jobs":"ok|stale|unknown","signIn":"ok|fail","payments":"ok|fail","notifications":"ok|fail"},"checkedAt":"…"}` with 200 when ok and 503 otherwise. `database: ok` proves the config service's database answers a `SELECT 1`. `signIn`, `payments` and `notifications` prove the identity, commerce and notifications services answer and read their own databases (read-only internal probes, never a call to Stripe or a message provider; each gets 3 seconds, and a probe that does not answer in time counts as `fail`), so a failing component names the area to look at first. `jobs: ok` proves the cron-driven background work is running: the every-minute notifications delivery run recorded a heartbeat within the last 15 minutes (`stale` after that, which also fails the check); `unknown` means no run was ever recorded (a fresh environment, or none for 30 days) and does not fail it. The answer is cached in memory for 15 seconds and carries no tenant, person, secret, version or host name. Point a second Better Stack monitor at it (expect 200); keep `/health` as the plain "API answers" monitor.

### Status page posts: only "Investigating" is automatic

When the monitors confirm a failure (section 1: 2 failed checks from 2 regions), the status page may open the incident by itself, and **only** with the standard "Investigating" post. Everything else on the status page is written by a person.

| Post | Who | Wording |
| --- | --- | --- |
| Investigating (opens the incident) | Automatic, from the confirmed alert | Fixed text: "We are investigating a problem with <the affected service>." The service name is the monitor's name; no cause, no data or security statement, no estimate. |
| Identified, Monitoring, any update, any detail | The person on call | Written by hand; at least every 30 minutes (section 2). |
| Resolved | The person on call | Written by hand after checking the monitors are green. A monitor going green does **not** resolve the incident by itself. |

Why: a cause, an impact on data or an all-clear is a statement the company makes. A monitor can say a check failed; it cannot know why, who is affected, or that it is over. A suspected data exposure never goes on the status page automatically (section 2 step 4, and `apps/academorix/docs/src/internal/policies/legal/`).

Setup (**You**, in the Better Stack status-page settings): switch on the automatic incident from a confirmed monitor with the fixed "Investigating" text above, and switch off automatic updates and automatic resolve. The self-hosted Gatus page (`infra/platform/config/gatus.yaml`) shows check results only and posts no incident text at all.

## 2. Incident steps

The full process (severity levels, roles, the privacy and safeguarding track, planned maintenance and the
postmortem) is in `apps/academorix/docs/src/internal/runbooks/incident-standard.md`, the product-neutral standard. The Academorix part
(monitors, status page, maintenance switch, lead and audiences) is in
`apps/academorix/docs/src/internal/runbooks/incident-annex-academorix.md`. Status posts use `apps/academorix/docs/src/internal/runbooks/status-page-templates.md`.
Where this page and those differ, they win.

1. **Acknowledge** the alert. Open an incident on the status page ("Investigating") within 10 minutes.
2. **Triage.** Which surface: landing, console, API, mobile? Did a deploy go out in the last hour (Encore MCP `rollout_list`, Actions run list, `wrangler deployments list`)?
3. **Mitigate first, diagnose after.** If a recent deploy is the likely cause, roll back (section 3). A rollback needs no root cause.
4. **Communicate.** Update the status page at least every 30 minutes. For a suspected exposure of personal data, also start the breach procedure (`apps/academorix/docs/src/internal/runbooks/breach-procedure.md`) at once: tell the owner and Qossai, open the incident record, and note the time we became aware. The initial notice to each affected academy is due within 24 hours of that time and the update within 48 hours (DPA v2.2 section 7); `node packages/academorix/cli/src/core/scripts/deploy/breach-clock.mjs --aware <time>` prints the deadlines. Escalation out of hours follows the breach procedure section 2a.
5. **Resolve.** Mark resolved on the status page, then write the postmortem in the issue within 48 hours (`apps/academorix/docs/src/internal/runbooks/postmortem-template.md`).

## 3. Rollback (one command or click per surface)

| Surface | Action |
| --- | --- |
| Console + landing Workers | `pnpm academorix deploy rollback-frontends <staging\|prod> [console\|web\|all]` (wraps `wrangler rollback`; prod asks you to type `prod`) |
| Backend (Encore) | `pnpm academorix deploy rollback-backend <staging\|prod> <full-sha>` (starts the `backend` workflow with `sha`: no test run, the SHA must be on main; prod asks you to type `prod` and waits for the owner's `/approve` on the approval issue, `apps/academorix/docs/src/internal/runbooks/ci.md`). Find the previous good SHA with the Encore MCP `rollout_list` or the release notes. Actions down: Encore Cloud dashboard → `academorix-xt52` → Environments → env → redeploy that SHA (`apps/academorix/docs/src/internal/runbooks/ci-fallback.md`) |
| Mobile JS update | `eas update:rollback` from `apps/academorix/mobile`; a bad native build is superseded by a new build |
| Database | Migrations are forward-only. Do not roll the backend back past a migration that already ran without checking backward compatibility; PITR restore is a last resort: `backups-and-restore.md` §5a |

Record the previous rollout id and Worker version per env in the release notes before every prod deploy, so the rollback target is known in advance.

## 4. Rollback rehearsal on staging

Rehearse before the pilot and after any change to the deploy workflows or the rollback scripts. Staging
only; never production. Each step is a workflow run, so nothing deploys from a laptop.

1. **Note the targets.** The SHA staging serves now (`curl -s https://staging.api.academorix.com/health`, or
   the Encore MCP `rollout_list`) is `GOOD`; the commit before it on main is `PREV`. Note the console and
   landing Worker versions (`wrangler deployments list` per app).
2. **Green before.** `node infra/platform/scripts/post-deploy-smoke.mjs staging`: every check passes.
3. **Roll the frontends back.** `pnpm academorix deploy rollback-frontends staging all`, then
   `node infra/platform/scripts/post-deploy-smoke.mjs staging --surface web,console,help,ops`.
4. **Roll the backend back.** `pnpm academorix deploy rollback-backend staging <PREV>`; the run waits until
   `/health` reports `PREV` and runs the post-deploy smoke itself. Time it from the command to a green smoke.
5. **Roll forward.** `pnpm academorix deploy rollback-backend staging <GOOD>` and run `frontends` on main
   with env `staging` (or push nothing and re-run the last staging `frontends` run). Smoke again: all green.
6. **Record** the result in the table below (date, who, both SHAs, minutes per surface, anything that did not
   go as written) and fix this section when a step was wrong.

Pass: both surfaces back on `PREV` and forward on `GOOD`, each within 15 minutes, smoke green after each
step, and no monitor paged production.

| Date | Who | GOOD → PREV → GOOD | Frontends (min) | Backend (min) | Notes |
| --- | --- | --- | --- | --- | --- |
| _not yet run_ | | | | | First run is open on ACA-8 (needs staging serving main, ACA-1990) |

## 5. Account erasure alerts (`identity.account_erased_dead_letter`, `identity.account_erase_failed`)

Legal v2.2 promises that a deletion request is fully erased within 30 days. identity erases the
account 28 days after the request and publishes `account-erased`; every service holding a copy
clears it in its own subscription (`ACCOUNT_ERASED_SUBSCRIPTIONS` in
`services/platform/service-kit/account-erased-retry.ts`, each retrying 20 times over at most about seven hours). The
dead-letter alert (`identity.account_erased_dead_letter`) means one subscription failed one of its last attempts for one member: every failure from
attempt 18 of 21 (`maxRetries - ALERT_MARGIN_RETRIES`) logs it, so the message is about to go to that
subscription's dead letter, and that service still holds the member's copy. A few duplicate pages for
the same member and subscription are expected (up to four, attempts 18 to 21): one incident is
enough, the rest are the same failure. There are about two days left before the deadline.

The line carries `subscription` (which handler), `userId` (the member's `usr_` id), `attempt` and
`error`; no name, email or other personal data. Put only the id in the incident, never a name.

1. **Acknowledge** the alert. Note the time and the `userId`.
2. **Find the cause** in that service: Encore MCP `trace_list` for the subscription (the alert names
   it), or the Encore Cloud logs. Typical causes: the service's database did not answer, a migration
   has not run, object storage refused a delete.
3. **Fix and deploy** the usual way (`apps/academorix/docs/src/internal/runbooks/ci.md`). Every handler is safe to run again: it
   clears what is still there and leaves the rest.
4. **Redeliver** the message to that subscription from its dead letter in the cloud the environment
   runs on (Encore Cloud → environment → Infrastructure → Pub/Sub → `account-erased` → the
   subscription). On AWS, start a dead-letter redrive back to the subscription's queue. On Google
   Cloud, publish the same message again to `account-erased`: the other subscribers run again and
   clear nothing twice.
5. **Check** that the redelivery's trace has no error and that no new alert came.
6. **If it cannot be done by day 30** after the request (identity `deletion_requested_at` for that
   user), tell the privacy lead at once (`apps/academorix/docs/src/internal/runbooks/privacy-lead.md`): a missed erasure deadline
   is their decision, not the on-call's.

**`identity.account_erase_failed`: the hourly erase sweep could not erase one account.** The same
on-call is paged (`alertPolicy.onCall`). identity rolled the erasure back and published nothing, so
the account is untouched and the next hourly run tries it again; the line pages again on every run
that fails (carries `userId` and `error` only). Find the cause in identity (Encore MCP `trace_list`
for `erase-deleted-accounts`; typical: identity's database, or publishing `account-erased` failed),
fix and deploy, then check that a later run set `erased_at` for that user and no new alert came. Step
6 above applies: past day 30, tell the privacy lead.

## 5b. Safeguarding routing delayed (Pub/Sub canary down; `safety.dsl_rota_routing_delayed`)

safety keeps the Designated Safeguarding Lead rota from iam's `grant-changed` events (subscription
`safety-dsl-rota`). While it is late, a new concern can be routed to a lead who was removed, or to no
lead.

**How it pages.** Not through a log alert (that would page nobody until the backend's logs reach
Better Stack). The Pub/Sub delivery canary (`services/platform/config/src/modules/config/actions/pubsub-canary.ts`) asks safety
before every heartbeat ping (internal read `GET /internal/safety/dsl-rota-delivery/health`,
tenant-free, counts only) and pings `BetterStackHeartbeatPubsubCanary` only when the rota's routing
is healthy: no grant change undelivered for over 10 minutes, no message retrying after a failed
attempt, no dead letter. If safety does not answer within 3 seconds, the ping is withheld too. A
withheld ping logs `pubsub_canary_ping_withheld` with one word (`late`, `dsl_rota_unhealthy`,
`dsl_rota_unreadable`). With no ping, Better Stack opens the incident "Academorix Pub/Sub delivery
canary" within about 15 minutes (period 5 min, grace 10 min). The thresholds are
`DSL_ROTA_DELIVERY_THRESHOLDS` in `services/care/safety/src/modules/dsl_rota/functions/dsl-rota-delivery-model.ts` (config, not
secrets).

**The true backlog.** A message Pub/Sub has not handed to safety yet is invisible to the app. The
Cloud Monitoring alert policy "Academorix safeguarding routing backlog" (`infra/gcp-app/monitoring.tf`)
watches the subscription's `oldest_unacked_message_age` (over 600 s) and notifies Better Stack's
Google Monitoring integration. It is plan only until billing is back (section 1, "GCP backlog alert").

**Retries.** The subscription retries a failing grant change 16 times, waiting 10 s and doubling up
to 5 minutes (`retryPolicy` in `services/care/safety/src/modules/read_model/listeners/wiring.listener.ts`, pinned by
`dsl-rota-delivery-model.test.ts`): 10 + 20 + 40 + 80 + 160 = 310 s, then 11 × 300 s = 3300 s, so the
17th and last attempt lands about 3610 s (60 minutes) after the first. After that the message
dead-letters and safety counts it.

**For diagnosis** the check cron `safety-dsl-rota-delivery-check` (every minute,
`services/care/safety/src/modules/dsl_rota/actions/dsl-rota-delivery.ts`) logs `safety.dsl_rota_routing_delayed` once when a
grant change has waited over 10 minutes and once for each new dead letter. The line says
"safeguarding routing delayed" with `reasons` (`oldest_undelivered`, `dead_letter`),
`oldestUndeliveredMinutes` and `deadLetters`: no academy, person, grant or case, ever. Nothing
pages on it.

1. **Canary down: check the DSL rota first.** Acknowledge the incident. Read the Encore Cloud logs
   for `pubsub_canary_ping_withheld`: `dsl_rota_unhealthy` or `dsl_rota_unreadable` means
   safeguarding routing (go on here); `late`, or no such line at all (no canary arrived), means
   Pub/Sub delivery as a whole (look at the `monitoring-canary` topic and `GET /health/pubsub`).
   The latest `safety.dsl_rota_routing_delayed` line gives the counts.
2. **Find the cause**: Encore MCP `trace_list` for the `safety-dsl-rota` subscription (errors in
   `onGrantChanged`: iam's `resolve` or safety's database not answering).
3. **Fix and deploy** the usual way. A duplicate of the same grant change does no harm (the
   handler adds the lead only if missing and removes only if present; a `revoked` asks iam what the
   person holds now). A `given` is applied as it says, without asking iam, so a stale one replayed
   after a later revoke would put a removed lead back: hence the check in step 4.
4. **Replay the dead-lettered grant changes** (the DSL or the on-call operator; there is no replay
   tool in the repo, so it is done in the cloud console). Never copy a message body into a ticket,
   chat or this page: it names an academy and a person. For **each** message, first check that it
   still holds: for `kind: "given"`, the person still has the `dsl` role in that academy; for
   `kind: "revoked"`, they no longer have it (iam is the truth: the person's current roles in that
   academy). A message that no longer holds is **not** replayed: ack (drop) it, because a later
   grant change already set the rota.
   - **Google Cloud** (production `academorix-prod`, staging `academorix-staging`): Encore Cloud →
     the environment → Infrastructure → Pub/Sub → topic `grant-changed` → subscription
     `safety-dsl-rota` shows its GCP subscription and dead-letter topic. In the Google Cloud
     console, Pub/Sub → Subscriptions → the dead-letter topic's subscription → **Messages** →
     **Pull** (leave "Enable ack messages" off while you check). Google Cloud cannot deliver to one
     subscription only, so a message that holds is published again, data and attributes unchanged,
     to the `grant-changed` topic (Pub/Sub → Topics → `grant-changed` → **Messages** → **Publish
     message**); then ack it on the dead-letter subscription. The other `grant-changed` subscribers
     (the leavers handlers in assistant, marketing, community, identity and tenancy) run again for
     it: since the message still holds, they find their work already done.
   - **AWS**: after the same check, start a dead-letter redrive from the `safety-dsl-rota`
     dead-letter queue back to its source queue (SQS → the dead-letter queue → **Start DLQ
     redrive**); it reaches safety only. Delete a message that no longer holds from the
     dead-letter queue first.
5. **Clear the dead-letter count** once every replayed message was handled (its trace has no error).
   **Use Ops → Health → "Safeguarding routing" → Clear dead-letter count** (ACA-2960): the roster's
   `support` capability, a fresh second factor and a reason; the operator trail keeps who, when, the
   reason and the count (`dsl_rota.dead_letters_clear_requested`, `dsl_rota.dead_letters_cleared`),
   never an academy, person or case. The same section shows the health read of step 6. The API
   explorer route below is the fallback when Ops is unreachable: call `safety.clearDslRotaDeadLetters` (`POST /internal/safety/dsl-rota-delivery/dead-letters/clear`,
   no body; it answers `{ "cleared": <count> }`) by the route below. The health read is healthy
   again, the canary pings on its next run (within 5 minutes) and Better Stack closes the heartbeat
   incident by itself.
6. **Check** that `safety.dslRotaDeliveryHealth` (`GET /internal/safety/dsl-rota-delivery/health`,
   same route) answers `"healthy": true` and the canary heartbeat is up. Until the rota is right,
   the academy's safeguarding concerns may be unread: if a case may have reached no reader, follow
   the privacy and safeguarding track (section 3) in `apps/academorix/docs/src/internal/runbooks/incident-standard.md`.

**How an operator calls the two internal endpoints (steps 5 and 6).** Both are `expose: false`
(`services/care/safety/src/modules/dsl_rota/actions/dsl-rota-delivery.ts`): the API gateway never serves them from the internet,
so a `curl` to `api.academorix.com` cannot reach them, and neither Encore MCP can either (the local
one's `call_endpoint` reaches only `encore run`; the Encore Cloud one has no call tool). The route is
the one this repo already uses for an operator-run private endpoint in a deployed environment
(`seedTestAcademy` in `services/platform/tenancy/src/database/seeders/dev-seed.seeder.ts`, `apps/academorix/docs/src/internal/standards/demo-accounts.md`): **Encore
Cloud's API explorer, on the environment itself**. It needs a member of the Encore Cloud app with
access to that environment (the on-call operator; the DSL asks them).

**Rule: practise on `staging-gcp` first.** The first operator practises the WHOLE route on
`staging-gcp` (read health, clear, read health again, and record the incident note) before ever
touching production. Nobody calls production through the API explorer until that practice is
recorded (who, when) in the runbook's practice log (below, "Practice log").

| Environment | Where | Endpoint to call |
| --- | --- | --- |
| `production-gcp` | Encore Cloud → the app → environment `production-gcp` → **API Explorer** | service `safety` → `dslRotaDeliveryHealth` (GET) or `clearDslRotaDeadLetters` (POST, empty body) → **Call** |
| `production-aws` (once it exists: the Encore Cloud environment on AWS, `cbc6fc6270:docs/plans/runway-standard-implementation-2026-11-17.md`) | Encore Cloud → the app → environment `production-aws` → **API Explorer** | the same two |
| `staging-gcp` (to practise first) | the same, environment `staging-gcp` | the same two |

- **Order**: health first (note `deadLetters`), clear once, health again (`deadLetters: 0`). Clear
  only after step 4: clearing earlier hides dead letters that were never replayed, and the canary
  would ping while the rota is still wrong. A second clear is harmless (it answers `cleared: 0`).
- **Both answers are counts only** (`healthy`, `reasons`, `oldestUndeliveredMinutes`,
  `retryingMessages`, `deadLetters`; `cleared`): no academy, person, grant, case or message. Write
  in the incident record only the environment, the time (UTC), who ran it and those counts. Never a
  message body (step 4).
- **Trail**: the call shows in that environment's traces in Encore Cloud (endpoint
  `safety.clearDslRotaDeadLetters`), and safety logs `dsl_rota_dead_letters_cleared` at warn level
  with the subscription and the count. Through the API explorer no reason is asked and nothing is
  written to the operator trail, so the incident record is where the reason goes; through Ops
  (step 5) the reason and the count are in the operator trail.
- **If Ops is unreachable and the API explorer does not list `safety` → `clearDslRotaDeadLetters`
  for that environment**, stop and tell the CTO: production then has no supported route for this
  step. The audited Ops action (roster `support`, step-up, a reason, counts only) is the supported
  route (ACA-2960, closing the ACA-2933 r3 finding).

**Practice log.** One row per practice run of the route above (health, clear, health again, incident
note). Write only the date (UTC), who ran it, the environment and the result in counts (for example
"listed; healthy, deadLetters 0; cleared 0; healthy", or "endpoint not listed: told the CTO"):
never a message body, academy or person. Production stays closed to this route until the first
`staging-gcp` row is here.

| Date (UTC) | Operator | Environment | Result |
| --- | --- | --- | --- |

## 5. Maintenance mode (ACA-2928)

While maintenance is on, the edge Worker answers the approved outage page (the academy-sites outage
page: 15 languages, right to left where needed, "Try again" and a link to `status.academorix.com`) with
`503`, `Retry-After: 60`, `Cache-Control: no-store` and `X-Robots-Tag: noindex` for: `console.`,
`auth.`, `go.`, every `<slug>.academorix.com` academy host, custom hostnames that reach the console,
`ops.` and Oversight. Never switched: `academorix.com` / `www.`, `apps.`, `help.`, `status.`, `api.`,
`assets.`, `downloads.`, the pitch deck and the academy websites (`*.sites.academorix.com`,
`*.academorix.site`, `*-sites-staging.academorix.com`), which keep their own outage page. On Ops,
`/maintenance`, `/sign-in`, `/api/*` and the built files keep working so an operator can turn it off.

**Who turns it on and off, and how.** The table is in `incident-annex-academorix.md` section 4. In
short: the lead decides; the on-call operator (roster `support`) switches it in **Ops > Platform >
Maintenance** (`ops.academorix.com/maintenance`): an end time at most 8 hours away, a reason (10 to 500
characters), "Confirm it's you". It ends by itself at the end time; "Turn off maintenance" ends it
sooner. It is in the operator trail (Ops > Change history, `maintenance.*`).

**Break-glass (the API is down).** Without the API there is no roster, step-up or trail, so the normal
switch writes nothing (`maintenance_api_unreachable`). Break-glass is its **own Cloudflare Access
application** on the path `/ops-maintenance/break-glass` of the Ops hosts, with an email allow policy (the
owner and the named operators, kept in Cloudflare only, never in this repository;
`apps/academorix/docs/src/internal/runbooks/ops-access.md` step 7). The Ops Worker checks that path's Access token against the team's
certs (`https://academorix.cloudflareaccess.com/cdn-cgi/access/certs`), its issuer, expiry and issued-at,
and that its audience is that application's AUD tag: `BREAK_GLASS_ACCESS_AUD` in
`apps/academorix/ops/wrangler.jsonc` `vars` (configuration, not a secret). The Ops application's token does not
open it, and its token opens nothing else in Ops. **Empty AUD = break-glass is off** (the shipped default:
`503 maintenance_break_glass_not_configured`); a missing or bad token answers `403`. It accepts only
**turning it ON**, only while `API_ORIGIN/health` is not healthy (otherwise `409
maintenance_break_glass_api_reachable`: use the normal switch), with the end time still required (at most
8 hours away). In Ops > Maintenance the page sends an ON refused with `maintenance_api_unreachable` once
more to the break-glass path by itself; `maintenance_break_glass_sign_in_needed` means: open
`https://<ops host>/ops-maintenance/break-glass` in the browser, sign in there (it answers the switch state
and the address you signed in with), go back to Ops > Maintenance and press again. The switch is written
unaudited and journalled; the trail row (`maintenance.break_glass_on`, "(break-glass)", with the address)
is added when the API answers again. **Turning it OFF always needs the API** (the normal path, refused
while the API is down; the break-glass path refuses OFF too): once the API answers again, turn it off in
Ops as usual, or it ends by itself at its end time. An automatic switch-on is separate and still ends by
itself at the first healthy check.

**Setting up break-glass (once; staging first).**

1. **CTO (Idris)**: create the policy and the application with the bodies in `apps/academorix/docs/src/internal/runbooks/ops-access.md`
   step 7, in the Academorix Cloudflare account (agents make no Cloudflare writes), and pass the
   application's AUD tag (not a secret) to the build lane.
2. **Build lane**: put the AUD tag in `env.staging.vars.BREAK_GLASS_ACCESS_AUD` in
   `apps/academorix/ops/wrangler.jsonc`; Lukas lands it and the operator Worker deploys to staging through CI
   (`frontends.yml`).
3. **Owner** (agents never sign in): sign in once through the break-glass path on staging. Open
   `https://staging.ops.academorix.com/ops-maintenance/break-glass`, sign in with an allowed address: the
   answer is the switch state with `breakGlass.email` = your address. In a private window, an address that
   is not on the list must get Access's block page. Then open `https://staging.ops.academorix.com` and
   check Ops still opens (Access may ask once more: two applications share the host).
4. **Production**: the same AUD tag in the top-level `vars` (one application covers both hosts), through
   the normal lane; the production deploy goes through the GitHub Environment approval (the owner).

**Automatic.** The edge Worker's cron checks `API_ORIGIN/health` every minute (5 s timeout). After 3
failed checks in a row it turns maintenance on; the first healthy check turns it off. A manual "on"
always wins; turning manual off never ends an automatic one while the API is still failing.

**Where it lives.** One KV namespace per environment, bound as `MAINTENANCE` to the edge Worker and the
Ops Worker (the same id in `workers/platform/edge/wrangler.jsonc` and `apps/academorix/ops/wrangler.jsonc`): keys
`maintenance:manual` (Ops), `maintenance:auto` (the cron) and `maintenance:journal:*` (switches waiting
for the operator trail). The edge reads it at most once per 15 seconds per isolate; a KV failure keeps
the last answer, or "off". Code: `workers/platform/edge/src/functions/maintenance.ts`, `apps/academorix/ops/src/worker/maintenance.ts`,
`services/platform/support/src/modules/support/actions/maintenance-switch.ts`.

**One-time setup (Lukas, before the first deploy of this change).** Creating a namespace is a
Cloudflare write; run from `workers/platform/edge` with the Academorix account:

```bash
cd workers/platform/edge
pnpm exec wrangler kv namespace create academorix-maintenance-staging
pnpm exec wrangler kv namespace create academorix-maintenance
```

Each prints an `id`. Put the staging id in place of `ACA-2928-PLACEHOLDER-staging-maintenance-kv-id`
and the production id in place of `ACA-2928-PLACEHOLDER-production-maintenance-kv-id`, in BOTH
`workers/platform/edge/wrangler.jsonc` (top level = production, `env.staging`) and `apps/academorix/ops/wrangler.jsonc`
(top level = production, `env.staging`). `src/maintenance.test.ts` fails if the two files disagree. A
deploy with a placeholder id fails, so this comes first.

**Deploy.** The edge and operator Workers deploy through CI (`frontends.yml`) after the change lands,
staging first; production through the GitHub Environment approval. In production the edge owns
`console.`, `auth.` and `go.` today (`workers/platform/edge/src/functions/owned.function.ts`), so the switch
covers those hosts; `ops.`, the academy hosts and custom hostnames still reach their own routes until
their moves (`edge.md`, "Maintenance move") and do not switch yet.

**Emergency without Ops.** With the namespace id and a Cloudflare login, a person can write the switch
by hand (it is plain JSON):

```bash
cd workers/platform/edge
pnpm exec wrangler kv key put --namespace-id <id> maintenance:manual \
  '{"on":true,"until":"<ISO end time>","reason":"<why>","by":"<name>","at":"<ISO now>","audited":false}'
pnpm exec wrangler kv key delete --namespace-id <id> maintenance:manual   # off
```

Record it in the incident's issue: a hand write never reaches the operator trail.

## 6. Status in the product (ACA-2938)

Better Stack stays the one place incidents live. The product shows only a small signal; there is no
incident console for academies.

**"System status" link.** In the console (account menu, Help panel, command palette), the phone app
(Help & support) and Ops (foot of the sidebar). It opens `status.academorix.com`: one shared address,
`STATUS_URL` in `packages/academorix/domain/src/core/site/status-file.ts`. The label is `support.help.systemStatus`
in all 15 languages.

**The status file.** The edge Worker's cron (every minute, beside the maintenance health check) reads the
status page's **public** feed (`STATUS_FEED_URL`, `https://status.academorix.com/feed.rss`; no Better
Stack token anywhere, no client token) and keeps one small answer in KV (the `MAINTENANCE` namespace, key
`status:file`): `state` (`operational`, `incident`, `maintenance`), the maintenance `phase` (`planned`,
`running`), the report's `title`, `start`, `url` and public `id`. The edge answers it itself at
`GET /_status.json` on the console's hosts, Ops and Oversight, so it works with the API down and while
maintenance is on (`Cache-Control: public, max-age=30`). Code: `workers/platform/edge/src/functions/status-feed.ts`,
`workers/platform/edge/src/functions/status.ts`; the reader side is `status-file.ts` in `@academorix/domain`.

- A report is open until its newest update carries **either** closing signal (CTO rulings, r2 and r3;
  `apps/academorix/docs/src/internal/runbooks/status-page-templates.md`):
  - (a) the update's **title** starts with a closing template's prefix: `Resolved:` or `تم حل`
    (section 4), `Maintenance complete` or `اكتملت الصيانة` (section 6), read after the product lead and
    Better Stack's maintenance prefixes;
  - (b) the update's **text opens** with the closing template's fixed words: `The problem with … is
    resolved` or `تم حل المشكلة في` (section 4), `The planned maintenance is complete` or
    `اكتملت الصيانة المجدولة` (section 6), read after the product lead.

  The product lead is `{product}: ` as the templates write it: `Academorix: ` in English text and
  `أكاديموريكس: ` inside Arabic text (owner, 1 Dec 2026), so an English-first and an Arabic-first post
  both close. The edge reads either name from one list (`PRODUCT_LEADS` in `status-feed.ts`), followed by
  the templates' colon `:`; any other lead (another name or spelling, no colon, an Arabic comma) is not
  taken off, so what follows it does not close.

  Only those fixed words count. Free text does not close a report, even when it says "resolved"
  (`We have resolved part of …`, `The problem with sign-in is not resolved yet`), and neither does the
  word anywhere else in a title: a report closed in other words stays up until it has been quiet for 24
  hours (the backstop).
- **Closing a report: belt and braces.** Post the closing template's update word for word (section 4
  Resolved, or section 6 Maintenance completed; English and Arabic in the same post, English first)
  **and** rename the report's title to that template's title (`Academorix: Resolved: the problem with …`
  / `أكاديموريكس: تم حل المشكلة في …`, or `Academorix: Maintenance complete` / `أكاديموريكس: اكتملت
  الصيانة`). Either one alone closes the banner; doing both means a slip in one still closes it. Then
  check `/_status.json` says `operational` within a few minutes. If it does not, compare the title and
  the update with the template word for word (a missing `Academorix: ` or `أكاديموريكس: ` lead is fine;
  other words before the template's are not). The 24-hour backstop clears it in any case.
- An incident with no update for 24 hours, maintenance under way with none for 24 hours, and maintenance
  to come older than 14 days are not shown.
- If the feed cannot be read for 15 minutes, the file says `operational`: the banner never shows on a guess.
- Staging reads the production feed until a staging status page exists (no staging page today).
- **Staging-only override** (to see a banner on staging without posting on the public page): put a key
  `status:override` in the staging `MAINTENANCE` namespace. It wins over the feed while it stands and is
  read at most every 30 seconds per isolate. The production edge never reads it (`EDGE_ENV` must be
  `staging`; `workers/platform/edge/src/__tests__/status.test.ts` proves production ignores it).

  ```bash
  cd workers/platform/edge
  pnpm exec wrangler kv key put --namespace-id <staging id> status:override \
    '{"state":"incident","title":"Staging test","until":"2026-12-01T12:00:00Z"}'
  # maintenance: {"state":"maintenance","phase":"planned"}  (phase planned | running, default running)
  # force no banner over a live incident: {"state":"operational"}
  # a new dismiss key after you closed the banner: add "ref":"test2"
  pnpm exec wrangler kv key delete --namespace-id <staging id> status:override   # end it
  ```

  `until` (optional) ends it by itself; anything unreadable or an `until` in the past is ignored. The
  file's `id` is `override/<ref>` (default `override/staging`), so it is easy to tell apart.
- Check it: `curl -s https://staging.console.academorix.com/_status.json` (the edge answers with
  `X-Academorix-Edge: status`).

**The banner.** Not drawn yet: the incident and maintenance states of the app strip (console) and the
phone app's banner need a board first (ACA-2938, "board needed"). The data and the reader
(`statusBanner`, dismissed per report and state) are ready for it.

**Email to academies (SEV1, SEV2, planned maintenance).** In **Ops > Platform > Status email**
(`ops.academorix.com/status-email`), roster `support`:

1. Choose the incident (an open Ops incident of severity critical = SEV1 or major = SEV2) or the
   maintenance (its status page reference, e.g. `maintenance/1140656`), the text (Investigating,
   Identified, Monitoring, Resolved; Scheduled maintenance, Maintenance completed), the service (the
   annex's approved names only) and its times (UAE time is written for you), and all academies or the
   ones named. `{date}` is always the window's real day and date (UAE time, each language's
   words), never the templates' example (`Monday 7 December 2026`).
2. **Preview.** The server fills the approved texts, English then Arabic, and says how many academies
   it reaches. Nothing is sent.
3. Get the owner's approval of this email (each send needs one until an email template is approved), then
   **Send** with where the owner approved it, a reason and "Confirm it's you".

It goes to the owners and admins of each academy (never families), one email per person, through the
notifications service's email path and rate limit. One send per text per incident or maintenance; a
second is refused. The operator trail (`status_notice.sent`) keeps counts only: academies, people, sent,
not sent, skipped. Code: `services/platform/support/status-notice*.ts`,
`services/platform/notifications/status-notice*.ts`, `apps/academorix/ops/src/screens/status-notice.tsx`.
