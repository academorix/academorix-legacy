#!/usr/bin/env bash
# Deploy the console, the landing, the help centre (apps/docs) and/or the ops console (apps/operator) to Cloudflare. .github/workflows/frontends.yml runs it in CI;
# by hand, a HUMAN runs it (docs/staging.md → "Manual deploy (Actions down)").
#
#   bash tools/scripts/deploy-frontends.sh staging            # console + landing
#   bash tools/scripts/deploy-frontends.sh staging console    # console only
#   bash tools/scripts/deploy-frontends.sh staging web        # landing only
#   bash tools/scripts/deploy-frontends.sh staging docs       # help centre only (help.academorix.com)
#   bash tools/scripts/deploy-frontends.sh staging operator   # ops console only (ops. host, ADR-0015)
#   bash tools/scripts/deploy-frontends.sh staging sites      # academy websites (ADR-0021; its own target,
#                                                             #   not in `all`: frontends.yml runs it for staging;
#                                                             #   no routes until the sites apex exists, row 3.14)
#   bash tools/scripts/deploy-frontends.sh prod all           # production: asks you to type the commit
#   bash tools/scripts/deploy-frontends.sh staging --ensure-keys   # only create missing optional keys
#
# Public URLs are fixed below (they are not secrets). Optional public keys (Google client id, PostHog,
# GA, Sentry DSN) and the Cloudflare token come from Infisical `/ci` for that environment and are
# injected into the build/deploy process only — never printed or written to a file. A missing optional
# key just turns its feature off; `--ensure-keys` creates it as __unset__ in Infisical (the CLI rejects
# empty values) so a human can fill it; __unset__ is treated as not set.
#
# Run it from a CLEAN checkout of the commit you mean to ship (e.g. a worktree at origin/main).
set -euo pipefail

env_name="${1:?usage: deploy-frontends.sh <staging|prod> [console|web|docs|operator|sites|all] [--ensure-keys]}"
target="${2:-all}"
root="$(git rev-parse --show-toplevel)"
cd "$root"

case "$env_name" in
  staging)
    infisical_env=staging; wrangler_env=(--env staging)
    api=https://staging.api.academorix.com; console_url=https://staging.console.academorix.com
    site=https://staging.academorix.com; help_url=https://staging.help.academorix.com ;;
  prod)
    infisical_env=prod; wrangler_env=()
    api=https://api.academorix.com; console_url=https://console.academorix.com
    site=https://academorix.com; help_url=https://help.academorix.com ;;
  *) echo "environment must be staging or prod" >&2; exit 1 ;;
esac

# Optional public build keys, read from Infisical /ci (names only here).
OPTIONAL_KEYS=(VITE_GOOGLE_CLIENT_ID VITE_POSTHOG_KEY VITE_POSTHOG_HOST VITE_SENTRY_DSN NEXT_PUBLIC_SENTRY_DSN NEXT_PUBLIC_POSTHOG_KEY NEXT_PUBLIC_GA_ID VITE_META_PIXEL_ID VITE_GOOGLE_ADS_ID VITE_GOOGLE_ADS_SIGNUP_LABEL NEXT_PUBLIC_META_PIXEL_ID NEXT_PUBLIC_GOOGLE_ADS_ID NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL CRM_HANDOFF)
# CRM_HANDOFF (landing, server): `on` hands every emailed demo / DPA lead to the API for the Twenty CRM
# (apps/web/lib/forms/persist.ts). Leave it unset until the API runs in the UAE (AWS cutover);
# docs/runbooks/ops-integrations-uae.md.

PLACEHOLDER=__unset__ # Infisical rejects empty values; a key holding this is treated as not set.
# Run a command with /ci injected, dropping any optional key still on the placeholder.
# In GitHub Actions (frontends.yml) the vault-secrets step has already exported /ci into the env.
vault() {
  local inject=(infisical run --silent --env="$infisical_env" --path=/ci --)
  [[ -n "${GITHUB_ACTIONS:-}" ]] && inject=()
  ${inject[@]+"${inject[@]}"} sh -c 'for k in '"${OPTIONAL_KEYS[*]}"'; do eval "v=\${$k-}"; [ "$v" = '"$PLACEHOLDER"' ] && unset "$k"; done; exec "$@"' sh "$@"
}
# Names whose value is real (placeholders are dropped by vault()).
present_keys() { vault sh -c 'env | cut -d= -f1' 2>/dev/null | sort -u; }
# Names that exist in Infisical at all, placeholder or not (for --ensure-keys).
existing_keys() { infisical run --silent --env="$infisical_env" --path=/ci -- sh -c 'env | cut -d= -f1' 2>/dev/null | sort -u; }

missing=()
have="$(present_keys)"
for k in "${OPTIONAL_KEYS[@]}"; do grep -qx "$k" <<<"$have" || missing+=("$k"); done
grep -qx CLOUDFLARE_API_TOKEN <<<"$have" || { echo "CLOUDFLARE_API_TOKEN missing in Infisical $infisical_env:/ci" >&2; exit 1; }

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

# Ship exactly what is committed.
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || { echo "working tree has changes — use a clean checkout" >&2; exit 1; }
sha="$(git rev-parse --short HEAD)"
echo "deploying $target to $env_name from $sha ($(git log -1 --format=%s))"
# In CI the GitHub Environment `production` (main only) is the gate instead of the typed commit.
if [[ "$env_name" == prod && -z "${GITHUB_ACTIONS:-}" ]]; then
  read -r -p "Production needs two-person approval. Type the commit ($sha) to continue: " answer
  [[ "$answer" == "$sha" ]] || { echo "aborted" >&2; exit 1; }
fi

# Structure Wave D: the Next apps read workspace packages from source through aliases
# (tools/scripts/source-aliases.mjs). Their dist/ is built first as well, so the packages' default
# export targets exist for anything that resolves without the aliases. The Vite apps need no dist/.
build_workspace_deps() {
  pnpm turbo run build --filter="$1^..."
}

deploy_console() {
  echo "== console: build"
  VITE_APP_ENV="$([[ $env_name == prod ]] && echo production || echo staging)" VITE_APP_VERSION="console-$sha" \
  VITE_API_URL="$api" VITE_COOKIE_DOMAIN=.academorix.com VITE_LANDING_URL="$site" \
    vault pnpm --filter @academorix/console build
  echo "== console: deploy"
  (cd apps/console && vault pnpm exec wrangler deploy "${wrangler_env[@]}")
}

deploy_web() {
  # next/font downloads Google Fonts at build time. A webpack build with mocked fonts (#120)
  # deployed a Worker that answered 500 on / — so an unreachable Google Fonts stops the deploy.
  if ! curl -fsS --max-time 8 -o /dev/null 'https://fonts.googleapis.com/css2?family=Barlow'; then
    echo "== landing: STOPPED — fonts.googleapis.com is unreachable (check DNS: 1.1.1.1 / 8.8.8.8)." >&2
    return 1
  fi
  echo "== landing: build"
  build_workspace_deps @academorix/web
  NEXT_PUBLIC_SITE_URL="$site" NEXT_PUBLIC_CONSOLE_URL="$console_url" NEXT_PUBLIC_COOKIE_DOMAIN=.academorix.com \
  NEXT_PUBLIC_SANITY_PROJECT_ID=8h1qe8ww NEXT_PUBLIC_SANITY_DATASET=production \
  NEXT_PUBLIC_APP_ENV="$([[ $env_name == prod ]] && echo production || echo staging)" NEXT_PUBLIC_APP_VERSION="web-$sha" \
  ACADEMORIX_API_URL="$api" ACADEMORIX_APP_ENV="$([[ $env_name == prod ]] && echo production || echo staging)" \
    vault pnpm --filter @academorix/web build:cf
  # A bundle can build and still answer 500 on every page (Next 16.4.1 + OpenNext 1.20.11 did):
  # run it under local workerd first. No network, nothing deployed. SKIP_WORKER_SMOKE=1 skips.
  echo "== landing: smoke run under workerd"
  pnpm --filter @academorix/web smoke:cf || { echo "== landing: STOPPED — the built Worker does not serve." >&2; return 1; }
  echo "== landing: deploy"
  # opennextjs-cloudflare deploy also fills the KV page cache + D1 tag cache; a bare
  # `wrangler deploy` leaves them empty and every prerendered page 404s (NoFallbackError).
  (cd apps/web && vault pnpm exec opennextjs-cloudflare deploy ${wrangler_env[@]+"${wrangler_env[@]}"})
}

deploy_docs() {
  # The help centre: static MDX pages, fonts bundled from @fontsource (no network at build). No
  # runtime secret and no optional key; NEXT_PUBLIC_APP_ENV decides robots / noindex, and the
  # Worker's own ACADEMORIX_APP_ENV var (wrangler.jsonc per env) the X-Robots-Tag header.
  echo "== help centre: build"
  build_workspace_deps @academorix/docs
  NEXT_PUBLIC_SITE_URL="$help_url" \
  NEXT_PUBLIC_APP_ENV="$([[ $env_name == prod ]] && echo production || echo staging)" \
    vault pnpm --filter @academorix/docs build:cf
  # The built Worker must serve under local workerd (English, Arabic RTL, search index, robots,
  # sitemap, 404) before it is uploaded. No network, nothing deployed. SKIP_WORKER_SMOKE=1 skips.
  echo "== help centre: smoke run under workerd"
  pnpm --filter @academorix/docs smoke:cf || { echo "== help centre: STOPPED — the built Worker does not serve." >&2; return 1; }
  echo "== help centre: deploy"
  # opennextjs-cloudflare deploy uploads the prerendered pages with the Worker's assets (its
  # static-assets page cache, open-next.config.ts).
  (cd apps/docs && vault pnpm exec opennextjs-cloudflare deploy ${wrangler_env[@]+"${wrangler_env[@]}"})
}

deploy_operator() {
  # The ops console calls only its own origin (/api is proxied by its Worker to the wrangler.jsonc
  # API_ORIGIN of that env), so the build needs no URL; the Worker holds no secret.
  echo "== operator: build"
  vault pnpm --filter @academorix/operator build
  echo "== operator: deploy"
  (cd apps/operator && vault pnpm exec wrangler deploy ${wrangler_env[@]+"${wrangler_env[@]}"})
}

deploy_sites() {
  # Runtime vars (API URL, env) live in apps/sites/wrangler.jsonc per env; the build needs none.
  # Page cache: cache-bindings.mjs finds or creates this env's KV namespace + D1 database and
  # writes their ids into wrangler.jsonc of this checkout only. The tree was clean (checked
  # above), so the restore on the way out puts back exactly what is committed.
  (
    trap 'git -C "$root" checkout --quiet -- apps/sites/wrangler.jsonc' EXIT
    # Off unless SITES_PAGE_CACHE=kv (and the bindings are uncommented in wrangler.jsonc): the
    # KV namespace and D1 database are created only once the owner turns the page cache on.
    if [ "${SITES_PAGE_CACHE:-}" = "kv" ]; then
      echo "== sites: cache bindings"
      vault node apps/sites/scripts/cache-bindings.mjs "$env_name"
    fi
    echo "== sites: build"
    build_workspace_deps @academorix/sites
    vault pnpm --filter @academorix/sites build:cf
    # The built Worker must render a site, drop nothing it shouldn't, and fill a 404, under
    # local workerd with a stand-in API. No network, nothing deployed. SKIP_WORKER_SMOKE=1 skips.
    echo "== sites: smoke run under workerd"
    pnpm --filter @academorix/sites smoke:cf || { echo "== sites: STOPPED — the built Worker does not serve." >&2; exit 1; }
    echo "== sites: deploy"
    # opennextjs-cloudflare deploy also prepares the D1 tag cache (its revalidations table).
    cd apps/sites
    vault pnpm exec opennextjs-cloudflare deploy ${wrangler_env[@]+"${wrangler_env[@]}"}
  )
}

status=0
case "$target" in
  console) deploy_console ;;
  web) deploy_web || status=1 ;;
  docs) deploy_docs || status=1 ;;
  operator) deploy_operator ;;
  sites) deploy_sites ;;
  all) deploy_console; deploy_operator; deploy_web || status=1; deploy_docs || status=1 ;;
  *) echo "target must be console, web, docs, operator, sites or all" >&2; exit 1 ;;
esac
echo "done ($env_name, $sha)"
exit "$status"
