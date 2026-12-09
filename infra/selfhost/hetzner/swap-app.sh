#!/usr/bin/env bash
# Replaces the app container with the image APP_SHA (.env) names WITHOUT a gap (ACA-4070, 9 Dec 2026).
# The tunnel's origin is http://app:8080, resolved by Docker's DNS on academorix-prod_default, so any
# container carrying the network alias "app" serves traffic:
#   1 bridge: the new image as academorix-prod-app-next (`docker compose run --use-aliases`: same env files,
#     secrets mount, memory limit and healthcheck as app, the alias "app", no host port); wait for healthy.
#     While both run, "app" resolves to both.
#   2 `./up.sh app`: compose recreates app (academorix-prod-app-1, host port 127.0.0.1:8080) on the new image
#     while the bridge serves; wait for healthy.
#   3 stop the bridge (30 s grace), so app-1 alone serves again.
# A bridge that never gets healthy is removed and the old app keeps serving (exit 1, nothing changed).
# An app-1 that never gets healthy leaves the bridge serving (exit 1): hotdeploy.sh then rolls back with this
# same script on the previous image. Prints no secret (compose run prints only the container id, discarded).
set -euo pipefail
cd /work/academorix-prod/src/infra/selfhost
BRIDGE=academorix-prod-app-next
wait_healthy() { # <container> <tries of 5 s>
  local s=none i
  for i in $(seq 1 "$2"); do
    s=$(docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null || echo none)
    echo "$1 health: $s"
    [ "$s" = healthy ] && return 0
    [ "$s" = none ] && [ "$i" -gt 3 ] && return 1
    sleep 5
  done
  return 1
}
sha=$(sed -n 's/^APP_SHA=//p' .env | tail -1)
echo "== swap-app to academorix-backend:$sha"
docker rm -f "$BRIDGE" >/dev/null 2>&1 || true
if [ -z "$(docker compose ps -q --status running app 2>/dev/null)" ]; then
  echo "== no running app: plain start (nothing to keep serving)"
  ./up.sh app
  wait_healthy academorix-prod-app-1 60
  exit
fi
echo "== 1 bridge $BRIDGE"
docker compose run -d --no-deps --use-aliases --name "$BRIDGE" app >/dev/null
if ! wait_healthy "$BRIDGE" 60; then
  echo "== bridge never healthy: removed; the old app keeps serving"
  docker rm -f "$BRIDGE" >/dev/null 2>&1 || true
  exit 1
fi
docker inspect -f '{{range .NetworkSettings.Networks}}aliases: {{.DNSNames}}{{end}}' "$BRIDGE"
echo "== 2 recreate app while the bridge serves"
./up.sh app
if ! wait_healthy academorix-prod-app-1 60; then
  echo "== app-1 never healthy: the bridge keeps serving; roll back"
  exit 1
fi
echo "== 3 stop the bridge"
docker stop -t 30 "$BRIDGE" >/dev/null
docker rm "$BRIDGE" >/dev/null
echo "== swap-app done: academorix-prod-app-1 on $sha"
