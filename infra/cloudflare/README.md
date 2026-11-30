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

The later waves (Page Shield, Access) add their own files and rows here.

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

The f1 token has no DNS, Workers, WAF, Access, R2 or Zone permission and no other account. The f2 token
has no DNS, Workers, Turnstile, Access or account permission: Zone WAF writes the two rule phases, Zone
Read finds the zone and its plan.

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

## Checks

`node --test ci/scripts/infra-cloudflare.test.mjs` reads these files: one token per job, no secret output,
the host lists match the apps' routes and the server's own host list, the state backend is private.
`terraform fmt -check` runs offline; `terraform validate` needs the provider (downloaded at `init`).
`node --test ci/scripts/infra-cloudflare-edge-guard.test.mjs` builds the f2 rules offline: production `off`,
every rule carries its environment's ref, the hosts are the apps' routes, the paths are real routes and
cover the server's per-address limits, a config Cloudflare would refuse is refused, and the merge keeps
every other rule.
