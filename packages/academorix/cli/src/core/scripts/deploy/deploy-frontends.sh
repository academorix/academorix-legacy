#!/usr/bin/env bash
# Deploy Venue (the /venue app of ADR 0079), the console, the landing, the help centre (apps/academorix/docs), the ops console (apps/academorix/ops) and/or Oversight (apps/oversight) to Cloudflare. .github/workflows/frontends.yml
# (staging, dev, prod) and previews.yml (pull requests) run it in CI; by hand, a HUMAN runs it
# (apps/academorix/docs/src/internal/runbooks/staging.md → "Manual deploy (Actions down)"). Which URL shows what: apps/academorix/docs/src/internal/runbooks/review-loop.md.
#
#   environment  hosts                                   API
#   prod         academorix.com host map                 https://api.academorix.com
#   staging      staging.console. / staging.ops. / staging.help. / staging.academorix.com (today's
#                staging, unchanged)                     https://staging.api.academorix.com
#   staging-aws  academorix.online host map (UAE; after the owner's cutover, review-loop.md §4.7)
#                                                        https://api.academorix.online
#   dev          academorix-<app>-dev.academorix.workers.dev   the Encore env `dev` (DEV_API_URL)
#   preview      pr-<N>-academorix-<app>-preview.academorix.workers.dev   https://pr<N>-academorix-xt52.encr.app
#
# staging-aws uses zone routes only (wrangler.jsonc): its deploy never creates DNS. Dev and previews
# live on workers.dev only, where the console and the ops console serve the API on their own origin.
#
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends staging            # console + landing
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends staging console    # console only
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends staging venue      # Venue only (ACA-2653 R4, ADR 0079): its own Worker
#                                                             #   academorix-venue[-staging|-staging-aws|-dev], no route and no host; the
#                                                             #   console Worker forwards /venue to it by service binding, so `all` deploys
#                                                             #   Venue BEFORE the console (a console bound to a Worker that does not exist
#                                                             #   fails at Cloudflare); previews have no venue deploy
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends staging web        # landing only
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends staging docs       # help centre only (help.academorix.com)
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends staging operator   # ops console only (ops. host, ADR-0015)
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends staging sites      # academy websites (ADR-0021; its own target,
#   bash packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh staging oversight  # Oversight only (ACA-2864). STAGING ONLY: it is in
#                                                             #   `staging all` and nowhere else; prod, dev, staging-aws
#                                                             #   and preview refuse it (the production entry is off)
#                                                             #   not in `all`: frontends.yml runs it for staging;
#                                                             #   routes on the sites zone, checked after: ACA-2095)
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends prod all           # production: asks you to type the commit
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends staging --ensure-keys   # only create missing optional keys
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends dev all            # console + ops console + landing on workers.dev
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends preview console --pr 123   # a version with alias pr-123
#   node packages/academorix/cli/bin/academorix.mjs deploy frontends preview web --pr 123       # (landing; never on a route)
#   bash packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh staging edge       # the edge Worker (ACA-2088), not in `all`: bindings
#                                                             #   check, deploy, then the route step (cf-edge-routes.mjs
#                                                             #   staging --check-only first, the real run only if it
#                                                             #   passed)
#   bash packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh prod edge          # production edge, DEPLOY ONLY (CTO 29 Nov, ACA-2864):
#                                                             #   bindings check and `wrangler deploy --env ""`, and NO
#                                                             #   route step: production's routes wait for ACA-2088
#                                                             #   step 4 (frontends.yml, behind the owner's approval)
#   bash packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh staging all --plan      # list the steps this run would take, in order,
#                                                             #   and stop: no key lookup, no build, no deploy
#
# Public URLs are fixed below (they are not secrets). Optional public keys (Google client id, PostHog,
# GA, Sentry DSN) and the Cloudflare token come from Infisical `/ci` for that environment and are
# injected into the build/deploy process only — never printed or written to a file. A missing optional
# key just turns its feature off; `--ensure-keys` creates it as __unset__ in Infisical (the CLI rejects
# empty values) so a human can fill it; __unset__ is treated as not set.
#
# DEPLOY_SECRETS_IN_ENV=1 (box 1's frontends wrapper, packages/academorix/cli/src/core/scripts/box/academorix-deploy-frontends, ACA-2864): the
# Cloudflare token and the optional keys are ALREADY in this process's environment, read by the wrapper from
# Infisical <env>:/box/deploy with the box's own deploy identity, so no Infisical call is made here (as in GitHub
# Actions); the typed-commit prompt is replaced by the gates academorix-deploy ran before it started the wrapper.
#
# Run it from a CLEAN checkout of the commit you mean to ship (e.g. a worktree at origin/main).
set -euo pipefail

env_name="${1:?usage: deploy-frontends.sh <staging|staging-aws|prod|dev|preview> [console|venue|web|docs|operator|oversight|sites|edge|all] [--pr <n>] [--ensure-keys] [--plan]}"
target="${2:-all}"
[[ "$target" == --* ]] && target=all
root="$(git rev-parse --show-toplevel)"
cd "$root"

pr=""
args=("$@")
plan=0
for ((i = 0; i < ${#args[@]}; i++)); do
  [[ "${args[$i]}" == --pr ]] && pr="${args[$((i + 1))]:-}"
  [[ "${args[$i]}" == --plan ]] && plan=1
done

# The Cloudflare account's workers.dev subdomain (services/platform/service-kit/env-config.ts WORKERS_DEV).
WORKERS_DEV=academorix.workers.dev
ENCORE_APP=academorix-xt52
# deploy: `wrangler deploy` to the env's routes / workers.dev. upload: a version with a preview
# alias, never deployed (previews). same_origin: the console reaches the API through its Worker.
mode=deploy; same_origin=0; alias=""; var_api=(); sites_apex=""
# The Apps store's origin (ACA-2603, apps/academorix/landing/src/functions/apps-store/hosts.function.mjs): staging and prod have their
# own host (prod: a Custom Domain of the landing Worker; staging: a route of the staging edge to it);
# elsewhere the store answers at <site>/store.
apps_store_url=""
case "$env_name" in
  staging)
    infisical_env=staging; wrangler_env=(--env staging)
    api=https://staging.api.academorix.com; console_url=https://staging.console.academorix.com
    # academy websites <slug>-sites-staging.academorix.com (ACA-2171: a leading "-" joins the slug
    # into one label; the .online previews only redirect there now)
    sites_apex=-sites-staging.academorix.com
    site=https://staging.academorix.com; cookie_domain=.academorix.com; console_apex=""
    help_url=https://staging.help.academorix.com
    apps_store_url=https://apps-staging.academorix.com ;;
  staging-aws)
    # staging-aws (UAE): the production host map on academorix.online (owner direction 2026-11-13).
    # console. is the console (ACA-3137 FLAG 3, as in production); app. only 301s to it.
    infisical_env=staging; wrangler_env=(--env staging-aws)
    api=https://api.academorix.online; console_url=https://console.academorix.online
    sites_apex=sites.academorix.online
    site=https://academorix.online; cookie_domain=.academorix.online; console_apex=academorix.online
    help_url=https://help.academorix.online ;;
  prod)
    infisical_env=prod; wrangler_env=()
    api=https://api.academorix.com; console_url=https://console.academorix.com
    sites_apex=academorix.site # academy websites <slug>.academorix.site (25 Nov)
    site=https://academorix.com; cookie_domain=.academorix.com; console_apex=academorix.com
    help_url=https://help.academorix.com
    apps_store_url=https://apps.academorix.com ;;
  dev)
    # The Encore Cloud environment that tracks integrate/launch (repo variable DEV_ENCORE_ENV,
    # an environment named `dev`; never `staging`).
    infisical_env=dev; wrangler_env=(--env dev)
    api="${DEV_API_URL:-https://dev-$ENCORE_APP.encr.app}"
    console_url="https://academorix-console-dev.$WORKERS_DEV"
    site="https://academorix-web-dev.$WORKERS_DEV"
    help_url="https://academorix-docs-dev.$WORKERS_DEV"
    cookie_domain=""; console_apex=""; same_origin=1; var_api=(--var "API_ORIGIN:$api") ;;
  preview)
    [[ "$pr" =~ ^[0-9]+$ ]] || { echo "preview needs --pr <pull request number>" >&2; exit 1; }
    infisical_env=dev; wrangler_env=(--env preview); mode=upload; alias="pr-$pr"
    api="https://pr$pr-$ENCORE_APP.encr.app"
    console_url="https://$alias-academorix-console-preview.$WORKERS_DEV"
    site="https://$alias-academorix-web-preview.$WORKERS_DEV"
    help_url="https://academorix-docs-dev.$WORKERS_DEV"
    cookie_domain=""; console_apex=""; same_origin=1; var_api=(--var "API_ORIGIN:$api") ;;
  *) echo "environment must be staging, staging-aws, prod, dev or preview" >&2; exit 1 ;;
esac
# The edge Worker (ACA-2088) runs here for staging (deploy + route step) and for production as a DEPLOY ONLY
# (CTO 29 Nov): production's routes move one host at a time through frontends.yml behind the owner's approval
# (the cutover, step 4), so this script has no production route step at all (edge_routes refuses anything but
# staging). Any other environment stops here, before a key is read, with no wrangler and no route command.
if [[ $target == edge && $env_name != staging && $env_name != prod ]]; then
  echo "edge: $env_name is not deployed here — only staging (deploy + routes) and prod (deploy only); apps/academorix/docs/src/internal/runbooks/edge.md. Nothing ran." >&2
  exit 1
fi
app_env="$([[ $env_name == prod ]] && echo production || echo staging)"
# Oversight (ACA-2864) goes to staging only. Its wrangler.jsonc has env dev, staging and production but no
# staging-aws or preview, and its production entry stays OFF until the owner's pilot decision: asking for it
# anywhere else stops here, before any key lookup, the typed-commit prompt, a build or a deploy.
if [[ "$target" == oversight && "$env_name" != staging ]]; then
  echo "oversight deploys to staging only (ACA-2864); $env_name has no oversight deploy" >&2; exit 1
fi
# The web console a flow returns to from the desktop app (src/lib/return-origin.ts): its own
# default on staging and prod; elsewhere the build names this environment's console.
web_console=""
if ((same_origin)) || [[ $env_name == staging-aws ]]; then web_console="$console_url"; fi

# Optional public build keys, read from Infisical /ci (names only here).
OPTIONAL_KEYS=(VITE_GOOGLE_CLIENT_ID VITE_POSTHOG_KEY VITE_POSTHOG_HOST VITE_SENTRY_DSN NEXT_PUBLIC_SENTRY_DSN NEXT_PUBLIC_POSTHOG_KEY NEXT_PUBLIC_GA_ID VITE_META_PIXEL_ID VITE_GOOGLE_ADS_ID VITE_GOOGLE_ADS_SIGNUP_LABEL VITE_TURNSTILE_SITE_KEY NEXT_PUBLIC_META_PIXEL_ID NEXT_PUBLIC_GOOGLE_ADS_ID NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL NEXT_PUBLIC_SNAP_PIXEL_ID NEXT_PUBLIC_TIKTOK_PIXEL_ID NEXT_PUBLIC_LINKEDIN_PARTNER_ID NEXT_PUBLIC_LINKEDIN_SIGNUP_CONVERSION_ID CRM_HANDOFF)
# CRM_HANDOFF (landing, server): `on` hands every emailed demo / DPA lead to the API for the Twenty CRM
# (apps/academorix/landing/src/functions/forms/persist.function.ts). Leave it unset until the API runs in the UAE (AWS cutover);
# apps/academorix/docs/src/internal/runbooks/ops-integrations-uae.md.
# CF_ACCESS_AUD (console Worker, staging only; CTO 27 Nov): the AUD tag of the Access app in front of
# Dev tools' routes on staging.console. The Worker verifies the Access token against it before it
# forwards /api/dev/* and /api/auth/dev/* (apps/academorix/console/src/worker/access-jwt.ts). It is never in
# wrangler.jsonc or in this script: deploy_console passes it from /ci as `--var CF_ACCESS_AUD:…`.
# Unset (or __unset__) = no --var, and the Worker refuses every Dev tools call. staging-aws shares
# staging's /ci, but its academorix.online hosts are not in that Access app, so it gets none.
if [[ $env_name == staging ]]; then OPTIONAL_KEYS+=(CF_ACCESS_AUD); fi

PLACEHOLDER=__unset__ # Infisical rejects empty values; a key holding this is treated as not set.
# Run a command with /ci injected, dropping any optional key still on the placeholder.
# In GitHub Actions (frontends.yml) the vault-secrets step has already exported /ci into the env.
vault() {
  local inject=(infisical run --silent --env="$infisical_env" --path=/ci --)
  [[ -n "${GITHUB_ACTIONS:-}" || -n "${DEPLOY_SECRETS_IN_ENV:-}" ]] && inject=()
  ${inject[@]+"${inject[@]}"} sh -c 'for k in '"${OPTIONAL_KEYS[*]}"'; do eval "v=\${$k-}"; [ "$v" = '"$PLACEHOLDER"' ] && unset "$k"; done; exec "$@"' sh "$@"
}
# Names whose value is real (placeholders are dropped by vault()).
present_keys() { vault sh -c 'env | cut -d= -f1' 2>/dev/null | sort -u; }
# Names that exist in Infisical at all, placeholder or not (for --ensure-keys).
existing_keys() { infisical run --silent --env="$infisical_env" --path=/ci -- sh -c 'env | cut -d= -f1' 2>/dev/null | sort -u; }

# --plan reads no key and runs nothing: it only lists the steps below.
if ((!plan)); then
  missing=()
  have="$(present_keys)"
  for k in "${OPTIONAL_KEYS[@]}"; do grep -qx "$k" <<<"$have" || missing+=("$k"); done
  if [[ -n "${DEPLOY_SECRETS_IN_ENV:-}" && -z "${GITHUB_ACTIONS:-}" ]]; then
    token_home="the environment (box wrapper: Infisical $infisical_env:/box/deploy)"
  else
    token_home="Infisical $infisical_env:/ci"
  fi
  grep -qx CLOUDFLARE_API_TOKEN <<<"$have" || { echo "CLOUDFLARE_API_TOKEN missing in $token_home" >&2; exit 1; }

  if [[ " $* " == *" --ensure-keys "* ]]; then
    exists="$(existing_keys)"
    for k in ${missing[@]+"${missing[@]}"}; do
      grep -qx "$k" <<<"$exists" && { echo "exists   $k  (value still $PLACEHOLDER — fill it in Infisical)"; continue; }
      # Creates the NAME with the placeholder; a human replaces it in Infisical.
      infisical secrets set "$k=$PLACEHOLDER" --env="$infisical_env" --path=/ci --type=shared --silent >/dev/null 2>&1 \
        && echo "created  $k  = $PLACEHOLDER in Infisical $infisical_env:/ci" \
        || echo "could not create $k — add it in the Infisical UI ($infisical_env:/ci)" >&2
    done
    exit 0
  fi
  if ((${#missing[@]})); then
    echo "note: not in Infisical $infisical_env:/ci (feature off in this build): ${missing[*]} — run with --ensure-keys to create them (as __unset__)"
  fi
fi

# Ship exactly what is committed.
if ((!plan)); then
  dirty="$(git status --porcelain --untracked-files=no)"
  [[ -z "$dirty" ]] || { echo "working tree has changes — use a clean checkout. Changed:" >&2; printf '  %s\n' "$dirty" | head -40 >&2; exit 1; }
fi
sha="$(git rev-parse --short HEAD)"
if ((plan)); then
  echo "plan: $target on $env_name from $sha (nothing runs)"
else
  echo "deploying $target to $env_name from $sha ($(git log -1 --format=%s))"
fi
# In CI the GitHub Environment `production` (main only) is the gate instead of the typed commit; on box 1 it is
# the gates academorix-deploy ran before it started the wrapper (DEPLOY_SECRETS_IN_ENV).
if [[ "$env_name" == prod && -z "${GITHUB_ACTIONS:-}" && -z "${DEPLOY_SECRETS_IN_ENV:-}" ]] && ((!plan)); then
  read -r -p "Production needs two-person approval. Type the commit ($sha) to continue: " answer
  [[ "$answer" == "$sha" ]] || { echo "aborted" >&2; exit 1; }
fi

# Structure Wave D: the Next apps read workspace packages from source through aliases
# (packages/academorix/cli/src/core/scripts/structure/source-aliases.script.mjs). Their dist/ is built first as well, so the packages' default
# export targets exist for anything that resolves without the aliases. The Vite apps need no dist/.
build_workspace_deps() {
  pnpm turbo run build --filter="$1^..."
}

# Tracked files a Next app's build:cf can rewrite in this checkout: next build rewrites the committed
# next-env.d.ts (a type reference only), and the landing regenerates a stale public/i18n dictionary.
# The tree was clean (checked above), so this puts back exactly what is committed. Each Next step
# calls it after its build on success AND on failure, so a later step or the next run of this script
# (say "staging sites") still finds a clean tree (ACA-2030).
restore_build_outputs() {
  local paths=("$1/next-env.d.ts")
  if [[ $1 == apps/academorix/landing ]]; then paths+=("$1/public/i18n"); fi
  git -C "$root" checkout --quiet -- "${paths[@]}"
}

# A preview Worker gets versions only; the first upload needs the Worker to exist, so it is
# deployed once (no routes, workers.dev off: only its version aliases answer).
ensure_worker() {
  local dir="$1" name="$2"; shift 2
  local account; account="$(sed -nE 's/.*"account_id": *"([0-9a-f]{32})".*/\1/p' "$dir/wrangler.jsonc" | head -1)"
  local code
  # The token travels on stdin (`-H @-`), never as an argument.
  # shellcheck disable=SC2016 # expanded by the inner shell, which holds the token
  code="$(vault sh -c 'printf "Authorization: Bearer %s\n" "$CLOUDFLARE_API_TOKEN" |
    curl -sS -o /dev/null -w "%{http_code}" -H @- "$1"' sh \
    "https://api.cloudflare.com/client/v4/accounts/$account/workers/scripts/$name/settings")"
  [[ "$code" == 200 ]] && return 0
  echo "== $name: first deploy (no routes; only its preview aliases answer)"
  (cd "$dir" && "$@")
}

# Venue by Academorix (ADR 0079 decision 2, ACA-2653 R4): a Vite SPA built under /venue/ (dist/venue) and served by its
# own Worker, which has no route and no address: the console Worker forwards /venue and /venue/* to it through the
# service binding VENUE, so it must be deployed BEFORE the console of the same environment (`all` does). The build
# takes the console's VITE_* names (public build-time values; one environment configures both builds) and no
# optional key: Venue holds no secret and no variable. Never a preview (the console's preview env binds no Venue
# Worker: the dev one may not exist), so this step runs for staging, staging-aws, dev and prod only.
deploy_venue() {
  echo "== venue: build"
  VITE_APP_ENV="$app_env" VITE_APP_VERSION="venue-$sha" \
  VITE_API_URL="$api" VITE_COOKIE_DOMAIN="$cookie_domain" \
  VITE_CONSOLE_APEX="$console_apex" VITE_CONSOLE_URL="$web_console" \
  VITE_API_SAME_ORIGIN="$same_origin" \
    vault pnpm --filter @academorix/venue-app build
  echo "== venue: deploy"
  # prod has no --env (empty array): guard it, as in deploy_console, or macOS bash 3.2 stops on "unbound variable".
  (cd apps/academorix/venue && vault pnpm exec wrangler deploy ${wrangler_env[@]+"${wrangler_env[@]}"})
}

deploy_console() {
  echo "== console: build"
  # CONSOLE_BUDGET_DEPLOY=1: this is the deploy, built with the real keys from /ci. The bundle budget
  # fails a CI measurement without every public key (packages/academorix/cli/src/config/ci/console-deploy-env.json; the gates
  # build with inert stand-ins), but a dev or preview deploy whose key is really unset builds a
  # smaller bundle, never an under-measured one, so it passes here. Every VITE_ name below is listed
  # in console-deploy-env.json (packages/academorix/cli/__tests__/ci/console-deploy-env.test.mjs).
  VITE_APP_ENV="$app_env" VITE_APP_VERSION="console-$sha" \
  VITE_API_URL="$api" VITE_COOKIE_DOMAIN="$cookie_domain" VITE_LANDING_URL="$site" \
  VITE_CONSOLE_APEX="$console_apex" VITE_CONSOLE_URL="$web_console" VITE_SITES_APEX="$sites_apex" \
  VITE_API_SAME_ORIGIN="$same_origin" CONSOLE_BUDGET_DEPLOY=1 \
    vault pnpm --filter @academorix/console build
  if [[ $mode == upload ]]; then
    ensure_worker apps/academorix/console academorix-console-preview \
      vault pnpm exec wrangler deploy "${wrangler_env[@]}" "${var_api[@]}"
    echo "== console: upload version (alias $alias)"
    (cd apps/academorix/console && vault pnpm exec wrangler versions upload "${wrangler_env[@]}" "${var_api[@]}" \
      --preview-alias "$alias" --tag "$sha" --message "PR #$pr at $sha")
    echo "console: $console_url"
    return
  fi
  echo "== console: deploy"
  # prod has no --env (empty array): guard it, as below, or macOS bash 3.2 stops on "unbound variable".
  (cd apps/academorix/console && with_access_aud pnpm exec wrangler deploy ${wrangler_env[@]+"${wrangler_env[@]}"} ${var_api[@]+"${var_api[@]}"})
}

# Run a console wrangler command with /ci injected; on staging, with `--var CF_ACCESS_AUD:<value>`
# appended when /ci holds a real value (vault() has already dropped the __unset__ placeholder). The
# value is read inside the injected process only: never printed, never written to a file.
with_access_aud() {
  if [[ $env_name != staging ]]; then vault "$@"; return; fi
  # shellcheck disable=SC2016 # expanded by the inner shell, which holds the injected value
  vault sh -c 'aud="${CF_ACCESS_AUD:-}"
    if [ -n "$aud" ] && [ "$aud" != '"$PLACEHOLDER"' ]; then exec "$@" --var "CF_ACCESS_AUD:$aud"; fi
    echo "note: CF_ACCESS_AUD not set in Infisical $0:/ci: Dev tools on staging refuse every call" >&2
    exec "$@"' "$infisical_env" "$@"
}

deploy_web() {
  # next/font downloads Google Fonts at build time. A webpack build with mocked fonts (#120)
  # deployed a Worker that answered 500 on / — so an unreachable Google Fonts stops the deploy.
  if ! curl -fsS --max-time 8 -o /dev/null 'https://fonts.googleapis.com/css2?family=Barlow'; then
    echo "== landing: STOPPED — fonts.googleapis.com is unreachable (check DNS: 1.1.1.1 / 8.8.8.8)." >&2
    return 1
  fi
  echo "== landing: build"
  build_workspace_deps @academorix/landing
  NEXT_PUBLIC_SITE_URL="$site" NEXT_PUBLIC_CONSOLE_URL="$console_url" NEXT_PUBLIC_COOKIE_DOMAIN="$cookie_domain" \
  NEXT_PUBLIC_APPS_STORE_URL="$apps_store_url" \
  NEXT_PUBLIC_SANITY_PROJECT_ID=8h1qe8ww NEXT_PUBLIC_SANITY_DATASET=production \
  NEXT_PUBLIC_APP_ENV="$app_env" NEXT_PUBLIC_APP_VERSION="web-$sha" \
  ACADEMORIX_API_URL="$api" ACADEMORIX_APP_ENV="$app_env" \
    vault pnpm --filter @academorix/landing build:cf || { local rc=$?; restore_build_outputs apps/academorix/landing; return "$rc"; }
  restore_build_outputs apps/academorix/landing
  # A bundle can build and still answer 500 on every page (Next 16.4.1 + OpenNext 1.20.11 did):
  # run it under local workerd first. No network, nothing deployed. SKIP_WORKER_SMOKE=1 skips.
  # Cloudflare refuses a Worker over 64 MiB uncompressed (its only size limit): stop here, before the
  # smoke and the upload, while there is still a margin (ACA-2031).
  node packages/academorix/cli/bin/academorix.mjs deploy check-worker-size apps/academorix/landing || { echo "== landing: STOPPED — the Worker is over its size budget." >&2; return 1; }
  echo "== landing: smoke run under workerd"
  pnpm --filter @academorix/landing smoke:cf || { echo "== landing: STOPPED — the built Worker does not serve." >&2; return 1; }
  # Dev and preview: the page cache's KV namespace + D1 database are found or created and their
  # ids written into this checkout's wrangler.jsonc only (restored on the way out).
  if [[ $env_name == dev || $env_name == preview || $env_name == staging-aws ]]; then
    (
      trap 'git -C "$root" checkout --quiet -- apps/academorix/landing/wrangler.jsonc' EXIT
      # `|| exit`: ends this subshell (and the landing step) even where errexit is off.
      vault node packages/academorix/cli/bin/academorix.mjs deploy cf-cache-bindings apps/academorix/landing "$env_name" || exit 1
      web_ship
    )
    return
  fi
  web_ship
}

web_ship() {
  # opennextjs-cloudflare deploy / upload also fill the KV page cache + D1 tag cache; a bare
  # `wrangler deploy` leaves them empty and every prerendered page 404s (NoFallbackError).
  if [[ $mode == upload ]]; then
    ensure_worker apps/academorix/landing academorix-web-preview \
      vault pnpm exec opennextjs-cloudflare deploy "${wrangler_env[@]}" || return 1
    echo "== landing: upload version (alias $alias)"
    (cd apps/academorix/landing && vault pnpm exec opennextjs-cloudflare upload "${wrangler_env[@]}" \
      --preview-alias "$alias" --tag "$sha" --message "PR #$pr at $sha") || return 1
    echo "landing: $site"
    return
  fi
  echo "== landing: deploy"
  (cd apps/academorix/landing && vault pnpm exec opennextjs-cloudflare deploy ${wrangler_env[@]+"${wrangler_env[@]}"})
}

deploy_docs() {
  # The help centre: static MDX pages, fonts bundled from @fontsource (no network at build). No
  # runtime secret and no optional key; NEXT_PUBLIC_APP_ENV decides robots / noindex, and the
  # Worker's own ACADEMORIX_APP_ENV var (wrangler.jsonc per env) the X-Robots-Tag header.
  echo "== help centre: build"
  build_workspace_deps @academorix/docs
  # NEXT_PUBLIC_CONSOLE_URL: where "Explain this page" opens the Assistant (`?assistant=open`).
  NEXT_PUBLIC_SITE_URL="$help_url" \
  NEXT_PUBLIC_APP_ENV="$app_env" \
  NEXT_PUBLIC_CONSOLE_URL="$console_url" \
    vault pnpm --filter @academorix/docs build:cf || { local rc=$?; restore_build_outputs apps/academorix/docs; return "$rc"; }
  restore_build_outputs apps/academorix/docs
  # The built Worker must serve under local workerd (English, Arabic RTL, search index, robots,
  # sitemap, 404) before it is uploaded. No network, nothing deployed. SKIP_WORKER_SMOKE=1 skips.
  # Cloudflare refuses a Worker over 64 MiB uncompressed (its only size limit): stop here, before the
  # smoke and the upload, while there is still a margin (ACA-2031).
  node packages/academorix/cli/bin/academorix.mjs deploy check-worker-size apps/academorix/docs || { echo "== help centre: STOPPED — the Worker is over its size budget." >&2; return 1; }
  echo "== help centre: smoke run under workerd"
  pnpm --filter @academorix/docs smoke:cf || { echo "== help centre: STOPPED — the built Worker does not serve." >&2; return 1; }
  echo "== help centre: deploy"
  # opennextjs-cloudflare deploy uploads the prerendered pages with the Worker's assets (its
  # static-assets page cache, open-next.config.ts).
  (cd apps/academorix/docs && vault pnpm exec opennextjs-cloudflare deploy ${wrangler_env[@]+"${wrangler_env[@]}"})
}

deploy_operator() {
  # The ops console calls only its own origin (/api is proxied by its Worker to the wrangler.jsonc
  # API_ORIGIN of that env), so the build needs no URL; the Worker holds no secret.
  echo "== operator: build"
  vault pnpm --filter @academorix/ops build
  echo "== operator: deploy"
  (cd apps/academorix/ops && vault pnpm exec wrangler deploy ${wrangler_env[@]+"${wrangler_env[@]}"} ${var_api[@]+"${var_api[@]}"})
}

deploy_oversight() {
  # Oversight: a Vite SPA behind one Worker (apps/oversight/oversight/src/worker). Staging only (guarded above), so
  # `wrangler_env` is always `--env staging` (Worker academorix-oversight-staging, workers.dev off, no
  # routes: authority hosts are Cloudflare for SaaS custom hostnames added later). A PRODUCTION-mode
  # build: the default is the demo (sample data), and check-no-fixtures --dist fails a build that holds
  # any of it. The Worker holds no secret; its origins are passed here so they cannot drift from this
  # environment: the API is staging's, and the sign-in host is the staging console, which serves
  # /custom-host (services/platform/service-kit/env-config.ts, staging authUrl).
  echo "== oversight: build"
  VITE_OVERSIGHT_MODE=production OVERSIGHT_BUILD_ID="$sha" vault pnpm --filter @academorix/oversight build
  echo "== oversight: deploy"
  # From the app folder that holds its wrangler.jsonc (apps/oversight/oversight since the layout move;
  # apps/oversight is only the product folder and has no Worker config).
  (cd apps/oversight/oversight && vault pnpm exec wrangler deploy "${wrangler_env[@]}" \
    --var "BUILD_ID:$sha" --var "API_ORIGIN:$api" --var "AUTH_ORIGIN:$console_url")
}

deploy_sites() {
  # Runtime vars (API URL, env) live in apps/sites/sites/wrangler.jsonc per env; the build needs none.
  # Page cache: cache-bindings.mjs finds or creates this env's KV namespace + D1 database and
  # writes their ids into wrangler.jsonc of this checkout only. The tree was clean (checked
  # above), so the restore on the way out puts back exactly what is committed (with next-env.d.ts,
  # which its build rewrites), whether the step ends or fails.
  (
    trap 'git -C "$root" checkout --quiet -- apps/sites/sites/wrangler.jsonc; restore_build_outputs apps/sites/sites' EXIT
    # On unless SITES_PAGE_CACHE=off, the same rule as the build (apps/sites/sites/open-next.config.ts):
    # every environment binds the KV namespace and D1 database in wrangler.jsonc (SITE-T37), so a
    # deploy run by hand fills their ids in exactly as the frontends workflow does.
    if [ "${SITES_PAGE_CACHE:-}" != "off" ]; then
      echo "== sites: cache bindings"
      vault node apps/sites/sites/scripts/cache-bindings.mjs "$env_name"
    fi
    echo "== sites: build"
    build_workspace_deps @academorix/sites
    vault pnpm --filter @academorix/sites build:cf
    # The built Worker must render a site, drop nothing it shouldn't, and fill a 404, under
    # local workerd with a stand-in API. No network, nothing deployed. SKIP_WORKER_SMOKE=1 skips.
    # Cloudflare refuses a Worker over 64 MiB uncompressed (its only size limit): stop here, before the
    # smoke and the upload, while there is still a margin (ACA-2031).
    node packages/academorix/cli/bin/academorix.mjs deploy check-worker-size apps/sites/sites || { echo "== sites: STOPPED — the Worker is over its size budget." >&2; exit 1; }
    echo "== sites: smoke run under workerd"
    pnpm --filter @academorix/sites smoke:cf || { echo "== sites: STOPPED — the built Worker does not serve." >&2; exit 1; }
    echo "== sites: deploy"
    # opennextjs-cloudflare deploy also prepares the D1 tag cache (its revalidations table).
    cd apps/sites/sites
    vault pnpm exec opennextjs-cloudflare deploy ${wrangler_env[@]+"${wrangler_env[@]}"}
  )
}

# The edge Worker (ACA-2088, apps/academorix/docs/src/internal/runbooks/edge.md): the same steps as the edge job of frontends.yml, in the
# same order, with the route step made safe. Staging: bindings check, deploy, route step. Production (CTO 29
# Nov): bindings check and deploy of the top-level Worker (`--env ""`, as frontends.yml; its `routes` are
# empty), then it STOPS: no route command, check-only or real, until ACA-2088 step 4. A failed step stops
# the rest (`|| return 1`: errexit does not hold everywhere a function is called), so a failed bindings check
# or a failed deploy never reaches the routes, and a refused check-only never reaches the real run.
# The Cloudflare account id is an id, not a secret: /ci's value when it has one, else the one in
# workers/platform/edge/wrangler.jsonc (the way ensure_worker reads a Worker's). The token only comes through vault().
deploy_edge() {
  local edge_env
  local edge_wrangler_env=()
  case "$env_name" in
    staging) edge_env=staging; edge_wrangler_env=(--env staging) ;;
    prod) edge_env=production; edge_wrangler_env=(--env "") ;;
    *) echo "edge: only staging and prod run here" >&2; return 1 ;;
  esac
  local account="${CLOUDFLARE_ACCOUNT_ID:-}"
  [[ -n "$account" ]] || account="$(sed -nE 's/.*"account_id": *"([0-9a-f]{32})".*/\1/p' workers/platform/edge/wrangler.jsonc | head -1)"
  [[ -n "$account" ]] || { echo "edge: no Cloudflare account id (CLOUDFLARE_ACCOUNT_ID, or account_id in workers/platform/edge/wrangler.jsonc)" >&2; return 1; }
  echo "== edge: every bound Worker exists"
  CLOUDFLARE_ACCOUNT_ID="$account" vault node packages/academorix/cli/src/core/scripts/deploy/cf-edge-bindings.mjs "$edge_env" || return 1
  echo "== edge: deploy"
  (cd workers/platform/edge && vault pnpm exec wrangler deploy "${edge_wrangler_env[@]}") || return 1
  if [[ $env_name == prod ]]; then
    echo "== edge: production is deploy only: no route step here (ACA-2088 step 4 moves production's routes, through frontends.yml)"
    return 0
  fi
  edge_routes "$account"
}

# The route step: what the zone would change is checked first (read only; it refuses on any refusal of
# the plan or on a plan that touches a production pattern), and only a passing check runs the real thing.
# Staging only: there is no production route step in this script (the guard below refuses one outright).
edge_routes() {
  [[ $env_name == staging ]] || { echo "edge: the route step runs on staging only; production's routes wait for ACA-2088 step 4" >&2; return 1; }
  local account="$1"
  echo "== edge: routes, check only"
  CLOUDFLARE_ACCOUNT_ID="$account" vault node packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs staging --check-only \
    || { echo "== edge: STOPPED — the route plan was refused or could not be read; no route was written." >&2; return 1; }
  echo "== edge: routes, apply"
  CLOUDFLARE_ACCOUNT_ID="$account" vault node packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs staging || return 1
}

# Previews carry the console and the landing; dev has no academy websites (no slug hosts on
# workers.dev).
if [[ $env_name == preview && $target != console && $target != web && $target != all ]] ||
  [[ $env_name == dev && $target == sites ]]; then
  echo "$env_name has no $target deploy" >&2; exit 1
fi

# Each Worker step runs on its own (28 Nov: a landing over its size budget must not hold back the
# help centre or the academy websites). A step runs in a subshell with errexit on, so it stops at its
# OWN first failure (build, size budget, smoke, deploy) and nothing else; every step after it still
# runs, each reports its rc, and the script exits non-zero once all have run if any step failed.
# packages/academorix/cli/__tests__/deploy/deploy-frontends.test.mjs runs this with stubbed commands (no network).
status=0
step_names=()
step_rcs=()
# The work of one step, by its name (extra arguments: the host-routes check's zone and flags).
step_work() {
  local name="$1"
  shift
  case "$name" in
    console) deploy_console ;;
    venue) deploy_venue ;;
    operator) deploy_operator ;;
    oversight) deploy_oversight ;;
    landing) deploy_web ;;
    "help centre") deploy_docs ;;
    sites) deploy_sites ;;
    "host routes" | "sites routes") vault node packages/academorix/cli/bin/academorix.mjs deploy cf-host-routes "$@" ;;
    edge) deploy_edge ;;
    *) echo "unknown step: $name" >&2; return 1 ;;
  esac
}
# --plan: what a step is called in the listing (the landing is target web, the help centre target docs).
plan_target() {
  case "$1" in
    landing) echo " (target web)" ;;
    "help centre") echo " (target docs)" ;;
  esac
}
run_step() {
  local name="$1" rc
  if ((plan)); then
    echo "plan: $name$(plan_target "$name")"
    # The staging edge target ends with its own route step (check-only first, then the real run); the
    # production edge is deploy only and lists none.
    if [[ $name == edge && $env_name == staging ]]; then echo "plan: edge route step"; fi
    return 0
  fi
  # A plain statement (not `( … ) || …`), so errexit holds inside the subshell and its functions.
  set +e
  (
    set -e
    step_work "$@"
  )
  rc=$?
  set -e
  step_names+=("$name")
  step_rcs+=("$rc")
  if ((rc)); then
    status=1
    echo "== $name: FAILED (rc=$rc); the other steps still run" >&2
  else
    echo "== $name: ok"
  fi
}

case "$target" in
  console | venue | web | docs | operator | oversight | sites | edge | all) ;;
  *) echo "target must be console, venue, web, docs, operator, oversight, sites, edge or all" >&2; exit 1 ;;
esac
case "$target" in
  console) run_step console ;;
  venue) run_step venue ;;
  web) run_step landing ;;
  docs) run_step "help centre" ;;
  operator) run_step operator ;;
  oversight) run_step oversight ;;
  sites) run_step sites ;;
  edge) run_step edge ;;
  all)
    # Venue first: the console Worker binds it (ADR 0079 decision 9). Previews carry the console and the landing only.
    if [[ $env_name != preview ]]; then run_step venue; fi
    run_step console
    if [[ $env_name != preview ]]; then run_step operator; fi
    # Oversight (ACA-2864): staging only. Production is deliberately NOT here (off until the owner turns it on).
    if [[ $env_name == staging ]]; then run_step oversight; fi
    run_step landing
    if [[ $env_name != preview ]]; then run_step "help centre"; fi ;;
esac
# Every app host answers with its own app, not the console's catch-all zone routes: ensure each
# non-console Custom Domain has its no-Worker exclusion route, then check the hosts (ACA-2032).
# The edge target has its own, check-only-first route step (deploy_edge); the generic zone route write
# never follows it, so a failed or refused edge step can not be followed by a zone route write (ACA-2088).
if [[ $target != edge ]]; then
  case "$env_name" in
    staging | prod) run_step "host routes" academorix.com ;;
  esac
fi
# The academy websites' own zone (ACA-2095): this environment's wildcard route belongs to its sites
# Worker and a slug host answers from it, not from a console (packages/academorix/cli/src/core/deploy/functions/sites-routes.function.mjs).
if [[ $target == sites ]]; then
  case "$env_name" in
    staging) run_step "sites routes" academorix.online --sites staging ;;
    prod) run_step "sites routes" academorix.site --sites prod ;;
  esac
fi
if ((plan)); then
  echo "plan: end ($env_name, $sha)"
  exit 0
fi
# One line per step, then the overall result (the box tool and frontends.yml read the exit code).
echo "== summary ($env_name, $sha): rc=$status"
for i in ${step_names[@]+"${!step_names[@]}"}; do
  if ((step_rcs[i])); then result=FAILED; else result=ok; fi
  printf '==   %-14s rc=%s %s\n' "${step_names[$i]}:" "${step_rcs[$i]}" "$result"
done
echo "done ($env_name, $sha)"
exit "$status"
