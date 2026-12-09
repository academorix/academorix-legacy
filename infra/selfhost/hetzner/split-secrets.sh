#!/usr/bin/env bash
# Encore 1.58.8 ignores "secrets": {"$env": "SECRET_JSON"}: give every secret its own env var instead.
# Writes the infra config with NAMES only (on disk) and the values to a tmpfs env file (mode 600).
set -euo pipefail
umask 077
R=/dev/shm/academorix-selfhost
cd /work/academorix-prod/src/infra/selfhost
[ -f /work/academorix-prod/infra.config.base.json ] || docker compose exec -T app cat /encore/infra.config.json > /work/academorix-prod/infra.config.base.json
names=$(sed -n 's/^SECRET_JSON=//p' "$R/app-secrets.env" | jq -c 'keys')
jq --argjson n "$names" '.secrets = ($n | map({key: ., value: {"$env": ("ENCORE_SECRET_" + .)}}) | from_entries)' \
  /work/academorix-prod/infra.config.base.json > /work/academorix-prod/infra.config.json
chmod 644 /work/academorix-prod/infra.config.json
sed -n 's/^SECRET_JSON=//p' "$R/app-secrets.env" | jq -r 'to_entries[] | "ENCORE_SECRET_\(.key)=\(.value)"' > "$R/app-secrets-split.env"
chmod 600 "$R/app-secrets-split.env"
echo "split: $(jq '.secrets|length' /work/academorix-prod/infra.config.json) names in config, $(wc -l < "$R/app-secrets-split.env") env lines"
