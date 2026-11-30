# infra/cloudflare: the Academorix Cloudflare account as code

ACA-2952, Cloudflare-first wave 1. The rules are the Linear document "Cloudflare-first: what runs on
Cloudflare and what stays in Doha" (30 Nov 2026):

- nothing personal is stored on Cloudflare; academy data stays in Doha;
- every Cloudflare change is made as code, here, and applied with a token scoped to one job;
- box agents write the code and never apply it. The CTO runs plan and apply.

| Wave | Files | What | Token (one job) |
| --- | --- | --- | --- |
| f1 | `turnstile.tf` | one Turnstile widget per environment for sign-in, sign-up and the public AI | Account > Turnstile > Edit |
| f2 | `edge-guard/` (`edge-guard.json`, `edge-guard.mjs`) | rate limits and bot rules on the auth and public AI paths | Zone > Zone WAF > Edit + Zone > Zone > Read |
| f3 | `browser-run/` (`browser-run.json`, `browser-run.mjs`) + `.github/workflows/browser-run.yml` | screenshots, live shots and smoke checks of our public pages from CI | Account > Browser Rendering > Edit |
| f4 | `page-shield/` (`page-shield.json`, `page-shield.mjs`) | Page Shield: script monitoring on the public sites and an alert on any new third-party script | two jobs: Zone > Page Shield > Edit + Zone > Zone > Read; Account > Notifications > Edit |

The later wave (Access) adds its own files and rows here.

## Wave f1: Turnstile

One managed widget per environment, on our own hosts only (`envs/<env>.tfvars`; Cloudflare takes at most
10). Four forms use it, each with its own `action`, and the server refuses a token minted for another
form or on another host:

| Form | Action | Server check | Switch (off everywhere until applied) |
| --- | --- | --- | --- |
| Console sign-up (`POST /signup/account`) | `signup` | `services/platform/identity/turnstile.ts` (ACA-2430) | setting `security.turnstile.enforce` |
| Console web sign-in link (`POST /auth/sign-in/magic-link`): the sign-in code rides on this request, and the AI apps' sign-in (the OAuth consent page, ACA-2714) signs in on this same sign-in host | `magic-link` | the same | the same |
| Landing help chat (`POST /assistant/public/help`) | `public-help` | `services/insights/assistant/public-turnstile.ts` | flag `ai.publicHelp.turnstile` |
| Help Centre Assistant (`POST /assistant/public/docs-help`) | `docs-help` | the same | the same |

The public AI fails closed while its flag is on: no token, a failed check, another form or host, an
unreachable Cloudflare or a key that is unset (empty, or the reserved value `unset`, ACA-2736) all refuse,
and an unreadable flag counts as on. Its status endpoints hide the AI while a key is missing.

### Keys (names only; the owner holds the values)

| Name | Where | Value |
| --- | --- | --- |
| `TurnstileSecretKey` | Encore secret, per environment (Infisical first) | the widget's secret key |
| `TurnstileSiteKey` | Encore secret, per environment (Infisical first) | the widget's site key (`terraform output turnstile_site_key`) |
| `VITE_TURNSTILE_SITE_KEY` | GitHub Environment secret for the console build (`.github/workflows/frontends.yml`) | the same site key |

Until a key is placed it holds the reserved value `unset` (ACA-2736), which every reader treats as missing.
The secret key is never a Terraform output and never printed: the owner copies it from the dashboard
(Turnstile > the widget > Settings) into Infisical. The Terraform state does hold it (the provider stores
it), which is why the state lives in the environment's private, versioned state bucket.

### Apply (the CTO, per environment; staging first)

```bash
cd infra/cloudflare
export CLOUDFLARE_API_TOKEN=…            # the f1 token below; from the CTO's own vault, never a file
export TF_VAR_cloudflare_account_id=…    # the Academorix account id (not the Figentra account)
terraform init -backend-config=envs/staging.gcs.tfbackend
terraform plan -var-file=envs/staging.tfvars -out=staging.tfplan
terraform apply staging.tfplan
terraform output turnstile_site_key
```

If a widget was already made by hand in the dashboard (the ACA-2430 keys), import it instead of making a
second one, then plan again; the plan must show only in-place changes:

```bash
terraform import -var-file=envs/staging.tfvars \
  cloudflare_turnstile_widget.academorix "$TF_VAR_cloudflare_account_id/<its site key>"
```

### Token scopes

| Wave | Permission | Resources | Lifetime |
| --- | --- | --- | --- |
| f1 | Account > Turnstile > Edit | the Academorix account only | revoke after the apply |
| f2 | Zone > Zone WAF > Edit and Zone > Zone > Read | the zones `academorix.com` and `academorix.online` only | revoke after the apply |
| f3 | Account > Browser Rendering > Edit | the Academorix account only | kept: a GitHub repository secret for the daily run; rotate yearly |
| f4 (zone) | Zone > Page Shield > Edit and Zone > Zone > Read | the zones `academorix.com` and `academorix.online` only | revoke after the apply |
| f4 (alerts) | Account > Notifications > Edit | the Academorix account only | revoke after the apply |

The f1 token has no DNS, Workers, WAF, Access, R2 or Zone permission and no other account. The f2 token
has no DNS, Workers, Turnstile, Access or account permission: Zone WAF writes the two rule phases, Zone
Read finds the zone and its plan.
The f4 zone token writes only the Page Shield setting (no WAF, DNS, Workers or account permission); the f4
alerts token writes only notification policies (no zone permission). Each `--apply` names its `--part`, so one
token is never asked to do the other's job.

### Switch on (after both keys are placed in that environment)

0. Privacy first (Cloudflare-first rule 4): Turnstile reads the visitor's address and browser signals in
   transit on our pages, so Cloudflare's Turnstile row goes into the processor register and the DPIA
   addendum (Layla, then counsel) before either switch goes on in production.
1. Staging: Settings > `security.turnstile.enforce` on (platform scope); check sign-up and the sign-in
   link on `staging.console.academorix.com`.
2. Staging: Ops > flags > `ai.publicHelp.turnstile` on (global); check the help chat on
   `staging.academorix.com` and the Assistant on `staging.help.academorix.com`.
3. Production: the same two, through the production approval.

Turning a switch off again is the rollback; nothing else changes.

## Wave f2: rate limits and bot rules (the edge guard)

Cloudflare counts and refuses floods on the auth and public AI paths before they reach a Worker or the API.
It is a coarse per-address backstop in front of the server's own limits, which stay the real control
(`services/platform/identity/auth-rate-limit.ts` per address, Better Auth's per network,
`services/insights/assistant` per visitor, Turnstile from f1). Nothing personal is stored: a rule holds
hosts, paths and numbers; Cloudflare counts addresses in transit, as its proxy and firewall already do.

**Why a script, not Terraform.** A zone has one entry point per rule phase. `academorix.com` carries staging
and production and the row 7.7 API WAF rules (`tools/scripts/api-waf.mjs`); a Terraform `cloudflare_ruleset`
would own the whole phase and delete every rule it does not list. `edge-guard.mjs` writes only rules whose
`ref` starts with `academorix-edge-guard--<env>--` and keeps every other rule in place and in order (the
same merge as `api-waf.mjs`). The config is the code: `edge-guard.json`, reviewed in pull requests, never
changed in the dashboard.

### What it guards (`edge-guard.json`, `groups`)

All rules count POST requests only, per client address per Cloudflare data centre (`ip.src`, `cf.colo.id`),
on the path with or without a trailing slash.

| Group | Host | Paths | Limit | Then blocked for |
| --- | --- | --- | --- | --- |
| `sign-in` | API | `/auth/sign-in/{email,magic-link,phone-number,email-otp}`, `/auth/magic-link/verify`, `/auth/two-factor/verify-{totp,otp,backup-code}`, `/auth/passkey/verify-authentication`, `/identity/passkeys/native/sign-in/verify` | 60 / 60 s | 300 s |
| `sign-up` | API | `/auth/sign-up/email`, `/signup/{account,academy,resend}` | 20 / 600 s | 600 s |
| `password-reset` | API | `/auth/{request-password-reset,forget-password,reset-password}`, `/identity/password/{forgot,reset}` | 20 / 600 s | 600 s |
| `otp` | API | `/auth/email-otp/send-verification-otp`, `/auth/send-verification-email`, `/auth/phone-number/{send-otp,verify}`, `/auth/two-factor/send-otp`, `/identity/me/step-up/code` | 20 / 600 s | 600 s |
| `public-ai-landing` | landing | `/api/help` (the help chat's proxy) | 20 / 60 s | 300 s |
| `public-ai-help` | Help Centre | `/api/assistant` (the Assistant's proxy) | 20 / 60 s | 300 s |

Why these numbers: each sits well above what one person does and above the server's per-address caps
(5 to 10 per 15 minutes), so a club whose members share one address (a school or a club house) is not
refused; the edge stops volume, the server stops guessing. The public AI is guarded at the visitor-facing
proxy, where the address is the visitor's: the API's `/assistant/public/*` is reached by our Workers, so a
per-address rule there would count every visitor as one.

A limited request gets 429 with the API's own body (`resource_exhausted`, `rate_limited`). The console and
the apps call the API from another origin and Cloudflare's answer carries no CORS header, so a browser shows
it as a failed request; the limits are far above human use, so only floods meet it.

**Bot rules** (custom rules phase), over the same guarded requests: a verified bot (`cf.client.bot`, a search
crawler) never signs in or asks the AI; a request with no User-Agent is neither a browser nor one of our
apps. Both answer 403 (`permission_denied`). The bot score rule (`botScore`: score below `below`, default 2,
which is "automated" only) is written only when `botScore.enabled` is true: it needs Enterprise Bot
Management on the zone, and the apps' native requests must first be watched in `log` (see Switch on).

### The switch (`edge-guard.json`, `modes`; flag key `modes.<env>`)

| Mode | Written as |
| --- | --- |
| `off` (all three environments today) | every rule present but disabled: inert |
| `log` | every rule enabled with action `log`: Security > Events records matches, nothing is refused |
| `enforce` | rate limits answer 429, bot rules 403 |

Production stays `off` until it goes through the production approval (`ci/scripts/infra-cloudflare-edge-guard.test.mjs`
pins it, so that change is reviewed). Rollback is `off` and apply again; nothing else changes.

### Hosts (`edge-guard.json`, `environments`)

| Env | Zone | API | Landing | Help Centre |
| --- | --- | --- | --- | --- |
| `staging` | `academorix.com` | `staging.api.academorix.com` | `staging.academorix.com` | `staging.help.academorix.com` |
| `staging-aws` | `academorix.online` | `api.academorix.online` | `academorix.online`, `www.academorix.online` | `help.academorix.online` |
| `prod` | `academorix.com` | `api.academorix.com` | `academorix.com`, `www.academorix.com` | `help.academorix.com`, `docs.academorix.com` |

The test checks these against the apps' `wrangler.jsonc` routes and the console's `API_ORIGIN`.

**The API host must be proxied for the API rules to match.** Today `api.academorix.com` and
`staging.api.academorix.com` are DNS-only CNAMEs to Encore (`custom-domain.encr.app`), so Cloudflare's rules on
our zone never see that traffic; the landing and Help Centre rules (Worker hosts, proxied) and the staging-aws
API (`api.academorix.online`, proxied) work as soon as they are on. Proxying the API host is the owner-approved
DNS step 1 of `docs/runbooks/api-waf.md` (orange cloud, Full strict, check Encore still shows the domain
active); it is not part of this wave and needs a DNS token, not the f2 token.

### Apply (the CTO, per environment; staging first)

The zone must be on the Enterprise plan (the rule count: six rate limits per environment and two
environments on `academorix.com`; periods above 10 s; the `log` action). `--diff` and `--apply` refuse any
other plan before writing.

```bash
node infra/cloudflare/edge-guard/edge-guard.mjs staging                 # print the rules, no network
export CLOUDFLARE_API_TOKEN=…   # the f2 token above; from the CTO's own vault, never a file
node infra/cloudflare/edge-guard/edge-guard.mjs staging --diff          # read only: + add, ~ change, - remove
node infra/cloudflare/edge-guard/edge-guard.mjs staging --apply         # writes only our rules
```

The diff must show only `academorix-edge-guard--staging--…` refs and "others kept" equal to the rules already
there. Then the same for `staging-aws` and `prod`. With every mode `off`, the apply changes no traffic.

### Switch on

1. Staging: set `modes.staging` (and `modes.staging-aws`) to `log`, apply, and watch Security > Events
   filtered on `academorix-edge-guard` for a day: sign-in, sign-up, reset and codes from the console, the
   mobile app and the desktop app, and the help chat and Assistant, must show no matches from real use.
2. Staging: `enforce`, apply, check the same flows.
3. Bot score (optional, only if the zone has Bot Management): `botScore.enabled` true in `log` first; the
   native apps' requests must not score below `below`.
4. Production: the same steps through the production approval (the pinned test changes with it), and only
   after the API host is proxied for the API groups.

## Wave f3: Browser Run (screenshots, live shots and smoke checks from CI)

Box agents stop running browsers. A page check runs in CI through Cloudflare Browser Run (formerly Browser
Rendering): its REST quick action `/snapshot` opens the page in a headless Chromium on Cloudflare's network and
returns the rendered HTML and a screenshot in one answer. `browser-run/browser-run.mjs` checks the HTML and
writes the screenshots; `.github/workflows/browser-run.yml` runs it.

| File | What |
| --- | --- |
| `browser-run/browser-run.json` | the pages per environment, their markers, the viewports (desktop 1440 x 900, phone 390 x 844), the error texts no page may show |
| `browser-run/browser-run.mjs` | the plan (no network), the snapshots and the checks (`--run`), one live shot (`--url`) |
| `.github/workflows/browser-run.yml` | staging every day at 05:17 UTC; any time by hand (staging or prod, some pages, or one live shot); callable from another workflow |

**What is checked, per page and viewport:** the page answered below 400, its title matches, it carries every
marker (`<html lang="en"`, `dir="rtl"` on Arabic, a `<form` on the console's sign-in and sign-up), it shows none
of the error texts (Next's client error, 500, 404, a Worker's 1101 / 1102), and the screenshot is a PNG. A
failed page fails the job; the summary names the page and the problem; the screenshots are the run's artifact.

**Nothing personal.** Only public pages of our own hosts: the landing (`/en`, `/ar`, `/en/pricing`), the Help
Centre and the console's sign-in and sign-up pages. No sign-in, no cookies, no extra headers, no injected script,
no academy page, no query string (the script refuses each, and the test pins it). Every visit is a GET of a public
page, as any visitor makes, so production is probed read-only. The screenshots live 7 days as a GitHub
artifact and are never stored on Cloudflare. Analytics load only after consent, so these visits are not counted.

### Run it

```bash
node infra/cloudflare/browser-run/browser-run.mjs staging               # the plan, no network
# In CI (or the CTO, once): the token and the account id from the environment
node infra/cloudflare/browser-run/browser-run.mjs staging --run --out browser-run-out
node infra/cloudflare/browser-run/browser-run.mjs prod --run --only landing-en,console-sign-in
node infra/cloudflare/browser-run/browser-run.mjs prod --run --url https://academorix.com/en/pricing   # a live shot
```

On GitHub: Actions > browser-run > Run workflow (env, `only`, `url`). After a deploy, a workflow can call it:
`uses: ./.github/workflows/browser-run.yml` with `env` and `secrets: inherit`.

### Token and switch-on (the CTO)

| Name | Where | Value |
| --- | --- | --- |
| `CLOUDFLARE_BROWSER_RUN_TOKEN` | GitHub repository secret | a token with Account > Browser Rendering > Edit on the Academorix account only |
| `CLOUDFLARE_BROWSER_RUN_ACCOUNT_ID` | GitHub repository variable | the Academorix account id (not the Figentra account) |

1. Cloudflare dashboard > My Profile > API Tokens > Create Custom Token: one permission, Account > Browser
   Rendering > Edit; account resources: the Academorix account only; no zone. Put it in Infisical first,
   then in the repository secret. Never in a file.
2. Set the repository variable to the Academorix account id.
3. Actions > browser-run > Run workflow, env staging: every page passes, the artifact holds 12 screenshots.
4. Then prod by hand once (GET only), and the daily staging run takes over.

Until the token is placed, the job prints a notice and stops green: the workflow is inert. Removing the secret
is the switch-off. Browser Run is billed by browser time on the Workers Paid plan (the daily run is 12
snapshots).

## Wave f4: Page Shield (client-side security on the public sites)

Cloudflare watches the scripts our pages run and mails security when a new one appears. Resource monitoring
makes Cloudflare add a `content-security-policy-report-only` header to a sample of HTML responses on the zone;
the visitor's browser then reports each script it runs and each host those scripts connect to, and Cloudflare
lists them (Security > Client-side security). Nothing is blocked and no page changes: the header is report-only
and sits next to our own CSP. The alerts turn "a script nobody added" (a compromised tag, an injected
dependency) into a mail the same hour.

| File | What |
| --- | --- |
| `page-shield/page-shield.json` | the switch per zone, the two privacy settings, the alerts' switch and mailbox |
| `page-shield/page-shield.mjs` | the plan (no network); `--diff` (read only) and `--apply`, each for one `--part`: `zone` or `alerts` |

**Why a script, not Terraform.** As in f2: the setting is one per zone and `academorix.com` carries staging and
production, so the switch is per zone in one reviewed file. The alerts are account notification policies; the
script owns only those whose name starts with `academorix-page-shield--` and never changes another one.

### What it covers (`page-shield.json`, `zones`)

Monitoring is zone-wide: every proxied host of the zone is sampled.

| Zone | Carries | Public sites on it |
| --- | --- | --- |
| `academorix.online` | `staging-aws` (test data only) | landing `academorix.online`, `www`; Help Centre `help`; console `app`, `auth`, `console` |
| `academorix.com` | `staging` and `prod` | landing `academorix.com`, `www`, `staging`; Help Centre `help`, `docs`, `staging.help`; console `app`, `auth`, `console`, `staging.console`; academy sites |

The test checks every landing, Help Centre and console route host in the apps' `wrangler.jsonc` against
this table.

### Alerts (`page-shield.json`, `alerts`)

| Policy (`academorix-page-shield--…`) | Fires when | Needs |
| --- | --- | --- |
| `new-resources` | a new script appears (daily digest) | a Business or Enterprise zone |
| `new-hosts` | a script loads from, or connects to, a host never seen before (hourly) | the same |
| `new-max-length-resource-url` | a new script's URL is too long to check | the same |
| `new-malicious-scripts`, `new-malicious-hosts`, `new-malicious-url`, `new-code-change-detections` | Cloudflare's classifiers flag a script, or a known script's code changes | Client-Side Security Advanced (`alerts.advanced`, false) |

They mail `security@academorix.com` (a role mailbox; the config refuses any address that is not an
`@academorix.com` mailbox). They are unscoped: they cover every zone of the Academorix account, which holds only
our zones. On a mail: open Security > Client-side security, find the script and the page it first appeared on;
if it is ours (a new release, a consented analytics tag), nothing to do; if not, treat it as a security incident
(SEV2) and remove it from the page.

### What Cloudflare keeps, and the privacy settings

- **Kept by Cloudflare:** script URLs, the hosts they connect to, cookie names and attributes (not values), and
  the page a script was first and last seen on. No form content, no response body.
- **`useCloudflareReportingEndpoint: true`** (pinned): the browser's reports go to
  `csp-reporting.cloudflare.com`, never through our Workers, our API or our logs.
- **`useConnectionUrlPath: false`** (pinned): a connection is kept as its host only. A path could carry an id
  or a code, so it is never analysed.
- **Page URLs.** "First seen on" is a page URL. The landing and the Help Centre are public pages. The console's
  pages (and academy sites on `academorix.com`) can carry record ids in the path, so the privacy step below
  checks what Cloudflare keeps of a page URL before `academorix.com` goes on.

### The switch

| Key | Values | Today |
| --- | --- | --- |
| `zones.<zone>.mode` | `off` (monitoring disabled), `monitor` | `off` on both zones |
| `alerts.mode` | `off` (policies written disabled), `on` | `off` |

`academorix.com` carries production, so it stays `off` until the production approval (the test pins it, so that
change is reviewed). Rollback is `off` and apply again; nothing else changes.

### Apply (the CTO)

```bash
node infra/cloudflare/page-shield/page-shield.mjs                                  # the plan, no network
export CLOUDFLARE_API_TOKEN=…   # the f4 zone token; from the CTO's own vault, never a file
node infra/cloudflare/page-shield/page-shield.mjs --diff --part zone               # read only
node infra/cloudflare/page-shield/page-shield.mjs --apply --part zone
export CLOUDFLARE_API_TOKEN=…   # now the f4 alerts token
export CLOUDFLARE_ACCOUNT_ID=…  # the Academorix account id (not the Figentra account)
node infra/cloudflare/page-shield/page-shield.mjs --diff --part alerts             # read only
node infra/cloudflare/page-shield/page-shield.mjs --apply --part alerts
```

With every switch `off`, the first apply writes the setting disabled and the policies disabled: inert. The
alerts diff must show only `academorix-page-shield--…` names and "others kept" equal to the policies already
there.

### Switch on

0. Privacy first (Cloudflare-first rule 4): visitors' browsers send Cloudflare reports (their address and
   browser in transit, the page URL). Cloudflare's Page Shield row goes into the processor register and the
   DPIA addendum (Layla, then counsel), and that review confirms what Cloudflare keeps of a page URL before
   `academorix.com` goes on.
1. Staging: `zones."academorix.online".mode` `monitor` and `alerts.mode` `on`, apply both parts. Load the
   staging-aws landing, Help Centre and console; within a day Security > Client-side security lists their
   scripts and the first `new-resources` mail arrives at security@.
2. Production: `zones."academorix.com".mode` `monitor` through the production approval (the pinned test changes
   with it), apply the zone part. The GCP staging hosts are on this zone and go on with it.
3. Later, with Client-Side Security Advanced: `alerts.advanced` true; content security rules (an allowlist per
   site, in log mode first) are a separate step, not this wave.

## Checks

`node --test ci/scripts/infra-cloudflare.test.mjs` reads these files: one token per job, no secret output,
the host lists match the apps' routes and the server's own host list, the state backend is private.
`terraform fmt -check` runs offline; `terraform validate` needs the provider (downloaded at `init`).
`node --test ci/scripts/infra-cloudflare-edge-guard.test.mjs` builds the f2 rules offline: production `off`,
every rule carries its environment's ref, the hosts are the apps' routes, the paths are real routes and
cover the server's per-address limits, a config Cloudflare would refuse is refused, and the merge keeps
every other rule.
`node --test ci/scripts/infra-cloudflare-browser-run.test.mjs` checks the f3 pages offline: our own public hosts
only, no sign-in, cookie, header, script or query string can reach a request, a broken page fails, a 429 is
retried, the token is never written, and the workflow is inert without its token and has no pull_request trigger.
`node --test ci/scripts/infra-cloudflare-page-shield.test.mjs` checks f4 offline: the zone that carries production
and the alerts ship `off`, reports go to Cloudflare's endpoint and connections are kept as hosts only, every
public site host is on a configured zone, only our own notification policies are written, each job needs its
own `--part`, the plan makes no network call and the token is never printed.
