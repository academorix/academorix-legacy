#!/usr/bin/env bash
# Install (or refresh) the GitHub Actions runner on one ci-box. Runs ON the box as ubuntu.
# The registration token arrives on STDIN only — never as an argument, file or log line:
#
#   h=$(ci-box -b N ip); scp -i ~/.ssh/academorix-ci.pem tools/ci/runner-setup.sh ubuntu@$h:
#   gh api -X POST repos/figentra/academorix/actions/runners/registration-token --jq .token \
#     | ssh -i ~/.ssh/academorix-ci.pem ubuntu@$h 'bash runner-setup.sh academorix-box-N 2.338.0'
#
# Every runner job takes the box-wide ci-box lock (/tmp/ci-exclusive, exclusive.sh) in its
# job-started hook and drops it in its job-completed hook, so a runner job and a `ci-box run` job
# never share a box. Jobs see ~/.ci-env (HeroUI / Uniwind tokens) through the service's
# EnvironmentFile and the Encore CLI in ~/.encore/bin. docs/runbooks/self-hosted-runner.md.
set -euo pipefail
name="${1:?runner name}" ver="${2:?runner version}"
IFS= read -r token
[ -n "$token" ] || { echo "no registration token on stdin" >&2; exit 1; }
dir=$HOME/actions-runner
mkdir -p "$dir/hooks"
cd "$dir"
command -v jq >/dev/null || sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq jq >/dev/null
if [ ! -x ./config.sh ]; then
  curl -fsSL -o r.tgz "https://github.com/actions/runner/releases/download/v$ver/actions-runner-linux-x64-$ver.tar.gz"
  tar xzf r.tgz && rm r.tgz
fi

# The lock is held under the job's Runner.Worker pid: exclusive.sh treats a dead pid as stale, so a
# crashed job frees the box by itself.
cat >hooks/lock.sh <<'EOF'
#!/bin/sh
DIR=/tmp/ci-exclusive
p=$$
while [ "$p" -gt 1 ] && [ "$(ps -o comm= -p "$p")" != Runner.Worker ]; do p=$(ps -o ppid= -p "$p" | tr -d ' '); done
[ "$p" -gt 1 ] || p=$PPID
if [ "$1" = release ]; then
  [ "$(cat $DIR/pid 2>/dev/null)" = "$p" ] && rm -rf $DIR
  exit 0
fi
while :; do
  if mkdir $DIR 2>/dev/null; then
    echo "$p" >$DIR/pid
    echo "gh-runner $GITHUB_WORKFLOW/$GITHUB_JOB run $GITHUB_RUN_ID (since $(date '+%H:%M'))" >$DIR/who
    exit 0
  fi
  pid=$(cat $DIR/pid 2>/dev/null)
  if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then rm -rf $DIR; continue; fi
  echo "waiting for the box lock: $(cat $DIR/who 2>/dev/null)"
  sleep 30
done
EOF
printf '#!/bin/sh\nexec sh %s/hooks/lock.sh take\n' "$dir" >hooks/started.sh
printf '#!/bin/sh\nexec sh %s/hooks/lock.sh release\n' "$dir" >hooks/completed.sh
chmod 755 hooks/*.sh

# Re-run: drop the old local registration; --replace takes over the runner of the same name.
if [ -f .runner ]; then sudo ./svc.sh stop >/dev/null 2>&1 || true; sudo ./svc.sh uninstall >/dev/null 2>&1 || true; rm -f .runner .credentials .credentials_rsaparams .service; fi
./config.sh --unattended --replace --url https://github.com/figentra/academorix --token "$token" \
  --name "$name" --labels academorix-box --work _work
unset token

cat >.env <<EOF
ACTIONS_RUNNER_HOOK_JOB_STARTED=$dir/hooks/started.sh
ACTIONS_RUNNER_HOOK_JOB_COMPLETED=$dir/hooks/completed.sh
EOF
echo "$HOME/.encore/bin:$HOME/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" >.path

sudo ./svc.sh install ubuntu >/dev/null
unit=$(cat .service)
sudo mkdir -p "/etc/systemd/system/$unit.d"
# OOMPolicy=continue: an OOM-killed build must fail its job, not stop the whole runner service.
printf '[Service]\nEnvironmentFile=-%s/.ci-env\nOOMPolicy=continue\nRestart=always\nRestartSec=15\n' "$HOME" \
  | sudo tee "/etc/systemd/system/$unit.d/ci-env.conf" >/dev/null
# 8 GB swap: 16 GB RAM alone OOM-kills a parallel web build.
[ -f /swapfile ] || { sudo fallocate -l 8G /swapfile && sudo chmod 600 /swapfile && sudo mkswap -q /swapfile \
  && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null; }
swapon --show | grep -q /swapfile || sudo swapon /swapfile
sudo systemctl daemon-reload
sudo ./svc.sh start >/dev/null
systemctl is-active "$unit"
