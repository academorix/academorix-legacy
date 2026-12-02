#!/usr/bin/env bash
# Academorix CI runner machine: Ubuntu 24.04 x86_64. Idempotent. Installs Docker (pinned, same as the lane box), the GitHub Actions runner
# program (pinned, checksum-verified) into N unregistered runner folders, and `runner-register` for the OWNER to run with a one-hour
# registration token. Writes no secret and registers nothing by itself.
#   sudo bash bootstrap-runner.sh [--count 4]
#   RUNNER_PER_USER=1     one Linux user and home per runner (runner1 .. runnerN): parallel jobs never share ~/.cache, ~/setup-pnpm,
#                         ~/.encore or the Encore daemon socket (the clashes of 17 Nov). Default off keeps the single user `runner`.
#   RUNNER_NAME_PREFIX=x  the GitHub names become x-1 .. x-N (default academorix-ci); a second machine needs its own prefix,
#                         or registering would --replace the first machine's runners.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/versions.env"
count=4; [ "${1:-}" = "--count" ] && count="${2:?}"
say() { printf '\n== %s\n' "$*"; }; die() { printf '\nSTOP: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "run with sudo"
. /etc/os-release; [ "${VERSION_ID:-}" = 24.04 ] || die "Ubuntu 24.04 only"; [ "$(uname -m)" = x86_64 ] || die "x86_64 only (CI is x86_64)"
export DEBIAN_FRONTEND=noninteractive
say "1/6 packages"; apt-get update -y
apt-get install -y --no-install-recommends ca-certificates curl gnupg git jq unzip xz-utils zstd build-essential python3 sudo openssh-sftp-server
peruser="${RUNNER_PER_USER:-0}"; prefix="${RUNNER_NAME_PREFIX:-academorix-ci}"
# ONE runner user per machine is the rule (18 Nov 2026): Encore 1.58.8 has no daemon port setting, so a machine holds one
# Encore daemon, and the CI's shared daemon, test slots and locks under /tmp work only when every runner job is the same
# user (fs.protected_regular=2 refuses another user's file in /tmp). RUNNER_PER_USER=1 is kept only for a machine that
# runs no Encore job; it is refused unless RUNNER_PER_USER_FORCE=1 says so on purpose.
[ "$peruser" = 1 ] && [ "${RUNNER_PER_USER_FORCE:-0}" != 1 ] && die "RUNNER_PER_USER=1 breaks the shared Encore daemon and the /tmp locks; use one user per machine (or RUNNER_PER_USER_FORCE=1 for a machine without Encore jobs)"
# RUNNER_USER (R6, 22 Nov 2026): the ONE user every runner on this machine runs as. Default `runner`; box 2 uses `runner1`
# (its services were moved to it by runner-one-user.sh on 18 Nov). Kept in /etc/academorix-runner-user so a later run and
# runner-register use the same user without being told again.
ruser="${RUNNER_USER:-$(cat /etc/academorix-runner-user 2>/dev/null || echo runner)}"
case "$ruser" in [a-z_][a-z0-9_-]*) ;; *) die "RUNNER_USER '$ruser' is not a valid user name";; esac
users=(); if [ "$peruser" = 1 ]; then for i in $(seq 1 "$count"); do users+=("runner$i"); done; else users=("$ruser"); fi
runner_user() { if [ "$peruser" = 1 ]; then echo "runner$1"; else echo "$ruser"; fi; }
say "2/6 runner user(s) ${users[*]} (jobs run as these users; they may sudo, which the workflows need for Playwright's system libraries; the machine holds no secrets and no AWS rights)"
: > /etc/sudoers.d/90-runner
for u in "${users[@]}"; do id "$u" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$u"; printf '%s ALL=(ALL) NOPASSWD:ALL\n' "$u" >> /etc/sudoers.d/90-runner; done
chmod 0440 /etc/sudoers.d/90-runner; visudo -cf /etc/sudoers.d/90-runner >/dev/null
say "3/6 kernel limits"
printf 'fs.inotify.max_user_watches = 524288\nfs.inotify.max_user_instances = 1024\n' > /etc/sysctl.d/90-academorix-runner.conf; sysctl --system >/dev/null
# Unflushed-data caps (probe 4, 18 Nov): prepared in dirty-limits.sh, OFF until the owner says yes; then RUNNER_DIRTY_LIMITS=1.
[ "${RUNNER_DIRTY_LIMITS:-0}" = 1 ] && bash "$here/dirty-limits.sh" --apply
say "4/6 Docker ${DOCKER_CE_VERSION}"
install -d -m 0755 /etc/apt/keyrings /etc/docker
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /tmp/docker.asc
got="$(gpg --show-keys --with-colons /tmp/docker.asc | awk -F: '/^fpr/{print $10; exit}')"; [ "$got" = "$DOCKER_APT_KEY_FINGERPRINT" ] || die "Docker apt key fingerprint $got"
gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg /tmp/docker.asc; rm -f /tmp/docker.asc
printf 'deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu noble stable\n' > /etc/apt/sources.list.d/docker.list
printf '{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "3" } }\n' > /etc/docker/daemon.json
apt-get update -y
apt-get install -y "docker-ce=$DOCKER_CE_VERSION" "docker-ce-cli=$DOCKER_CE_CLI_VERSION" "containerd.io=$CONTAINERD_VERSION" "docker-buildx-plugin=$DOCKER_BUILDX_VERSION" "docker-compose-plugin=$DOCKER_COMPOSE_VERSION"
apt-mark hold docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
for u in "${users[@]}"; do usermod -aG docker "$u"; done; systemctl enable --now docker
say "5/6 GitHub Actions runner ${RUNNER_VERSION} x ${count} (unregistered)"
curl -fsSL --retry 3 -o /tmp/runner.tgz "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz"
echo "$RUNNER_SHA256  /tmp/runner.tgz" | sha256sum -c - >/dev/null || { rm -f /tmp/runner.tgz; die "runner checksum mismatch"; }
for i in $(seq 1 "$count"); do d="/opt/actions-runner-$i"; u="$(runner_user "$i")"; mkdir -p "$d"; [ -x "$d/config.sh" ] || tar xzf /tmp/runner.tgz -C "$d"; chown -R "$u:$u" "$d"; done
rm -f /tmp/runner.tgz
"/opt/actions-runner-1/bin/installdependencies.sh" >/dev/null 2>&1 || true
# A machine copied from a build box (box 2, 18 Nov 2026) had /usr/local/bin/node as a link into /home/build (mode 750): the
# runner users got "node: Permission denied" and every job failed in setup within seconds. Replace any such link with a real copy.
for t in node npm npx; do
  l="/usr/local/bin/$t"
  if [ -L "$l" ] && readlink -f "$l" | grep -q '^/home/'; then
    real="$(readlink -f "$l")"; [ "$t" = node ] && { cp --remove-destination "$real" "$l"; chmod 755 "$l"; echo "  $l was a link into a home folder: replaced by a real copy"; } || { rm -f "$l"; echo "  $l removed (a link into a home folder)"; }
  fi
done
for u in "${users[@]}"; do sudo -u "$u" /usr/local/bin/node --version >/dev/null 2>&1 || command -v node >/dev/null || echo "  WARNING: $u cannot run node; the pnpm self-installer needs it"; done
echo "$count" > /etc/academorix-runner-count; echo "$peruser" > /etc/academorix-runner-peruser; echo "$prefix" > /etc/academorix-runner-prefix
[ "$peruser" = 1 ] || echo "$ruser" > /etc/academorix-runner-user
install -m 0755 "$here/runner-register" /usr/local/bin/runner-register
say "6/6 weekly clean-up of Docker leftovers (disk guard)"
# Never `docker system prune -a`: its "until" filter reads an image's CREATION date, so it deleted the tagged
# encoredotdev/postgres image (created months ago) every Monday, and the next `encore test` had to pull it inside
# Encore's 15-second cluster start (18 Nov 2026). Only stopped containers older than 3 days and dangling (untagged)
# image layers go; a tagged image is never removed by this timer.
cat > /etc/systemd/system/runner-clean.service <<'UNIT'
[Unit]
Description=Remove stopped Docker containers older than 1 day, dangling image layers and unused volumes (never tagged images)
[Service]
Type=oneshot
ExecStart=/usr/bin/docker container prune -f --filter until=24h
ExecStart=/usr/bin/docker image prune -f
ExecStart=/usr/bin/docker volume prune -f
UNIT
printf '[Unit]\nDescription=Weekly runner clean-up\n[Timer]\nOnCalendar=weekly\nPersistent=true\n[Install]\nWantedBy=timers.target\n' > /etc/systemd/system/runner-clean.timer
systemctl daemon-reload; systemctl enable --now runner-clean.timer
echo; echo "runner machine ready, $count runner folders, NOT registered. Next (owner): runner-register"
