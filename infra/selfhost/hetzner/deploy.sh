#!/usr/bin/env bash
# Deploys the images APP_SHA (.env) names: secrets to tmpfs, split per secret, buckets, migrations, app,
# scheduler, local smoke. The app is replaced without a gap (swap-app.sh). Exits non-zero on any failure (hotdeploy.sh then rolls back).
set -euo pipefail
cd /work/academorix-prod/src/infra/selfhost
echo "== APP_SHA $(sed -n 's/^APP_SHA=//p' .env | tail -1)"
echo "== key-only"; ./up.sh --key-only; bash /work/academorix-prod/split-secrets.sh
echo "== minio-init"; docker compose run --rm minio-init
echo "== migrate"; docker compose run --rm migrate
echo "== app (zero downtime: bridge container, then replace; swap-app.sh)"; bash /work/academorix-prod/swap-app.sh
echo "== scheduler (full production crontab)"
grep -v -e cron-heartbeat scheduler/crontab >/work/academorix-prod/scheduler.full.crontab.new
mv -f /work/academorix-prod/scheduler.full.crontab.new /work/academorix-prod/scheduler.full.crontab
echo "crons: $(grep -c cron-call /work/academorix-prod/scheduler.full.crontab)"
./up.sh --build --force-recreate scheduler
echo "== smoke"; ./smoke.sh
