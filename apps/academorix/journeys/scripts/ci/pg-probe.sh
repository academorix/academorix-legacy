#!/usr/bin/env bash
# Where does the time of a serial Postgres chain go on THIS machine (item 40)? One throw-away container of the Encore test image,
# pgbench with ONE client (a serial chain, like the dev-seed test's ~1,500 requests), three runs of PROBE_SECONDS each:
#   fsync ON   write transactions (-N: simple updates + insert, each commit waits for the disk),
#   fsync OFF  the same write transactions, with `-c fsync=off` exactly as `encore test` starts its own cluster (so this line is
#              what the real test cluster gets: if it equals the line above, the disk is NOT the cost),
#   select-only (-S): no commit wait at all: pure CPU + docker network path.
# Plus the host's CPU model, steal time over 5 s and the disk's synchronous 4k write latency (dd oflag=dsync) outside Docker.
# Prints "proof:" lines only; the container is removed at the end. Read-only for everything else.
#
#   bash apps/academorix/journeys/scripts/ci/pg-probe.sh
set -uo pipefail
secs="${PROBE_SECONDS:-10}"
img="${E2E_TEST_PG_IMAGE:-encoredotdev/postgres:18}"
name="pg-probe-$$"
cleanup() { docker rm --force --volumes "$name" > /dev/null 2>&1 || echo "::warning::could not remove $name"; }
trap cleanup EXIT

echo "proof: probe: host $(hostname), $(nproc) cpus, $(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2 | sed 's/^ //'), $(free -g | awk '/Mem:/{print $2" GiB RAM"}')"
if command -v vmstat > /dev/null 2>&1; then
  vmstat 1 6 | tail -n 5 | awk '{us+=$13; sy+=$14; id+=$15; wa+=$16; st+=$17; n++} END{printf "proof: probe: idle host over 5 s: us %.1f sy %.1f id %.1f wa %.1f st(steal) %.1f %%\n", us/n, sy/n, id/n, wa/n, st/n}'
fi
d="${RUNNER_TEMP:-/tmp}/pg-probe-dsync.$$"
if out="$( { dd if=/dev/zero of="$d" bs=4k count=2000 oflag=dsync; } 2>&1 )"; then
  echo "proof: probe: disk, 2000 synchronous 4k writes outside Docker: $(printf '%s' "$out" | tail -n 1)"
else echo "::warning::probe: dd failed: $out"; fi
rm -f "$d"

docker image inspect "$img" > /dev/null 2>&1 || docker pull "$img" > /dev/null
run_pg() { # extra postgres args
  docker rm --force --volumes "$name" > /dev/null 2>&1 || true
  docker run -d --name "$name" -e POSTGRES_HOST_AUTH_METHOD=trust "$img" "$@" > /dev/null
  for _ in $(seq 1 60); do docker exec "$name" pg_isready -U postgres -q 2> /dev/null && break; sleep 1; done
  docker exec "$name" pgbench -U postgres -i -s 1 -q postgres > /dev/null 2>&1
}
tps() { docker exec "$name" pgbench -U postgres -c 1 -j 1 -T "$secs" "$@" postgres 2>&1 | awk '/^tps/{t=$3} /latency average/{l=$4} END{printf "tps %s, latency average %s ms", t, l}'; }

run_pg
echo "proof: probe: settings of the default container: $(docker exec "$name" psql -U postgres -qAt -c 'show fsync' -c 'show synchronous_commit' | tr '\n' ' ')(fsync / synchronous_commit)"
echo "proof: probe: fsync ON,  write txns (-N, 1 client, ${secs} s): $(tps -N)"
run_pg -c fsync=off
echo "proof: probe: fsync OFF, write txns (-N, 1 client, ${secs} s) [how encore test starts its cluster]: $(tps -N)"
echo "proof: probe: select-only (-S, 1 client, ${secs} s) [no commit wait: CPU + docker network]: $(tps -S)"
