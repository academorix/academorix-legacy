# Incident runbook: monitoring, on-call, status page, rollback

Backlog 1.2. Names and public URLs only; no token, phone number or password is written here.
Steps marked **You** need a human (an account, a person, a DNS record); everything else is in the repo.

| Piece | Where it lives |
| --- | --- |
| Monitors + status page definition | `tools/scripts/betterstack.config.json`, applied by `tools/scripts/betterstack-sync.mjs` |
| Probe a surface by hand | `bash tools/scripts/status-check.sh [staging\|prod\|all]` (`pnpm ops:status`) |
| Rollback, every surface | `bash tools/scripts/rollback.sh <staging\|prod> [backend\|console\|web\|frontends\|all]` (`pnpm ops:rollback`) |
| Status page link in the landing | `STATUS_URL` in `apps/web/lib/marketing/site.ts` (footer / navigation; `/resources/status` redirects there) |

## 1. Set up once (launch week)

### 1.1 Account and token (You)

1. Better Stack account (Uptime / Incidents + Status pages). Invite the second on-call person as a team member.
2. Settings → API tokens → create an **Uptime API token**. Keep it in your password manager or Infisical; the sync
   script reads it from the environment only, as `BETTERSTACK_API_TOKEN`:
   `BETTERSTACK_API_TOKEN=… node tools/scripts/betterstack-sync.mjs`, or `infisical run … -- node …` with the secret
   stored wherever you keep it (never write it to a file).

### 1.2 On-call and escalation policy (You: people and phone numbers are not in the repo)

1. On-call → **Calendars** → create "Academorix on-call": a weekly rotation, one named person per week. Launch week
   (the pilot go-live) is the owner. Each person adds their own phone number, turns on the mobile app push and the
   "critical alert" bypass of Do Not Disturb, and sends a test alert to themselves.
2. On-call → **Escalation policies** → create one named exactly **`Academorix production`** (the name the config uses):
   - Step 1, at once: the **current on-call**, urgency that calls (phone call + SMS + push).
   - Step 2, after 10 minutes unacknowledged: the **entire team**, same urgency.
   - Repeat the whole policy 3 times, 5 minutes apart; the fallback is the owner's phone.
3. Staging monitors have no policy: they email and push the team and never call at night.

### 1.3 Monitors and status page (Claude wrote the definition; You run it)

```bash
node tools/scripts/betterstack-sync.mjs                  # dry run: prints create / update / ok per monitor
node tools/scripts/betterstack-sync.mjs --apply          # creates them and the status page
node --test tools/scripts/betterstack-sync.test.mjs      # the script's own tests (pnpm ops:monitoring:test)
```

Before `--apply`, the three prod URLs and the staging ones must resolve (`bash tools/scripts/status-check.sh all`); the
`api.academorix.com` and `staging.api.academorix.com` custom domains are set in Encore Cloud (You), otherwise those
monitors open an incident at once.

What it creates (`--apply` is idempotent; it never deletes, it reports monitors it does not manage):

| Monitor | URL | Check | Alerts |
| --- | --- | --- | --- |
| `Academorix prod · Landing` | `https://academorix.com/` | 2xx, every 30 s from `eu` + `as`, incident after 60 s of failures (two checks), recovers after 180 s up | policy `Academorix production`: call + SMS + push (critical alert) + email |
| `Academorix prod · Console` | `https://console.academorix.com/` | same | same |
| `Academorix prod · API` | `https://api.academorix.com/config/bootstrap?platform=web&version=1.0.0` | 2xx **and** body contains `generatedAt` | same |
| the three `Academorix staging · …` twins | `https://staging.academorix.com/`, `https://staging.console.academorix.com/`, `https://staging.api.academorix.com/…` | every 3 min, incident after 5 min | email + push only |

Why the API probe is `/config/bootstrap`: there is no dedicated health route. This public, unauthenticated, pre-sign-in
endpoint reads the tenancy, iam and commerce services, so a 200 with `generatedAt` proves the gateway and its
dependencies answer. It is rate limited per IP (120 per minute); two regions every 30 s stay far below that.
All monitors also alert 14 days before the TLS certificate and 30 days before the domain expires.

The status page's Better Stack subdomain (`academorix` in the config) must be unique across Better Stack; if the create call answers that it is taken, change `statusPage.subdomain` in the config (the public address stays `status.academorix.com`). The status page: public page for the `prod` monitors (Website, Console (web app), API), 90-day history, subscribers
allowed, automatic incident updates, published. The script does not set the logo or brand colours: add them in Better
Stack → Status pages → Branding.

**DNS (You, once):** Better Stack → the status page → Custom domain shows the CNAME target. In Cloudflare DNS for
`academorix.com` add `CNAME status → <that target>`, **DNS only** (grey cloud, so Better Stack can issue the
certificate). Then open `https://status.academorix.com` and confirm the footer link on `https://academorix.com` lands there.

### 1.4 Acceptance (You + Claude, before the pilot)

- [ ] Pause a staging monitor's target or point a throwaway monitor at a URL that 500s: an incident opens, the status
      page shows it, the email/push arrives, the incident resolves by itself afterwards.
- [ ] A prod-policy test: create a throwaway monitor on a URL that 500s, attach the `Academorix production` policy,
      confirm the on-call person's phone rings and they can acknowledge it from the app, then delete the monitor.
- [ ] `bash tools/scripts/status-check.sh prod` prints `ok` for the three surfaces.
- [ ] A rehearsal of the rollback on **staging** (section 4) so the first real use is not the first use.

## 2. Severity and who does what

| Sev | Meaning | Examples | Response |
| --- | --- | --- | --- |
| **1** | Pilot academies cannot work, or data is at risk | API down, sign-in broken, wrong tenant's data visible, payments double-charging | Acknowledge ≤ 5 min, status page ≤ 10 min, update every 30 min, roll back first |
| **2** | Major feature broken, workaround exists | Notifications not sending, one module erroring, slow API | Acknowledge ≤ 30 min, status page if customers notice |
| **3** | Minor, cosmetic or single academy | Layout bug, one academy's import fails | Issue, normal working hours |

Roles: the **responder** (on-call) runs it end to end; for Sev 1 the owner joins as **incident lead** for decisions and
customer messages. A suspected data exposure is always Sev 1 and also follows `docs/legal/` (the DPA's breach duties); the owner decides what is told to whom.

## 3. Incident steps

1. **Acknowledge** in Better Stack (app or phone). Say in the team channel that you have it.
2. **Probe** (30 seconds): `bash tools/scripts/status-check.sh prod`. Which surface fails: landing, console, API?
   Mobile reads the same API. Then check what changed: did a deploy go out in the last hour (Encore MCP
   `rollout_list`, the GitHub Actions run list, `wrangler deployments list` via `rollback.sh prod --list`)?
3. **Open the incident on the status page** within 10 minutes ("Investigating"), using the templates below.
4. **Mitigate first, diagnose after.** If a deploy is the likely cause, roll back (section 4): a rollback needs no
   root cause. Backend signals: Encore Cloud traces, metrics and logs (Encore MCP `trace_list`, `metrics_query`,
   `rollout_logs`); frontends: Cloudflare Workers observability for `academorix-web` / `academorix-console`; third parties:
   their own status pages (Cloudflare, Encore, Stripe, Resend, Twilio).
5. **Communicate** on the status page at least every 30 minutes, even to say "no change".
6. **Resolve** when the monitors have been green for the recovery period (3 minutes) and `status-check.sh` is clean.
   Mark resolved on the status page.
7. **Post-mortem** for every Sev 1 and any Sev 2 that lasted over an hour: within 3 working days, a short issue
   labelled `post-mortem` with the template below. Blameless; it ends with actions that have owners.

### Status page wording (copy, change the facts)

- *Investigating:* "We are investigating errors when using Academorix [the console / the app / sign-in]. We will update
  in 30 minutes."
- *Identified:* "The cause was a faulty update. We are rolling it back."
- *Monitoring:* "A fix is in place and we are watching the service. Some pages may need a refresh."
- *Resolved:* "The issue is resolved. Academorix has been working normally since HH:MM (Gulf time). We are sorry for
  the disruption." Never name a child or an academy; never speculate about cause before it is known.

### Post-mortem template

Summary (2 sentences) · Impact (who, how long, how many academies, any data affected) · Timeline (Gulf time: detected,
acknowledged, mitigated, resolved) · Root cause · What went well / badly · Actions (owner + date, at least one that
makes the same failure louder or impossible).

## 4. Rollback (one command per environment)

```bash
bash tools/scripts/rollback.sh prod frontends                 # console + landing back one version
bash tools/scripts/rollback.sh prod backend --sha <good-sha>  # redeploy a known-good commit to Encore
bash tools/scripts/rollback.sh prod all --sha <good-sha>      # everything
bash tools/scripts/rollback.sh prod --list                    # recent Worker versions (pick one with --version <id>)
```

`pnpm ops:rollback …` runs the same script. Production asks you to type `prod`. The script ends with the smoke probe
(`status-check.sh`) and exits 1 if anything is still red. Credentials come from Infisical `/ci` (or
`CLOUDFLARE_API_TOKEN` already in your shell); nothing is printed.

| Surface | What the command does | Limits |
| --- | --- | --- |
| Console + landing Workers | `wrangler rollback` to the previous Worker version (or `--version`) | Does not undo a change to bindings (KV, D1, rate limiters) the bad deploy made. The landing's page cache is keyed by build, so the old version reads its own pages |
| Backend (Encore) | Starts a new Encore rollout of `--sha` with `skip_tests` (the same API call as `backend.yml`, so it works while GitHub Actions is down) and follows it to the end | Encore has no true undo, so this is a redeploy. Allow about 10 minutes. The OAuth client (`ENCORE_CLIENT_ID` / `ENCORE_CLIENT_SECRET`) must exist in Infisical `/ci`. Without it use the dashboard: `academorix-xt52` → Environments → env → Deploy → Commit Hash |
| Mobile JS update | `eas update:rollback` from `apps/mobile` (You; `docs/runbooks/mobile-release.md`) | A bad native build is superseded by a new build, not rolled back |
| Database | **No command.** Migrations are forward-only | Do not roll the backend back past a migration that already ran unless the old code still works on the new schema. Check `services/*/migrations/` between the two SHAs. Point-in-time restore is a last resort and needs the owner: `docs/runbooks/database-restore.md` §C (it restores to a new instance, rewinds every tenant, and re-runs erasures) |

**Finding `<good-sha>`:** the commit of the last green rollout before the bad one (Encore dashboard → Deploys, or the
Encore MCP `rollout_list`), or on `main` the commit before the suspect merge (`git log --first-parent origin/main`).
Before every production deploy, write the current prod SHA and Worker version (`rollback.sh prod --list`) in the release
notes so the target is known in advance.

## 5. On-call routine

- **Handoff**, every Monday morning: the outgoing person posts open incidents, anything flaky and anything deployed
  that week; the incoming person sends themselves a test alert.
- **Quiet hours:** Sev 1 calls always; staging never pages.
- **After a real incident**, the post-mortem actions are the next week's first tasks.
- **Review monthly:** open Better Stack → Reporting for uptime per monitor, noisy alerts and mean time to acknowledge;
  tune `tools/scripts/betterstack.config.json` and re-run the sync (`--apply`; add `--force` to push fields Better Stack
  does not echo back).
- The pilot agreement promises no availability target (`docs/legal/pilot-agreement.md`); the engineering target is
  `operations.slo: 99.9%` in `services/figentra.yaml`.
