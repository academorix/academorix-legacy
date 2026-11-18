#!/usr/bin/env bash
# Install the Encore CLI ONCE PER MACHINE, outside the job's temp folder, and hand it to the later steps.
#
#   install-encore.sh <version>      environment (optional): ENCORE_CI_INSTALL_ROOT (default $HOME/.encore-ci),
#                                    ENCORE_CI_INSTALLER (the command that installs into $ENCORE_INSTALL; default: the
#                                    official install.sh with retries), GITHUB_ENV, GITHUB_PATH
#
# Why: the shared daemon outlives the job that started it, and the daemon reads its install root at run time. Installed under
# runner.temp, the install was emptied with the job ("could not determine Encore install root", env.go:25: train 7 daemons
# 1045715 and 1055240 died 6 s and 2 s after their starting job ended). The install is now <root>/<version>/ in the user's home
# (a folder per pinned version, outside _work/_temp): a job reuses it and only verifies the version; the first job installs it
# under a machine lock into a temporary folder and renames it into place, so two jobs never read a half-written install and
# never truncate each other's download ("gzip: unexpected end of file", PR 906). A different pinned version is a different
# folder: the old one stays (a daemon of the old version may still run from it).
set -uo pipefail
version=${1:?encore version}
root=${ENCORE_CI_INSTALL_ROOT:-$HOME/.encore-ci}
dest="$root/$version"
here=$(cd "$(dirname "$0")" && pwd)
installer=${ENCORE_CI_INSTALLER:-'curl -fsSL --retry 5 --retry-all-errors --max-time 120 https://encore.dev/install.sh | bash -s -- "$ENCORE_CI_VERSION"'}
mkdir -p "$root" 2>/dev/null || { echo "::error::install-encore: cannot create $root"; exit 1; }

verified() { # <dir>: its encore binary reports the pinned version
  [ -x "$1/bin/encore" ] && "$1/bin/encore" version 2>/dev/null | grep -qF "$version"
}

state=reused
if ! verified "$dest"; then
  state=installed
  install_locked() {
    # with the lock held: another job may have installed it while we waited
    if verified "$dest"; then echo reused >"$STATE_FILE"; return 0; fi
    tmp=$(mktemp -d "$root/.tmp-$version.XXXXXX") || return 1
    if ENCORE_INSTALL="$tmp" ENCORE_CI_VERSION="$version" bash -c "$installer" && verified "$tmp"; then
      rm -rf "$dest"            # a broken or wrong-version folder left under the same name
      mv -T "$tmp" "$dest" || { rm -rf "$tmp"; return 1; }
      echo installed >"$STATE_FILE"
    else
      rm -rf "$tmp"; return 1
    fi
  }
  STATE_FILE="$root/.state.$$"
  export -f verified install_locked 2>/dev/null
  export version dest root installer STATE_FILE
  if ! bash "$here/with-lock.sh" "$root/.install.lock" 900 bash -c 'install_locked'; then
    echo "::error::install-encore: Encore $version could not be installed into $dest"
    rm -f "$STATE_FILE"
    exit 1
  fi
  [ -f "$STATE_FILE" ] && state=$(cat "$STATE_FILE"); rm -f "$STATE_FILE"
fi
verified "$dest" || { echo "::error::install-encore: $dest does not report Encore $version"; exit 1; }
echo "install-encore: Encore $version $state at $dest (outside the job's temp folder)"
[ -n "${GITHUB_ENV:-}" ] && echo "ENCORE_INSTALL=$dest" >>"$GITHUB_ENV"
[ -n "${GITHUB_PATH:-}" ] && echo "$dest/bin" >>"$GITHUB_PATH"
exit 0
