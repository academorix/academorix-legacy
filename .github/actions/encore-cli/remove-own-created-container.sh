#!/usr/bin/env bash
# Remove THIS job's own never-started Encore SQL container, and only that: before the test starts and before any retry.
#
#   remove-own-created-container.sh [app dir]      (default: the current directory, the services folder)
#
# Encore v1.58.8 gives the whole start of a test cluster 15 s (cli/daemon/sqldb/docker/docker.go: context.WithTimeout
# 15 s, and the docker command run with exec.CommandContext). When it runs out the docker command is killed ("signal:
# killed") and the container stays in state Created; Encore does not recover it: the next start asks for the SAME name
# and gets "Conflict. The container name ... is already in use" (train 5, ci-3). The name is
# sqldb-<local id>-test-default-<namespace id>, and the local id is the app's own, written to <app dir>/.encore/manifest.json
# ("local_id"). So only containers whose name starts with sqldb-<this app's local id>- and whose state is `created` are
# removed: never another job's (another folder has another id) and never one that is running or stopped. A container
# that was never started holds no data. This is not a cure for the 15 s (that is being measured); it lets the retry
# start instead of failing on its own leftover.
#
# Environment (optional): DOCKER (docker). Exits 0 always; prints what it did.
set -uo pipefail
dir=${1:-.}
docker=${DOCKER:-docker}
manifest="$dir/.encore/manifest.json"
if [ ! -f "$manifest" ]; then
  echo "remove-own-created-container: no $manifest yet (no local app id): nothing of this job's own to remove"
  exit 0
fi
id=$(sed -n 's/.*"local_id"[[:space:]]*:[[:space:]]*"\([a-z0-9]*\)".*/\1/p' "$manifest" | head -n1)
if [ -z "$id" ]; then
  echo "remove-own-created-container: no local_id in $manifest: nothing removed"
  exit 0
fi
command -v "$docker" >/dev/null 2>&1 || { echo "::warning::remove-own-created-container: docker is missing: nothing removed"; exit 0; }
removed=0
while read -r cid name; do
  [ -n "$cid" ] || continue
  case "$name" in "sqldb-$id-"*) ;; *) continue ;; esac
  [ "$("$docker" inspect -f '{{.State.Status}}' "$cid" 2>/dev/null)" = created ] || continue
  if "$docker" rm -f "$cid" >/dev/null 2>&1; then
    removed=$((removed + 1))
    echo "remove-own-created-container: removed $name (this app's own, never started)"
  else
    echo "::warning::remove-own-created-container: could not remove $name"
  fi
done < <("$docker" ps -a --filter status=created --filter "name=sqldb-$id-" --format '{{.ID}} {{.Names}}' 2>/dev/null)
echo "remove-own-created-container: app $id: removed $removed never-started container(s)"
exit 0
