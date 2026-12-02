#!/usr/bin/env bash
# ACA-2112 fix 1b (Head of Engineering approved 23 Nov 2026): prepare box 1 for self-hosted CI runners WITHOUT registering any.
# Idempotent. Run as root on box 1. Registration is the owner's: sudo runner-register (hidden token paste).
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "run with sudo"; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"; . "$here/versions.env"
MAX=12; START=8; U=runner-b1; BASE=/work/runners; CACHE=/work/runner-cache
# 1. the one runner user, home on /work, in the docker group
id "$U" >/dev/null 2>&1 || useradd --system --create-home --home-dir /work/runner-home/$U --shell /bin/bash "$U"
usermod -aG docker "$U"
# 2. runner folders on /work, reached at /opt/actions-runner-N (what runner-register and the drain scripts use)
curl -fsSL --retry 3 -o /tmp/runner.tgz "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz"
echo "$RUNNER_SHA256  /tmp/runner.tgz" | sha256sum -c - >/dev/null || { rm -f /tmp/runner.tgz; echo "runner checksum mismatch"; exit 1; }
for i in $(seq 1 $MAX); do d=$BASE/actions-runner-$i; mkdir -p "$d"; [ -x "$d/config.sh" ] || tar xzf /tmp/runner.tgz -C "$d"; chown -R "$U:$U" "$d"
  [ -e /opt/actions-runner-$i ] || ln -s "$d" /opt/actions-runner-$i; done
rm -f /tmp/runner.tgz; /opt/actions-runner-1/bin/installdependencies.sh >/dev/null 2>&1 || true
# 3. node must be runnable by the runner user: /usr/local/bin/node is a link into /home/build (750). Same binary, copied.
l=/usr/local/bin/node; if [ -L "$l" ] && readlink -f "$l" | grep -q '^/home/'; then cp --remove-destination "$(readlink -f "$l")" "$l"; chmod 755 "$l"; echo "node: link replaced by a real copy ($($l --version))"; fi
sudo -u "$U" /usr/local/bin/node --version >/dev/null || { echo "runner user cannot run node"; exit 1; }
# 4. shared caches on /work (no secrets live here)
install -d -o "$U" -g "$U" $CACHE $CACHE/pnpm-store $CACHE/ms-playwright $CACHE/encore
# 5. slices: runners capped; the build user (git hub, train builder, readers, lanes) guaranteed
cat > /etc/systemd/system/ci-runners.slice <<'S'
[Unit]
Description=Self-hosted CI runners (ACA-2112, capped)
[Slice]
CPUQuota=2400%
MemoryHigh=80G
MemoryMax=88G
CPUWeight=100
IOWeight=100
S
install -d /etc/systemd/system/user-1001.slice.d
printf '[Slice]\nMemoryMin=16G\nCPUWeight=1000\nIOWeight=1000\n' > /etc/systemd/system/user-1001.slice.d/hub.conf
systemctl daemon-reload
# 6. what runner-register reads
echo $START > /etc/academorix-runner-count; echo 0 > /etc/academorix-runner-peruser; echo academorix-ci-b1 > /etc/academorix-runner-prefix
echo $U > /etc/academorix-runner-user; echo ci-runners.slice > /etc/academorix-runner-slice
install -m 0755 "$here/runner-register" /usr/local/bin/runner-register
echo "ready: $START runners prepared (max $MAX) under $BASE, slice ci-runners.slice; owner runs: sudo runner-register"
