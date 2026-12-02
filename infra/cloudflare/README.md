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
| f5 | `access/` (its own Terraform root: `*.tf`, `envs/<scope>.tfvars.json`, `inventory.json`, `access.mjs`) | Cloudflare Access on every internal tool: the inventory, the applications and policies, the hosts not yet behind Access | Account > Access: Apps and Policies > Edit (one account per scope) |
| f6 | `waf/` (`waf.json`, `waf.mjs`) | WAF on Enterprise (ACA-2981): the Cloudflare Managed Ruleset and the OWASP Core Ruleset on every zone, and the skip rule for our signed provider webhooks | Zone > Zone WAF > Edit + Zone > Zone > Read (the three zones) |

**Enterprise (ACA-2981, 2 Dec 2026).** The owner moved `academorix.com`, `academorix.online` and `academorix.site` to the
Cloudflare Enterprise plan (startup programme, no charge): full WAF (managed rulesets, custom rules, advanced
rate limiting) and Page Shield alerts. f2, f4's alerts and f6 ship for it in code; the CTO applies them (the
runbook `apps/academorix/docs/src/internal/runbooks/waf-enterprise.md`), every rule in `log` first.

**Owner's choices (2 Dec 2026, FIG-88).** No Client-Side Security add-on: Page Shield keeps the plan's own alerts
(`page-shield.json` `alerts.advanced` stays `false`; the malicious-script and code-change alerts and content
security rules are not planned). Proxying `api.academorix.com` and `staging.api.academorix.com` waits until after the
AWS move: until then both stay DNS-only, so on `academorix.com` the API rate limits (f2) and the webhook skip (f6)
see no traffic; `api.academorix.online` is proxied and covered now. Both are recorded in `waf/waf.json` and
`edge-guard/edge-guard.json` (`ownerChoices`).

Wave f5 (Access) is its own Terraform root under `access/`, so its token never needs another job's permission.

## Wave f1: Turnstile

One managed widget per environment, on our own hosts only (`envs/<env>.tfvars`; Cloudflare takes at most
10). Four forms use it, each with its own `action`, and the server refuses a token minted for another
form or on another host:

| Form | Action | Server check | Switch (off everywhere until applied) |
| --- | --- | --- | --- |
| Console sign-up (`POST /signup/account`) | `signup` | `services/id/identity/src/modules/identity/services/turnstile.service.ts` (ACA-2430) | setting `security.turnstile.enforce` |
| Console web sign-in link (`POST /auth/sign-in/magic-link`): the sign-in code rides on this request, and the AI apps' sign-in (the OAuth consent page, ACA-2714) signs in on this same sign-in host | `magic-link` | the same | the same |
| Landing help chat (`POST /assistant/public/help`) | `public-help` | `services/academorix/assistant/src/modules/ai_consent/functions/public-turnstile.ts` | flag `ai.publicHelp.turnstile` |
| Help Centre Assistant (`POST /assistant/public/docs-help`) | `docs-help` | the same | the same |
| Console password sign-in (`POST /auth/sign-in/email`), wave 2 | `password-sign-in` | `services/id/identity/src/modules/identity/services/turnstile.service.ts` `requirePasswordTurnstile` (rules: `password-turnstile-rule.ts`) | flag `identity.turnstile.passwordForms` |
| Console "Forgot password?" (`POST /identity/password/forgot`; Better Auth's own `/auth/request-password-reset`, `/auth/forget-password`), wave 2 | `password-reset` | the same | the same |
| Console reset page (`POST /identity/password/reset`; Better Auth's own `/auth/reset-password`), wave 2 | `password-reset-confirm` | the same | the same |
| Landing contact form (`POST /api/forms/contact`), wave 2 | `contact` | `apps/academorix/landing/src/functions/forms/turnstile.function.ts` (the landing Worker itself) | Worker var `CONTACT_TURNSTILE=on` |

**Wave 2 (ACA-2952, promoted).** No new host: the password forms run on the console hosts and the contact
form on the landing hosts, which the widget already covers. The password forms are asked only of a browser
(a request with an `Origin`) that is not the Ops origin: the native apps send none and stay bounded by the
per-address limits and the f2 edge rules, as for the sign-in link; Ops is passwordless and behind Access.
Once asked they fail closed (no token, a failed check, another form or host, an unreachable Cloudflare or an
unset secret refuse); an unreadable flag keeps its last reading, else off, so a config outage never stops
sign-in. The contact form fails closed while its switch is on; the landing reads the keys as Worker secrets
of the same names (`TurnstileSecretKey`, `TurnstileSiteKey`, the way it already reads `ResendApiKey`), and
`GET /api/forms/contact` hands the form the site key only while the check is on and both keys are set.
Academy custom-domain widgets stay frozen (out of scope).

The public AI fails closed while its flag is on: no token, a failed check, another form or host, an
unreachable Cloudflare or a key that is unset (empty, or the reserved value `unset`, ACA-2736) all refuse,
and an unreadable flag counts as on. Its status endpoints hide the AI while a key is missing.

### Keys (names only; the owner holds the values)

| Name | Where | Value |
| --- | --- | --- |
| `TurnstileSecretKey` | Encore secret, per environment (Infisical first) | the widget's secret key |
| `TurnstileSiteKey` | Encore secret, per environment (Infisical first) | the widget's site key (`terraform output turnstile_site_key`) |
| `VITE_TURNSTILE_SITE_KEY` | GitHub Environment secret for the console build (`.github/workflows/frontends.yml`) | the same site key |
| `TurnstileSecretKey`, `TurnstileSiteKey` (wave 2) | Worker secrets of the landing Worker (`academorix-web-<env>`), placed by the owner | the same two values as the Encore secrets |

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

### Import the two widgets made in the dashboard (the CTO, 1 Dec 2026; import block, ACA-2981)

Both widgets already exist: the CTO made them in the dashboard. `imports.tf` adopts each one into its
environment's state at the first plan; an apply without the import would make a second widget with new keys. The site keys are
PUBLIC (every page that shows the widget carries one), so they are written here. The secret keys stay in the
dashboard with the owner, who places them as `TurnstileSecretKey`; they are never in this repository.

| Environment | Site key (public) | Domains | Var-file | State |
| --- | --- | --- | --- | --- |
| staging | `0x4AAAAAAGadA3p20OQ_2Oga` | 10 (`envs/staging.tfvars`), the most a widget takes | `envs/staging.tfvars` | `envs/staging.gcs.tfbackend` |
| production | `0x4AAAAAAGadBc0t0oLsuume` | 8 (`envs/production.tfvars`) | `envs/production.tfvars` | `envs/production.gcs.tfbackend` |

The import id is `<account id>/<site key>` (`imports.tf`): the account id comes from the same variable as the
plan, and the site key from `-var turnstile_import_site_key=…` at the first plan only. No key is written in a
`.tf` or `.tfvars` file; with the variable empty (every later plan) the block imports nothing.

```bash
cd infra/cloudflare
export CLOUDFLARE_API_TOKEN=…            # the f1 token below; from the CTO's own vault, never a file
export TF_VAR_cloudflare_account_id=…    # the Academorix account id (not the Figentra account)

# Staging (10 domains)
terraform init -reconfigure -backend-config=envs/staging.gcs.tfbackend
terraform plan -var-file=envs/staging.tfvars \
  -var turnstile_import_site_key=0x4AAAAAAGadA3p20OQ_2Oga -out=staging.tfplan
terraform apply staging.tfplan

# Production (8 domains)
terraform init -reconfigure -backend-config=envs/production.gcs.tfbackend
terraform plan -var-file=envs/production.tfvars \
  -var turnstile_import_site_key=0x4AAAAAAGadBc0t0oLsuume -out=production.tfplan
terraform apply production.tfplan
```

Each plan must say `1 to import, 0 to add, 0 to destroy` with only in-place changes (the widget's name, or a setting the dashboard chose differently);
a "must be replaced" line means new keys: stop. A domain line in the plan means the dashboard list and the
var-file differ: fix the var-file in a pull request, never the dashboard. `terraform output turnstile_site_key`
must then print the site key above.

### Token scopes

| Wave | Permission | Resources | Lifetime |
| --- | --- | --- | --- |
| f1 | Account > Turnstile > Edit | the Academorix account only | revoke after the apply |
| f2 | Zone > Zone WAF > Edit and Zone > Zone > Read | the zones `academorix.com` and `academorix.online` only | revoke after the apply |
| f3 | Account > Browser Rendering > Edit | the Academorix account only | kept: a GitHub repository secret for the daily run; rotate yearly |
| f4 (zone) | Zone > Page Shield > Edit and Zone > Zone > Read | the zones `academorix.com` and `academorix.online` only | revoke after the apply |
| f4 (alerts) | Account > Notifications > Edit | the Academorix account only | revoke after the apply |
| f5 | Account > Access: Apps and Policies > Edit | one account: Academorix (scopes `academorix-staging`, `academorix-production`) or Figentra (scope `figentra`) | revoke after the apply |
| f6 | Zone > Zone WAF > Edit and Zone > Zone > Read | the zones `academorix.com`, `academorix.online` and `academorix.site` only | revoke after the apply (one token may serve f2 and f6 in the same sitting: the same two permissions) |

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
4. Wave 2, staging: Ops > flags > `identity.turnstile.passwordForms` on (global); check password sign-in,
   "Forgot password?" and the reset page on `staging.console.academorix.com` (the console build needs
   `VITE_TURNSTILE_SITE_KEY`), and that the mobile app still signs in with a password.
5. Wave 2, staging: once the owner has placed the landing Worker's two secrets, set the Worker var
   `CONTACT_TURNSTILE` to `on` for the staging landing (a deploy-config change in a pull request, like
   `CRM_HANDOFF`) and check the contact form on `staging.academorix.com/en/contact`.
6. Production: steps 4 and 5 through the production approval.

Turning a switch off again is the rollback; nothing else changes.

## Wave f2: rate limits and bot rules (the edge guard)

Cloudflare counts and refuses floods on the auth and public AI paths before they reach a Worker or the API.
It is a coarse per-address backstop in front of the server's own limits, which stay the real control
(`services/id/identity/src/modules/identity/services/auth-rate-limit.service.ts` per address, Better Auth's per network,
`services/academorix/assistant` per visitor, Turnstile from f1). Nothing personal is stored: a rule holds
hosts, paths and numbers; Cloudflare counts addresses in transit, as its proxy and firewall already do.

**Why a script, not Terraform.** A zone has one entry point per rule phase. `academorix.com` carries staging
and production and the row 7.7 API WAF rules (`packages/academorix/cli/src/core/scripts/api/api-waf.script.mjs`); a Terraform `cloudflare_ruleset`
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
| `oauth` (ACA-2981) | sign-in host (`auth.`; staging: `staging.console.academorix.com`) | `/oauth/{token,register,revoke}`, the POST endpoints the console Worker forwards to the API (`apps/academorix/console/src/worker/oauth-proxy.ts`) | 300 / 60 s | 60 s |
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

The `oauth` limit is higher and its block shorter: the AI apps' servers (ACA-2714) call the token endpoint for
many people from a few addresses.

**Bot rules** (custom rules phase), over the guarded requests of every group except `oauth` (`bots: false`: an
AI app's server can be a verified bot, and no person calls these endpoints): a verified bot (`cf.client.bot`, a
search crawler) never signs in or asks the AI; a request with no User-Agent is neither a browser nor one of our
apps. Both answer 403 (`permission_denied`). The bot score rule (`botScore`: score below `below`) is written
only when `botScore.enabled` is true, over the groups in `botScore.groups`. **It ships off:** Cloudflare Bot
Management is not entitled on the Enterprise zones (CTO, 2 Dec 2026, checked via the API), so the zones refuse
`cf.bot_management.score`. Sign-up is covered by Turnstile (wave f1, setting `security.turnstile.enforce`) and the
`sign-up` rate limit above. `below` (30, "likely automated") and `groups` (**sign-up only**) stay set for the day
the entitlement exists: then `enabled` goes true in a pull request, in `log` first, and the 24 hours of logs show
where the console, the mobile app and the desktop app score before `enforce` (lower `below` if a real client
scores under 30).

### The switch (`edge-guard.json`, `modes`; flag key `modes.<env>`)

| Mode | Written as |
| --- | --- |
| `off` | every rule present but disabled: inert |
| `log` (all three environments, ACA-2981) | every rule enabled with action `log`: Security > Events records matches, nothing is refused |
| `enforce` | rate limits answer 429, bot rules 403 |

Production never ships `enforce`: it goes there only through the production approval (`packages/academorix/cli/__tests__/ci/infra-cloudflare-edge-guard.test.mjs`
pins every mode, so that change is reviewed). Rollback is `off` and apply again; nothing else changes.

### Hosts (`edge-guard.json`, `environments`)

| Env | Zone | API | Sign-in | Landing | Help Centre |
| --- | --- | --- | --- | --- | --- |
| `staging` | `academorix.com` | `staging.api.academorix.com` | `staging.console.academorix.com` | `staging.academorix.com` | `staging.help.academorix.com` |
| `staging-aws` | `academorix.online` | `api.academorix.online` | `auth.academorix.online` | `academorix.online`, `www.academorix.online` | `help.academorix.online` |
| `prod` | `academorix.com` | `api.academorix.com` | `auth.academorix.com` | `academorix.com`, `www.academorix.com`, `apps.academorix.com` | `help.academorix.com`, `docs.academorix.com` |

The test checks these against the apps' `wrangler.jsonc` routes and the console's `API_ORIGIN`.

**The API host must be proxied for the API rules to match.** Today `api.academorix.com` and
`staging.api.academorix.com` are DNS-only CNAMEs to Encore (`custom-domain.encr.app`), so Cloudflare's rules on
our zone never see that traffic; the landing and Help Centre rules (Worker hosts, proxied) and the staging-aws
API (`api.academorix.online`, proxied) work as soon as they are on. Proxying the API host is the owner-approved
DNS step 1 of `apps/academorix/docs/src/internal/runbooks/api-waf.md` (orange cloud, Full strict, check Encore still shows the domain
active); it is not part of this wave and needs a DNS token, not the f2 token. **Owner, 2 Dec 2026: it waits until
after the AWS move** (`edge-guard.json` `ownerChoices.proxyApiHosts`); until then these rules on `academorix.com`
are written in `log` and see nothing.

**The zones are on Enterprise (ACA-2981, 2 Dec 2026): every environment ships in `log`.** On 1 Dec both zones
were Free and every mode stayed `off`; the rule counts, the periods above 10 s and the `log` action are now
available, so f2 is applied as below, recording only, and goes to `enforce` after 24 hours of clean logs
(`apps/academorix/docs/src/internal/runbooks/waf-enterprise.md`).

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

1. Staging: `modes.staging` (and `modes.staging-aws`) are `log` (ACA-2981); apply, and watch Security > Events
   filtered on `academorix-edge-guard` for a day: sign-in, sign-up, reset and codes from the console, the
   mobile app and the desktop app, and the help chat and Assistant, must show no matches from real use.
2. Staging: `enforce`, apply, check the same flows.
3. Bot score (sign-up): off (`botScore.enabled` false; the zones have no Bot Management entitlement, CTO
   2 Dec 2026), so no rule is written; Turnstile and the `sign-up` rate limit cover sign-up. Only if the
   entitlement is added: `enabled` true in a pull request, apply in `log`, and the native apps' sign-up
   requests must not score below `below` before `enforce`.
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
| `academorix.com` | `staging` and `prod` | landing `academorix.com`, `www`, `apps`, `staging`; Help Centre `help`, `docs`, `staging.help`; console `app`, `auth`, `console`, `staging.console`; academy sites |

The test checks every landing, Help Centre and console route host in the apps' `wrangler.jsonc` against
this table.

### Alerts (`page-shield.json`, `alerts`)

| Policy (`academorix-page-shield--…`) | Fires when | Needs |
| --- | --- | --- |
| `new-resources` | a new script appears (daily digest) | a Business or Enterprise zone (Enterprise since ACA-2981) |
| `new-hosts` | a script loads from, or connects to, a host never seen before (hourly) | the same |
| `new-max-length-resource-url` | a new script's URL is too long to check | the same |
| `new-malicious-scripts`, `new-malicious-hosts`, `new-malicious-url`, `new-code-change-detections` | Cloudflare's classifiers flag a script, or a known script's code changes | Client-Side Security Advanced (`alerts.advanced`, false) |

**Alerts are on: the zones are on Enterprise (ACA-2981, 2 Dec 2026).** On 1 Dec both zones were Free, Cloudflare
sends the Page Shield alerts only for paid zones, and the CTO's decision was that they wait for Enterprise.
`alerts.mode` is now `on` (the test pins it): once the CTO applies `--part alerts`, a new script on a monitored
zone (`academorix.online` today; `academorix.com` stays `off`) is mailed. `alerts.advanced` stays `false`: the
malicious-script and code-change alerts need the Client-Side Security Advanced add-on, **which the owner declined
on 2 Dec 2026** (`waf.json` `ownerChoices.clientSideSecurityAddOn`): `advanced` stays `false`.

When they go on, they mail `security@academorix.com` (a role mailbox; the config refuses any address that is not an
`@academorix.com` mailbox). They are unscoped: they cover every zone of the Academorix account, which holds only
our zones. On a mail: open Security > Client-side security, find the script and the page it first appeared on;
if it is ours (a new release, a consented analytics tag), nothing to do; if not, treat it as a security incident
(SEV2) and remove it from the page.

### What Cloudflare keeps, and the privacy settings

- **Kept by Cloudflare:** script URLs, the host they were seen on, and the page a script was first and last seen on
  (`first_page_url`, `page_urls`: up to 10 recent pages, **with their path**). No form content, no response body.
- **Not on the Free plan (both zones, 1 Dec):** connection monitoring and cookie monitoring were not available, so no
  cookie names or attributes and no connection targets were kept. Since ACA-2981 the zones are Enterprise, where
  both exist: on a monitored zone (`academorix.online`) the privacy lead checks what they keep before the DPIA
  addendum is closed (a finding of ACA-2981; `academorix.com` stays `off`).
- **`useCloudflareReportingEndpoint: true`** (pinned): the browser's reports go to
  `csp-reporting.cloudflare.com`, never through our Workers, our API or our logs.
- **`useConnectionUrlPath: false`** (pinned): a connection is kept as its host only. A path could carry an id
  or a code, so it is never analysed. It covers connection targets only, **not** the page URL.
- **Page URLs.** "First seen on" is a page URL, kept with its path despite `useConnectionUrlPath: false`. The
  landing and the Help Centre are public pages. The console's pages (and academy sites on `academorix.com`) can
  carry record ids in the path, and an invite code (`/i/<code>`), so `academorix.com` is off (the switch below;
  `apps/academorix/docs/src/internal/policies/dpia-cloudflare-turnstile-page-shield-addendum-2026-12-01.md`).

### The switch

| Key | Values | Today |
| --- | --- | --- |
| `zones.<zone>.mode` | `off` (monitoring disabled), `monitor` | `off` on `academorix.com`, `monitor` on `academorix.online` (CTO, 1 Dec 2026) |
| `alerts.mode` | `off` (policies written disabled), `on` | `off` (Free plan; waits for Enterprise) |

The CTO turned Page Shield on in both zones on 1 Dec 2026 with the Cloudflare reporting endpoint on and
the connection URL path off, then, after the privacy review the same day, turned it **off on `academorix.com`**:
nothing had been collected (0 scripts, 0 page URLs on both zones). `academorix.online` stays `monitor` as the
test bed (staging-aws and internal tools, fake data only); the read-only scripts check
(`GET /zones/{id}/page_shield/scripts`) is re-run there after 24 hours to see whether `first_page_url` is filled
on the Free plan. `page-shield.json` says the same (its `$applied` note), so `--diff --part zone` shows both
zones unchanged. `academorix.com` carries production, so the test pins it to `off`: turning it on is a reviewed
pull request. Rollback is `off` and apply again; nothing else changes.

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

The zone diff must show `academorix.com: unchanged (enabled false)` and `academorix.online: unchanged (enabled
true)`: the file matches what the CTO set. The alerts part writes the policies disabled (`alerts.mode` `off`); on
a Free zone it waits for Enterprise. Its diff must show only `academorix-page-shield--…` names and "others kept" equal to the policies already there.

### Switch on

0. Privacy first (Cloudflare-first rule 4): visitors' browsers send Cloudflare reports (their address and
   browser in transit, the page URL). Overtaken on 1 Dec 2026 (both zones went on before the review), and
   recorded **done** by the commit that adds this line: Cloudflare's Page Shield row is in the processor register
   (`apps/academorix/docs/src/internal/policies/processor-register.md`), the DPIA addendum
   (`apps/academorix/docs/src/internal/policies/dpia-cloudflare-turnstile-page-shield-addendum-2026-12-01.md`, for the DPO and counsel) found
   that page URLs are kept with their path, and `academorix.com` is `off`.
1. Done (the CTO, 1 Dec 2026): `zones."academorix.online".mode` `monitor`; Security > Client-side security lists
   the scripts of the staging-aws sites (fake data). `zones."academorix.com".mode` back to `off` the same day.
   `academorix.com` goes on again only through a reviewed change, after the 24-hour check on `academorix.online`
   and the separate HIGH item that moves invite codes and reset tokens out of URLs.
2. Enterprise (ACA-2981): `alerts.mode` is `on`; the CTO applies the alerts part; the first `new-resources`
   mail arrives at security@.
3. Not planned: the owner declined the Client-Side Security Advanced add-on (2 Dec 2026), so `alerts.advanced`
   stays `false` and there are no content security rules. A change needs the owner's new decision first.

## Wave f5: Cloudflare Access on every internal tool

Every internal tool sits behind a Cloudflare Access application, declared as code in `access/`, its own Terraform
root (a plan reads every resource of its root, so Access next to the Turnstile widget would need one token with two
jobs). Three scopes, each with its own account, state and var-file:

| Scope | Account | Var-file | State |
| --- | --- | --- | --- |
| `academorix-staging` | Academorix | `access/envs/academorix-staging.tfvars.json` | `academorix-staging-tfstate`, prefix `cloudflare-access` |
| `academorix-production` | Academorix | `access/envs/academorix-production.tfvars.json` | `academorix-prod-tfstate`, prefix `cloudflare-access` |
| `figentra` | Figentra | `access/envs/figentra.tfvars.json` | `figentra-ops-tfstate`, prefix `cloudflare-access` |

The Academorix var-files name their account (`account_id_guard`, the id `apps/*/wrangler.jsonc` deploy to), so an
Academorix application can never be written into the Figentra account. Nothing personal is stored: an application
holds a name, hosts and paths, a session length and its policy; the admin policy's named addresses come from
`TF_VAR_named_admin_emails` at apply time and are never written in a file here.

| File | What |
| --- | --- |
| `access/policies.tf` | the reusable policies: `staff` (Allow, every address of `figentra.com` and `academorix.com`, owner 26 Nov), `admins` (Allow, named admins only, a second factor required, 1h), `bypass` (everyone, machine paths only), `breakglass` (Allow, the named break-glass addresses with the One-time PIN, a reason at each sign-in, 1h; ACA-2981) |
| `access/applications.tf` | one self-hosted application per entry that is not off; SameSite Lax, HttpOnly, binding cookie; deletion refused |
| `access/envs/<scope>.tfvars.json` | the applications of the scope, each with its switch |
| `access/inventory.json` | every internal host, what guards it today, and the application that covers it in code |
| `access/access.mjs` | the offline plan: the same rules as the variables, what an apply would make, and the hosts not behind Access |

### The switch (`access_applications.<key>.mode`; HIGH, every one `off`)

| Mode | Meaning |
| --- | --- |
| `off` (every application today) | declared only: nothing is made, the host stays as it is. With every application off, an apply makes nothing at all (no policy either) |
| `adopt` | the application exists, made by hand: it is imported first (its id in `adopt_ids`), so it is never made twice and keeps its AUD tag; the plan must show only in-place changes |
| `on` | made by this root: a new application with a new AUD tag, which then goes where the Worker or the API reads it |

Two guards make a mistake stop the plan instead of a host. Deletion is refused for every application except the
CRM setup window's (`temporary`): deleting one opens its host, or locks everyone out where the Worker checks the
token itself, and a new one has a new AUD tag. An application listed in `expected_audiences` (the console's Dev
tools routes, whose AUD tag `services/platform/service-kit/env-config.ts` trusts) must carry exactly that tag, or the plan stops.
`needs` keeps an order: the academorix.online zone application cannot go on before the bypass of its machine hosts
and the Ops staging-aws application (more specific, its own AUD); Figentra Errors not before its ingest bypass;
Figentra Desk not before its super-admin application. `academorix-production` stays `off` until the production
approval (`packages/academorix/cli/__tests__/ci/infra-cloudflare-access.test.mjs` pins every application off, so each switch is reviewed).

How Access picks an application: the most specific match, an exact host before a wildcard and then the longest
path; a path covers its subpaths. `access.mjs` reads a wildcard as one label, so the two-level academy family
`*.sites.academorix.online` is listed on its own.

### The inventory (`access/inventory.json`)

| Host | Tool | Today | In code (scope / key) |
| --- | --- | --- | --- |
| `ops.academorix.com` | Ops console (production) | behind Access (by hand) | `academorix-production` / `ops` |
| `staging.ops.academorix.com` | Ops console (staging) | behind Access (by hand) | `academorix-staging` / `ops` |
| `ops.academorix.online` | Ops console (staging-aws) | **NOT behind Access** | `academorix-staging` / `ops-staging-aws` |
| `staging.console.academorix.com/api/dev/*` | Console Dev tools (staging) | behind Access (by hand) | `academorix-staging` / `console-dev-routes` |
| `360.academorix.online` | Internal site (academorix-internal Worker, another repository) | **said to be behind Access; not provable here** | `academorix-staging` / `internal-sites` |
| `design.academorix.online` | Internal site (academorix-internal Worker, another repository) | **said to be behind Access; not provable here** | `academorix-staging` / `internal-sites` |
| `brand.academorix.online` | Internal site (academorix-internal Worker, another repository) | **said to be behind Access; not provable here** | `academorix-staging` / `internal-sites` |
| `hub.academorix.online` | Internal site (academorix-internal Worker, another repository) | **said to be behind Access; not provable here** | `academorix-staging` / `internal-sites` |
| `pitch.academorix.online` | Internal site (academorix-internal Worker, another repository) | **said to be behind Access; not provable here** | `academorix-staging` / `internal-sites` |
| `app.academorix.online` | Console (staging-aws) | **NOT behind Access** | `academorix-staging` / `online-zone` |
| `auth.academorix.online` | Console sign-in (staging-aws) | **NOT behind Access** | `academorix-staging` / `online-zone` |
| `console.academorix.online` | Console (staging-aws) | **NOT behind Access** | `academorix-staging` / `online-zone` |
| `help.academorix.online` | Help Centre (staging-aws) | **NOT behind Access** | `academorix-staging` / `online-zone` |
| `www.academorix.online` | Landing (staging-aws) | **NOT behind Access** | `academorix-staging` / `online-zone` |
| `<slug>.academorix.online` | Academy websites (staging) | **NOT behind Access** | `academorix-staging` / `online-zone` |
| `<slug>.sites.academorix.online` | Academy websites (staging-aws) | **NOT behind Access** | `academorix-staging` / `online-zone` |
| `api.academorix.online` | API (staging-aws) | machine endpoint | `academorix-staging` / `online-zone-machine` |
| `shopify.academorix.online` | Shopify app (staging-aws) | machine endpoint | `academorix-staging` / `online-zone-machine` |
| `uptime-check.academorix.online` | Better Stack probe (infra/platform/config/betterstack.json) | machine endpoint | `academorix-staging` / `online-zone-machine` |
| `routecheck.academorix.online` | Sites route probe (packages/academorix/cli/src/core/deploy/functions/sites-routes.function.mjs) | machine endpoint | `academorix-staging` / `online-zone-machine` |
| `academorix.online` | Bare domain | public by design | none (see note) |
| `errors.figentra.com` | Figentra Errors (GlitchTip) | by hand per runbook (when the tool serves) | `figentra` / `errors` |
| `desk.figentra.com` | Figentra Desk (Chatwoot) | by hand per runbook (when the tool serves) | `figentra` / `desk` |
| `crm.figentra.com` | Figentra CRM (Twenty) | by hand per runbook (when the tool serves) | `figentra` / `crm` |
| `staging.academorix.com, staging.console.academorix.com, staging.help.academorix.com, apps-staging.academorix.com, <slug>-sites-staging.academorix.com` | Google Cloud staging (public pages) | public by design | none (see note) |
| `pitch.academorix.com` | Customer pitch deck | public by design | none (see note) |
| `investors.academorix.com` | Investor site (outside this repository) | **unknown** | none (see note) |
| `turbo-cache.academorix.com, turbo-cache-write.academorix.com` | CI build cache | machine endpoint | none (see note) |
| `support.academorix.com, crm.academorix.com, errors.academorix.com` | Old ops host names | not served | none (see note) |
| `oversight.academorix.com, oversight-demo.academorix.com` | Oversight | not served | none (see note) |
| `npm.figentra.com` | Figentra package registry | machine endpoint | none (see note) |
| `agent-desk (workers.dev, Figentra account)` | Agent Desk | retired | none (see note) |

### Not behind Access today

- `ops.academorix.online` (Ops console (staging-aws)): No Access application covers it. The Ops Worker refuses every request without a valid token (403 or 503), so it is closed but unusable. Its AUD goes in CF_ACCESS_AUD_OPS_ONLINE.
- `360.academorix.online` (Internal site (academorix-internal Worker, another repository)): Behind Access by hand per the owner's 14-15 Nov direction; this repository cannot confirm it. The CTO adopts the existing application, or turns it on if none exists.
- `design.academorix.online` (Internal site (academorix-internal Worker, another repository)): Behind Access by hand per the owner's 14-15 Nov direction; this repository cannot confirm it. The CTO adopts the existing application, or turns it on if none exists.
- `brand.academorix.online` (Internal site (academorix-internal Worker, another repository)): Behind Access by hand per the owner's 14-15 Nov direction; this repository cannot confirm it. The CTO adopts the existing application, or turns it on if none exists.
- `hub.academorix.online` (Internal site (academorix-internal Worker, another repository)): Behind Access by hand per the owner's 14-15 Nov direction; this repository cannot confirm it. The CTO adopts the existing application, or turns it on if none exists.
- `pitch.academorix.online` (Internal site (academorix-internal Worker, another repository)): Behind Access by hand per the owner's 14-15 Nov direction; this repository cannot confirm it. The CTO adopts the existing application, or turns it on if none exists.
- `app.academorix.online` (Console (staging-aws)): Public today (test data only). Owner, 30 Nov: anything on academorix.online goes behind Access.
- `auth.academorix.online` (Console sign-in (staging-aws)): Public today (test data only). Owner, 30 Nov: anything on academorix.online goes behind Access.
- `console.academorix.online` (Console (staging-aws)): Public today (test data only). Owner, 30 Nov: anything on academorix.online goes behind Access.
- `help.academorix.online` (Help Centre (staging-aws)): Public today (test data only). Owner, 30 Nov: anything on academorix.online goes behind Access.
- `www.academorix.online` (Landing (staging-aws)): Public today (test data only). Owner, 30 Nov: anything on academorix.online goes behind Access.
- `<slug>.academorix.online` (Academy websites (staging)): Public today (test data only). Owner, 30 Nov: anything on academorix.online goes behind Access.
- `<slug>.sites.academorix.online` (Academy websites (staging-aws)): Public today (test data only). Owner, 30 Nov: anything on academorix.online goes behind Access.
- `investors.academorix.com` (Investor site (outside this repository)): Private by intent; served outside this repository, so whether it is behind Access is not known here (finding).

### Apply (the CTO; one scope at a time, staging first)

```bash
node infra/cloudflare/access/access.mjs                      # the offline plan, no network
cd infra/cloudflare/access
export CLOUDFLARE_API_TOKEN=…            # the f5 token of THIS scope's account; from the CTO's own vault, never a file
export TF_VAR_cloudflare_account_id=…    # the scope's account id (the Academorix scopes check it against account_id_guard)
terraform init -backend-config=envs/academorix-staging.gcs.tfbackend
terraform plan -var-file=envs/academorix-staging.tfvars.json -out=access.tfplan   # every app off: "No changes"
terraform apply access.tfplan
```

**Adopt the applications made by hand** (Ops staging and production, the console's Dev tools routes, the internal
sites, the Figentra ops tools once made): in a pull request set the application's `mode` to `adopt`; at plan time
pass its id (Zero Trust > Access > Applications > the application; not a secret) and, to reuse the hand-made staff
policy rather than make a second one, the policy's id:

```bash
export TF_VAR_adopt_ids='{"ops":"<application id>"}'
export TF_VAR_adopt_policy_ids='{"staff":"<policy id>"}'
terraform plan -var-file=envs/academorix-staging.tfvars.json -out=access.tfplan
```

The plan must show "import" and only in-place changes the CTO accepts (the cookie settings above, a name). A
"must be replaced" line means a new AUD tag: stop. The figentra scope's account has the One-time PIN and the built-in
Cloudflare login and **no Zoho identity provider** (CTO, 2 Dec, ACA-2957), so `zoho_only` is false and `TF_VAR_zoho_idp_id`
stays empty. Its two admin applications need MFA, which neither provider reports, so they stay `off` until an
MFA-capable provider is added to the account (an owner step; then `TF_VAR_zoho_idp_id` and `zoho_only`);
`TF_VAR_named_admin_emails` (the owner's and the CTO's addresses) is needed once they go on.

**Switch on the gaps** (staging scope, in this order, each its own pull request and apply):

1. `ops-staging-aws` `on`; `terraform output access_audiences` gives its tag: Infisical staging `/apps/academorix/ops`
   `CF_ACCESS_AUD_OPS_ONLINE`, then `bash packages/academorix/cli/src/core/scripts/secrets/sync-to-worker.sh staging staging-aws operator`.
   Check: `https://ops.academorix.online` asks for the Access sign-in, then opens Ops.
2. `internal-sites` `adopt` (or `on` if no application exists for them), checked the same way.
3. `online-zone-machine` `on`, then `online-zone` `on`. Check: `app.academorix.online` asks for the Access sign-in;
   `api.academorix.online` and the two probe hosts answer as before; the Better Stack monitor stays green.

Rollback: an application made `on` that must go is removed by hand in the dashboard after
`terraform state rm 'cloudflare_zero_trust_access_application.app["<key>"]'` and `mode` back to `off` (deletion is
refused in code on purpose); a wrong setting is fixed by the next apply.

### Break-glass (ACA-2981; HIGH, `off`)

`academorix-production` / `ops-break-glass` is the emergency Access application "Academorix Ops maintenance
break-glass": the path `/ops-maintenance/break-glass` of `ops.academorix.com` and `staging.ops.academorix.com` (one
application, one AUD tag for both hosts, as `apps/academorix/docs/src/internal/runbooks/incident.md` section 5 sets
it up). It is the most specific match on that path only; the rest of Ops keeps its own application. The Ops Worker
accepts that path's token only with this application's AUD (`BREAK_GLASS_ACCESS_AUD` in
`apps/academorix/ops/wrangler.jsonc`; empty = break-glass off), and only to turn maintenance ON while the API is
down.

| Setting | Value | Why |
| --- | --- | --- |
| Policy `breakglass` include | `TF_VAR_break_glass_emails`: one to three named people from the Ops roster (placeholders: `["<break-glass address 1>","<break-glass address 2>"]`) | never in a file; a mailbox off the `@figentra.com` mail service, so the code arrives when that service is down |
| Policy require | Login method = the One-time PIN provider (`TF_VAR_otp_idp_id`); the application offers it alone (`otp_only`) | it must work when the usual sign-in is what failed |
| MFA | `break_glass_mfa` `off` (var-file); `on` adds Cloudflare's independent MFA (security key or TOTP) | switch on once the account has independent MFA and each person has enrolled |
| Session | `1h` (application and policy; at most `1h`, the variables refuse longer) | an emergency door, not a working session |
| Audit | a reason at every sign-in (purpose justification), kept with the sign-in in Zero Trust > Logs > Access; the policy and application changes in the account's Audit log; the switch itself in the Ops journal and trail (`maintenance.break_glass_on`) | the quarterly review matches each sign-in to its Linear issue (ops-access.md 6.4) |
| Launcher | hidden | nobody opens it by accident |

It ships `off`, so every plan makes nothing. To switch it on (the CTO, through the production approval; the
runbook `apps/academorix/docs/src/internal/runbooks/waf-enterprise.md`, "Break-glass Access application"): if the
application was made by hand (ops-access.md step 7), `mode` `adopt` with its id in `TF_VAR_adopt_ids` (it keeps its
AUD tag); otherwise `mode` `on`, then its tag from `terraform output access_audiences` goes into
`BREAK_GLASS_ACCESS_AUD`, staging first.

### Token (one per scope, revoked after the apply)

Cloudflare > My Profile > API Tokens > Create Custom Token: **Account > Access: Apps and Policies > Edit**, account
resources: the scope's one account (Academorix for both Academorix scopes, Figentra for `figentra`); no zone
permission, no DNS, Workers, Turnstile or identity-provider permission. The identity provider's id is a variable, so
the token never reads providers. Revoke it after the apply.

## Wave f6: WAF on Enterprise (ACA-2981)

The Cloudflare Managed Ruleset and the OWASP Core Ruleset run on every Academorix zone, first in `log`, and our
signed provider webhooks skip the edge. The runbook (`apps/academorix/docs/src/internal/runbooks/waf-enterprise.md`)
holds the apply, the 24-hour checks and the switch to `block`.

| File | What |
| --- | --- |
| `waf/waf.json` | the switch per zone, the OWASP paranoia level and score threshold, every webhook endpoint by provider |
| `waf/waf.mjs` | the rules (no network); `--diff` (read only, the import step) and `--apply`, one zone at a time |

**Why a script, not Terraform.** As in f2: one entry point per phase, shared on `academorix.com` by staging,
production, the row 7.7 API WAF and the f2 edge guard. `waf.mjs` writes only rules whose `ref` starts with
`academorix-waf--<com|online|site>--` and keeps every other rule. `--diff` reads the zone's current rules first,
so nothing is made twice: it is this wave's import.

### What it writes, per zone

| Phase | Rule (`academorix-waf--<key>--…`) | What |
| --- | --- | --- |
| Custom rules, **first** | `skip-webhooks` | the webhook requests below (on the zone's API hosts) skip the rest of the custom rules, the rate limits, the managed rules and Super Bot Fight Mode, and the legacy browser checks; logged. Not on `academorix.site` (no API there) |
| Managed rules | `cloudflare-managed` | Cloudflare Managed Ruleset (`efb7b8c949ac4650a09736fc376e9aee`) over the zone |
| Managed rules | `owasp` | OWASP Core Ruleset (`4814384a9e5d4991b9815dcfc25d2f1f`), paranoia level 1, anomaly threshold 40 (medium) |

### The webhooks it skips (`waf.json`, `webhooks`)

Each is signed by the provider and checked in its handler; the edge would only add false positives (a JSON body
full of HTML, a burst from one provider address). Exact paths match with or without a trailing slash.

| Provider | Method | Path | Endpoint |
| --- | --- | --- | --- |
| Stripe (payments) | POST | `/webhooks/stripe` | `services/pay/commerce/src/modules/commerce/actions/webhook.action.ts` |
| Stripe (Connect) | POST | `/webhooks/stripe/connect` | the same |
| Stripe (billing) | POST | `/webhooks/stripe/billing` | `services/platform/tenancy/src/modules/billing/actions/billing.action.ts` |
| Resend | POST | `/notifications/webhooks/resend` | `services/platform/notifications/src/modules/notifications/actions/email-webhooks.action.ts` |
| Footbar | POST | `/integrations/footbar/webhook/<token>` (prefix) | `services/academorix/wearables/src/modules/wearables/actions/footbar-webhook.action.ts` |
| Twilio | POST | `/notifications/webhooks/sms/twilio/<tenant>` (prefix) | `services/platform/notifications/src/modules/notifications/actions/webhooks.action.ts` |
| Unifonic | POST | `/notifications/webhooks/sms/unifonic/<tenant>` (prefix) | the same |
| WhatsApp (Meta) | GET (subscription check), POST | `/notifications/webhooks/whatsapp` | `services/platform/notifications/src/modules/whatsapp/actions/whatsapp.action.ts` |
| Telegram | POST | `/assistant/channels/telegram/webhook` | `services/academorix/assistant/src/modules/ai_consent/functions/channels/telegram.ts` |
| Apple Messages for Business | POST | `/assistant/channels/apple/webhook` | `services/academorix/assistant/src/modules/ai_consent/functions/channels/apple.ts` |

A prefix is at least three segments deep and ends at the route's first parameter: never a whole service. The
staff webhooks API (`/webhooks/endpoints`, `/webhooks/deliveries`) is not skipped.

### The switch (`zones.<zone>.mode`; HIGH, flag key per zone)

| Mode | Written as |
| --- | --- |
| `off` | every rule present but disabled: inert |
| `log` (all three zones, ACA-2981) | both rulesets run and record every match in Security > Events, nothing is refused (the managed ruleset with every rule's action overridden to `log`; the OWASP anomaly rule in `log`); the webhook skip is on |
| `block` | Cloudflare's default actions; the OWASP anomaly rule blocks at the threshold |

`zones."academorix.com".mode` carries production: `block` there goes through the production approval
(`packages/academorix/cli/__tests__/ci/infra-cloudflare-waf.test.mjs` pins every zone in `log`). Rollback is `log` (or
`off`) and apply again.

### Apply (the CTO; one zone at a time, `academorix.online` first)

```bash
node infra/cloudflare/waf/waf.mjs academorix.online            # the rules, no network
export CLOUDFLARE_API_TOKEN=…   # the f6 token above; from the CTO's own vault, never a file
node infra/cloudflare/waf/waf.mjs academorix.online --diff     # read only: the import step
node infra/cloudflare/waf/waf.mjs academorix.online --apply
```

Then `academorix.site`, then `academorix.com`. The row 7.7 API WAF stays on its `free` form: its `--plan pro`
would run the same two rulesets a second time on the API host (`apps/academorix/docs/src/internal/runbooks/api-waf.md`).

## Checks

`node --test packages/academorix/cli/__tests__/ci/infra-cloudflare.test.mjs` reads these files: one token per job, no secret output,
the host lists match the apps' routes and the server's own host list, the state backend is private.
`terraform fmt -check` runs offline; `terraform validate` needs the provider (downloaded at `init`).
`node --test packages/academorix/cli/__tests__/ci/infra-cloudflare-edge-guard.test.mjs` builds the f2 rules offline: production `off`,
every rule carries its environment's ref, the hosts are the apps' routes, the paths are real routes and
cover the server's per-address limits, a config Cloudflare would refuse is refused, and the merge keeps
every other rule.
`node --test packages/academorix/cli/__tests__/ci/infra-cloudflare-browser-run.test.mjs` checks the f3 pages offline: our own public hosts
only, no sign-in, cookie, header, script or query string can reach a request, a broken page fails, a 429 is
retried, the token is never written, and the workflow is inert without its token and has no pull_request trigger.
`node --test packages/academorix/cli/__tests__/ci/infra-cloudflare-page-shield.test.mjs` checks f4 offline: `academorix.com` (the zone that
carries production) pinned `off` and `academorix.online` `monitor`, as the CTO set them on 1 Dec 2026, the alerts
stay `off` on the Free plan, reports go to Cloudflare's endpoint and connections are kept as hosts only, every
public site host is on a configured zone, only our own notification policies are written, each job needs its
own `--part`, the plan makes no network call and the token is never printed.
`node --test packages/academorix/cli/__tests__/ci/infra-cloudflare-waf.test.mjs` checks f6 offline: every zone ships in `log`, every
webhook path is a real public endpoint of the service it names, the skip opens only those paths on the API hosts
(never the staff webhooks API), the skip goes first and every other rule is kept, only an Enterprise zone is
written and no token is in a file.
`node --test packages/academorix/cli/__tests__/ci/infra-cloudflare-access.test.mjs` checks f5 offline: every application ships off, the Academorix
scopes only reach the Academorix account, every Ops host and everything on academorix.online is covered while the machine
hosts stay reachable, the console's Dev tools application keeps its trusted AUD tag, deletion is refused, no email
address is in a file, the Figentra applications are the runbook's bodies, and the plan makes no network call.
