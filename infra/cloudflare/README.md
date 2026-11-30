# infra/cloudflare: the Academorix Cloudflare account as code

ACA-2952, Cloudflare-first wave 1. The rules are the Linear document "Cloudflare-first: what runs on
Cloudflare and what stays in Doha" (30 Nov 2026):

- nothing personal is stored on Cloudflare; academy data stays in Doha;
- every Cloudflare change is made as code, here, and applied with a token scoped to one job;
- box agents write the code and never apply it. The CTO runs plan and apply.

| Wave | Files | What | Token (one job) |
| --- | --- | --- | --- |
| f1 | `turnstile.tf` | one Turnstile widget per environment for sign-in, sign-up and the public AI | Account > Turnstile > Edit |

The later waves (rate limits and bot rules, Page Shield, Access) add their own files and rows here.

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

The token has no DNS, Workers, WAF, Access, R2 or Zone permission and no other account.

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

## Checks

`node --test ci/scripts/infra-cloudflare.test.mjs` reads these files: one token per job, no secret output,
the host lists match the apps' routes and the server's own host list, the state backend is private.
`terraform fmt -check` runs offline; `terraform validate` needs the provider (downloaded at `init`).
