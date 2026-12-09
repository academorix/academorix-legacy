#!/usr/bin/env bash
# Encore 1.58.8 ignores "secrets": {"$env": "SECRET_JSON"}, and an env file can't hold multi-line values (PEM keys).
# So the secrets go into the app's infra config itself: a copy of the image's config with .secrets = the values,
# written to tmpfs only (mode 600, never disk), mounted read-only by docker-compose.override.yml.
# The base is the config baked into the image APP_SHA names (.env), read once per sha into
# /work/academorix-prod/infra-config/base-<sha>.json (names only, no value), so a new database, topic or
# secret in a new image is never missed (hotdeploy.sh, ACA-4070).
set -euo pipefail
umask 077
P=/work/academorix-prod
R=/dev/shm/academorix-selfhost
cd $P/src/infra/selfhost
sha=$(sed -n 's/^APP_SHA=//p' .env | tail -1)
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "split: no APP_SHA in .env" >&2; exit 1; }
mkdir -p $P/infra-config
base=$P/infra-config/base-$sha.json
if [ ! -s "$base" ]; then
  docker run --rm --entrypoint cat "academorix-backend:$sha" /encore/infra.config.json >"$base.tmp"
  jq -e . "$base.tmp" >/dev/null
  mv -f "$base.tmp" "$base"
fi
sed -n 's/^SECRET_JSON=//p' "$R/app-secrets.env" | jq -c --slurpfile base "$base" '. as $s | $base[0] | .secrets = $s' > "$R/infra.config.json.new"
chmod 600 "$R/infra.config.json.new" && mv -f "$R/infra.config.json.new" "$R/infra.config.json"
rm -f "$R/app-secrets-split.env"
echo "secrets config: base of $sha, $(jq '.secrets | length' "$R/infra.config.json") names (tmpfs)"
