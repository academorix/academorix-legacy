#!/usr/bin/env bash
# One Encore namespace (and so one SQL container) PER JOB, and a cleanup that removes only what the job created.
#
#   own-namespace.sh start <suffix> [app dir]   create and switch to the namespace ci-<run id>-<attempt>-<suffix>
#   own-namespace.sh stop  [app dir] [namespace] remove this job's containers, then its namespace (never fails)
#                                               [namespace]: a job that made its own namespace without `start` (the
#                                               full-checks pilot) names it; otherwise it is read from the file `start` wrote
#
# `encore test` always runs against the app's ACTIVE namespace, which is `default` until someone switches. A test cluster's
# container is named sqldb-<app's local id>-<type>-<namespace name>-<namespace id>, so every job that tests the same app
# folder in the `default` namespace asks for the SAME container name, and whatever one of them does to it (a recreate, a
# teardown, a daemon swap that ends the daemon's docker children) happens to the others: the box 2 evidence of 19 Nov,
# #982 e2e console 1/4, a docker KILL (exit 137, no OOM) of `sqldb-5xcog-test-default-dbv27...` in the middle of a shard.
# With its own namespace a job's container name carries the job's own namespace name AND id, so no other job asks for it,
# and the cleanup can say exactly which containers are its own: a name that starts sqldb-<this app's local id>- AND ends
# -<this job's namespace id>. Nothing else is ever removed, so a cleanup cannot reach another job's database.
#
# The namespace belongs to the app folder (<app dir>/.encore/manifest.json "local_id"), so it is created inside the app dir
# (services/), like apps/academorix/journeys/scripts/ci/backend.sh does for the e2e rows. `start` writes the name to $GITHUB_ENV
# (ENCORE_JOB_NAMESPACE) and to <app dir>/.encore/job-namespace so `stop` finds it without the environment.
#
# Environment (optional): DOCKER (docker), ENCORE (encore), GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, GITHUB_ENV.
set -uo pipefail
cmd=${1:-}
docker=${DOCKER:-docker}
encore=${ENCORE:-encore}

safe_name() { printf '%s' "$1" | tr 'A-Z' 'a-z' | sed -E 's/[^a-z0-9-]+/-/g; s/^-+//; s/-+$//' | cut -c1-48; }

local_id_of() {
  sed -n 's/.*"local_id"[[:space:]]*:[[:space:]]*"\([a-z0-9]*\)".*/\1/p' "$1/.encore/manifest.json" 2>/dev/null | head -n1
}

namespace_id_of() { # <app dir> <name>: the ID column of `encore namespace list`
  (cd "$1" && "$encore" namespace list 2>/dev/null) | awk -v n="$2" '$1==n {print $2; exit}'
}

case "$cmd" in
  start)
    suffix=${2:?usage: own-namespace.sh start <suffix> [app dir]}
    dir=${3:-.}
    ns=$(safe_name "ci-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}-$suffix")
    if ! out=$(cd "$dir" && "$encore" namespace create "$ns" 2>&1); then
      printf '%s' "$out" | grep -qi "already exists" || { echo "::error::encore namespace create $ns failed:"; echo "$out"; exit 1; }
    fi
    if ! out=$(cd "$dir" && "$encore" namespace switch "$ns" 2>&1); then
      echo "::error::encore namespace switch $ns failed:"; echo "$out"; exit 1
    fi
    mkdir -p "$dir/.encore"; printf '%s\n' "$ns" >"$dir/.encore/job-namespace"
    [ -z "${GITHUB_ENV:-}" ] || echo "ENCORE_JOB_NAMESPACE=$ns" >>"$GITHUB_ENV"
    echo "own-namespace: this job runs in namespace $ns (id $(namespace_id_of "$dir" "$ns"), app $(local_id_of "$dir"))"
    ;;
  stop)
    dir=${2:-.}
    ns=${3:-$(cat "$dir/.encore/job-namespace" 2>/dev/null || true)}
    if [ -z "$ns" ]; then echo "own-namespace: no namespace was started by this job: nothing to remove"; exit 0; fi
    id=$(local_id_of "$dir")
    nsid=$(namespace_id_of "$dir" "$ns")
    removed=0
    if [ -n "$id" ] && [ -n "$nsid" ] && command -v "$docker" >/dev/null 2>&1; then
      while read -r cid name; do
        [ -n "$cid" ] || continue
        case "$name" in "sqldb-$id-"*"-$nsid") ;; *) continue ;; esac
        if "$docker" rm -f --volumes "$cid" >/dev/null 2>&1; then removed=$((removed + 1)); echo "own-namespace: removed $name (this job's own)"
        else echo "::warning::own-namespace: could not remove $name"; fi
      done < <("$docker" ps -a --filter "name=sqldb-$id-" --format '{{.ID}} {{.Names}}' 2>/dev/null)
    else
      echo "::warning::own-namespace: no app id, namespace id or docker: no container removed"
    fi
    (cd "$dir" && "$encore" namespace switch default >/dev/null 2>&1) || true
    (cd "$dir" && "$encore" namespace delete "$ns" </dev/null 2>&1) \
      || echo "::warning::own-namespace: could not delete namespace $ns (its containers were removed above)"
    rm -f "$dir/.encore/job-namespace"
    echo "own-namespace: namespace $ns (id ${nsid:-?}): removed $removed container(s)"
    ;;
  *) echo "usage: own-namespace.sh start <suffix> [app dir] | stop [app dir] [namespace]" >&2; exit 2 ;;
esac
exit 0
