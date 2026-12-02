#!/usr/bin/env bash
# Academorix build box: bootstrap for Ubuntu 24.04 LTS x86_64. Idempotent: run any phase again after a failure.
#
#   sudo bash bootstrap.sh system [--authorized-key-file FILE] [--infisical-project-id ID]
#        OS packages, data disk at /work, Docker, mise, gh, Infisical CLI, Claude Code, user `build`, sshd, idle-stop timer.
#        Versions: versions.env beside this file.
#   bash bootstrap.sh repo [--repo DIR]
#        clone /work/git/academorix.git (the hub the Mac pushed to, or GitHub after the payment) into DIR.
#   bash bootstrap.sh toolchain [--repo DIR]
#        node, pnpm (mise.toml), Encore CLI (pnpm-lock.yaml), pnpm store on /work. Needs the repo on the box.
#   bash bootstrap.sh install [--repo DIR]
#        `pnpm install --frozen-lockfile` with the HeroUI token from Infisical, then Playwright Chromium and its libraries.
#   bash bootstrap.sh warm [--repo DIR]
#        top up the caches a fresh lane needs (pnpm store, Docker images, Playwright browsers).
#   bash bootstrap.sh status [--repo DIR]
#        prints what is installed against what is pinned. Changes nothing.
#
# NO key, token or licence value is ever written by this script. Where one is needed it stops and says what to do.
# Secrets reach commands only through `box-secrets` (Infisical machine identity, dev environment, read only).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=versions.env
. "$here/versions.env"

phase="${1:-}"; shift || true
repo="/work/repos/academorix"
key_file=""
project_id="${INFISICAL_PROJECT_ID:-}"
while [ $# -gt 0 ]; do
  case "$1" in
    --repo) repo="$2"; shift 2 ;;
    --authorized-key-file) key_file="$2"; shift 2 ;;
    --infisical-project-id) project_id="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

say() { printf '\n== %s\n' "$*"; }
die() { printf '\nSTOP: %s\n' "$*" >&2; exit 1; }
need_root() { [ "$(id -u)" -eq 0 ] || die "run this phase with sudo."; }
need_build() { [ "$(id -un)" = build ] || die "run this phase as the user 'build' (aws ssm start-session ... then: sudo -iu build)."; }

# ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
system_phase() {
  need_root
  . /etc/os-release
  [ "${VERSION_ID:-}" = "24.04" ] || die "this box is Ubuntu 24.04 LTS (found ${PRETTY_NAME:-unknown})."
  [ "$(uname -m)" = x86_64 ] || die "this box is x86_64 on purpose (CI runs x86_64); found $(uname -m)."
  [ -f /etc/academorix-build-box/instance.env ] || die "/etc/academorix-build-box/instance.env is missing: the instance was not created by infra/ (user data writes it)."
  # shellcheck disable=SC1091
  . /etc/academorix-build-box/instance.env
  export DEBIAN_FRONTEND=noninteractive

  say "1/12 packages"
  apt-get update -y
  apt-get install -y --no-install-recommends ca-certificates curl gnupg git jq unzip xz-utils zstd build-essential \
    python3 tmux lsof htop rsync openssh-server openssh-sftp-server util-linux e2fsprogs sudo earlyoom
  dpkg-query -W -f='earlyoom ${Version}\n' earlyoom | grep -q "earlyoom ${EARLYOOM_VERSION_PREFIX}" || echo "NOTE: earlyoom is not ${EARLYOOM_VERSION_PREFIX}* (Ubuntu updated it); check VERIFY.md C."
  git config --system init.defaultBranch main
  git config --system --replace-all safe.directory '*' # the hub and clones are owned by build; root-run checks must still read them

  say "2/12 user build"
  id build >/dev/null 2>&1 || useradd --create-home --shell /bin/bash build
  printf 'build ALL=(ALL) NOPASSWD:ALL\n' > /etc/sudoers.d/90-build
  chmod 0440 /etc/sudoers.d/90-build
  visudo -cf /etc/sudoers.d/90-build >/dev/null
  if [ -n "$key_file" ]; then
    [ -f "$key_file" ] || die "authorized key file $key_file not found."
    ssh-keygen -l -f "$key_file" >/dev/null 2>&1 || die "$key_file is not a public SSH key."
    grep -q 'PRIVATE KEY' "$key_file" && die "$key_file holds a PRIVATE key. Pass the .pub file."
    install -d -m 0700 -o build -g build /home/build/.ssh
    install -m 0600 -o build -g build "$key_file" /home/build/.ssh/authorized_keys
    echo "authorized_keys set: $(ssh-keygen -l -f /home/build/.ssh/authorized_keys)"
  fi

  say "3/12 data disk at /work"
  vol="${DATA_VOLUME_ID//-/}" # vol-0abc -> vol0abc, how the NVMe serial is shown
  dev="/dev/disk/by-id/nvme-Amazon_Elastic_Block_Store_${vol}"
  for _ in $(seq 1 60); do [ -e "$dev" ] && break; sleep 2; done
  [ -e "$dev" ] || die "data disk $DATA_VOLUME_ID not found at $dev (is the volume attached? see infra/)."
  if ! blkid "$dev" >/dev/null 2>&1; then
    echo "new empty disk: creating the filesystem (this is the ONLY time; an existing filesystem is never touched)"
    mkfs.ext4 -L work -m 0 "$dev"
  fi
  grep -q 'LABEL=work' /etc/fstab || printf 'LABEL=work /work ext4 defaults,noatime,nofail 0 2\n' >> /etc/fstab
  install -d /work
  mountpoint -q /work || mount /work
  install -d -o build -g build /work/repos /work/worktrees /work/git /work/cache /work/tmp /work/docker
  chown build:build /work

  say "4/12 swap (8 GB on the root disk, a safety net only)"
  if ! swapon --show=NAME --noheadings | grep -q '^/swapfile$'; then
    [ -f /swapfile ] || { fallocate -l 8G /swapfile; chmod 600 /swapfile; mkswap /swapfile >/dev/null; }
    swapon /swapfile
  fi
  grep -q '^/swapfile ' /etc/fstab || printf '/swapfile none swap sw 0 0\n' >> /etc/fstab

  say "5/12 kernel and limits (file watchers for Vite, Turbo and Metro; open files)"
  cat > /etc/sysctl.d/90-academorix-build.conf <<'EOF'
fs.inotify.max_user_watches = 524288
fs.inotify.max_user_instances = 1024
vm.swappiness = 10
EOF
  sysctl --system >/dev/null
  install -d /etc/systemd/system.conf.d /etc/security/limits.d
  printf '[Manager]\nDefaultLimitNOFILE=1048576\n' > /etc/systemd/system.conf.d/90-academorix.conf
  printf 'build soft nofile 1048576\nbuild hard nofile 1048576\n' > /etc/security/limits.d/90-academorix.conf

  say "6/12 Docker Engine ${DOCKER_CE_VERSION} (Docker's apt repo; images and volumes live on /work/docker)"
  install -d -m 0755 /etc/apt/keyrings /etc/docker
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /tmp/docker.asc
  got="$(gpg --show-keys --with-colons /tmp/docker.asc | awk -F: '/^fpr/{print $10; exit}')"
  [ "$got" = "$DOCKER_APT_KEY_FINGERPRINT" ] || die "Docker apt key fingerprint is $got, expected $DOCKER_APT_KEY_FINGERPRINT."
  gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg /tmp/docker.asc && rm -f /tmp/docker.asc
  printf 'deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu noble stable\n' > /etc/apt/sources.list.d/docker.list
  cat > /etc/docker/daemon.json <<'EOF'
{ "data-root": "/work/docker", "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "3" } }
EOF
  apt-get update -y
  apt-get install -y "docker-ce=$DOCKER_CE_VERSION" "docker-ce-cli=$DOCKER_CE_CLI_VERSION" "containerd.io=$CONTAINERD_VERSION" \
    "docker-buildx-plugin=$DOCKER_BUILDX_VERSION" "docker-compose-plugin=$DOCKER_COMPOSE_VERSION"
  apt-mark hold docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
  usermod -aG docker build
  systemctl enable --now docker

  say "7/12 mise ${MISE_VERSION}"
  fetch_checked "https://github.com/jdx/mise/releases/download/${MISE_VERSION}/mise-${MISE_VERSION}-linux-x64.tar.gz" "$MISE_SHA256" /tmp/mise.tgz
  rm -rf /opt/mise && install -d /opt/mise && tar -xzf /tmp/mise.tgz -C /opt/mise --strip-components=1 && rm -f /tmp/mise.tgz
  ln -sf /opt/mise/bin/mise /usr/local/bin/mise
  mise --version

  say "8/12 GitHub CLI ${GH_VERSION} and Infisical CLI ${INFISICAL_VERSION}"
  fetch_checked "https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_linux_amd64.deb" "$GH_DEB_SHA256" /tmp/gh.deb
  apt-get install -y /tmp/gh.deb && rm -f /tmp/gh.deb
  fetch_checked "https://github.com/Infisical/cli/releases/download/v${INFISICAL_VERSION}/infisical_${INFISICAL_VERSION}_linux_amd64.deb" "$INFISICAL_DEB_SHA256" /tmp/infisical.deb
  apt-get install -y /tmp/infisical.deb && rm -f /tmp/infisical.deb
  gh --version | head -1
  infisical --version

  say "9/12 sshd: keys only, user build only (nothing listens to the internet: the security group has no inbound rule)"
  cat > /etc/ssh/sshd_config.d/10-academorix.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
AllowUsers build
X11Forwarding no
AllowTcpForwarding yes
MaxSessions 20
MaxStartups 20:30:60
ClientAliveInterval 60
ClientAliveCountMax 5
EOF
  install -d -m 0755 /run/sshd   # sshd -t needs it; it is only created when sshd first starts
  sshd -t
  systemctl enable ssh >/dev/null 2>&1 || true
  systemctl reload ssh || systemctl restart ssh

  say "10/12 shared settings for every session, including the non-login ones Claude's SSH connection uses"
  # /etc/environment is read by sshd's PAM stack for every session; ~/.profile and ~/.bashrc are not.
  cat > /etc/environment <<'EOF'
PATH="/home/build/.local/share/mise/shims:/home/build/.encore/bin:/home/build/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/games:/usr/local/games"
TURBO_TELEMETRY_DISABLED=1
DO_NOT_TRACK=1
INFISICAL_DOMAIN=https://eu.infisical.com
PLAYWRIGHT_BROWSERS_PATH=/work/cache/ms-playwright
PLAYWRIGHT_SKIP_BROWSER_GC=1
EOF
  install -d -m 0755 /etc/academorix-build-box
  {
    echo "# Not secret. The Infisical project is the dev-only project made for this box (PLAN.md, Security)."
    echo "INFISICAL_DOMAIN=https://eu.infisical.com"
    echo "INFISICAL_PROJECT_ID=${project_id}"
    echo "INFISICAL_ENV=dev"
    echo "INFISICAL_SECRET_PATH=/"
  } > /etc/academorix-build-box/box.conf
  chmod 0644 /etc/academorix-build-box/box.conf

  say "11/12 helpers and the stop-when-idle timer"
  for f in box-heavy box-idle-check box-secrets box-infisical-login box-worktree box-status lane box-statusline box-stopfailure box-status-line box-guard box-image-prep box-testbed-setup box-try lane-first-run; do
    install -m 0755 "$here/bin/$f" "/usr/local/bin/$f"
  done
  install -m 0644 "$here/systemd/box-idle-stop.service" /etc/systemd/system/box-idle-stop.service
  install -m 0644 "$here/systemd/box-idle-stop.timer" /etc/systemd/system/box-idle-stop.timer
  install -m 0644 "$here/systemd/box-guard.service" /etc/systemd/system/box-guard.service
  install -m 0644 "$here/systemd/box-guard.timer" /etc/systemd/system/box-guard.timer
  systemctl daemon-reload
  systemctl enable --now box-idle-stop.timer box-guard.timer
  loginctl enable-linger build   # lets build's tmux lanes run in their own memory-limited systemd scopes
  install -d -o build -g build /work/lanes /work/state/usage /work/state/cost /work/handover /work/memory/academorix /work/cache/ms-playwright
  install -d -o build -g build /work/repos/academorix /work/repos/academorix/.claude /work/repos/academorix/.claude/worktrees
  install -m 0644 -o build -g build "$here/lane-rules.md" /work/worktrees/CLAUDE.md
  install -d /opt/academorix-build-box && [ "$here" = /opt/academorix-build-box ] || install -m 0644 "$here/first-run.tsv" /opt/academorix-build-box/first-run.tsv
  printf 'EARLYOOM_ARGS="-r 60 -m 5 -s 100 --avoid (^|/)(sshd|systemd|dockerd|containerd|tmux)$ --prefer (^|/)(chrome|chromium|headless_shell|vitest|esbuild)$"\n' > /etc/default/earlyoom
  systemctl enable --now earlyoom && systemctl restart earlyoom
  install -d -o build -g build /work/git
  if [ ! -d /work/git/academorix.git ]; then
    sudo -u build git init --bare --initial-branch=main /work/git/academorix.git >/dev/null
    sudo -u build git -C /work/git/academorix.git config receive.denyDeleteCurrent ignore
  fi

  say "12/12 Claude Code ${CLAUDE_CODE_VERSION} for the user build (CLI only; auto-update off, you update on purpose)"
  sudo -u build -H bash -lc "curl -fsSL https://claude.ai/install.sh | bash -s '${CLAUDE_CODE_VERSION}'"
  install -d -o build -g build /home/build/.claude
  if [ ! -f /home/build/.claude/settings.json ]; then
    printf '{\n  "env": { "DISABLE_AUTOUPDATER": "1" }\n}\n' > /home/build/.claude/settings.json
    chown build:build /home/build/.claude/settings.json
  fi

  say "system phase done"
  cat <<EOF
Next, as the user build (aws ssm start-session ... then: sudo -iu build), in this order:
  gh auth login                       # GitHub: you sign in by hand (choose HTTPS, "Login with a web browser")
  claude                              # first start prints a login URL; open it on the Mac, paste the code back
  box-infisical-login                 # machine identity of the dev-only Infisical project (you type the secret)
  bash /opt/academorix-build-box/bootstrap.sh repo
  bash /opt/academorix-build-box/bootstrap.sh toolchain
  bash /opt/academorix-build-box/bootstrap.sh install
EOF
  [ -n "$project_id" ] || echo "NOTE: --infisical-project-id was not given; set INFISICAL_PROJECT_ID in /etc/academorix-build-box/box.conf before 'install'."
}

# download, check the SHA-256 against the pin in versions.env, refuse on mismatch
fetch_checked() { # url sha256 dest
  curl -fsSL --retry 3 -o "$3" "$1"
  echo "$2  $3" | sha256sum -c - >/dev/null || { rm -f "$3"; die "checksum mismatch for $1 (expected $2)."; }
}

# ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
repo_phase() {
  need_build
  if [ -d "$repo/.git" ]; then echo "$repo already cloned; fetching."; git -C "$repo" fetch --all --prune; return; fi
  [ -n "$(git -C /work/git/academorix.git for-each-ref --count=1 refs/heads)" ] \
    || die "the hub /work/git/academorix.git is empty. From the Mac run mac/box-push.sh push (before the GitHub payment), or clone from GitHub: gh repo clone figentra/academorix-legacy $repo (after it)."
  if [ -d "$repo" ] && [ ! -d "$repo/.git" ]; then # the documents copy made the folder first (.claude/worktrees is ignored by git): init in place
    git -C "$repo" init -q && git -C "$repo" remote add origin /work/git/academorix.git
    git -C "$repo" fetch -q origin '+refs/heads/*:refs/remotes/origin/*' '+refs/tags/*:refs/tags/*'
    git -C "$repo" checkout -q -f -B main origin/main
  else git clone /work/git/academorix.git "$repo"; fi
  echo "cloned from the hub. Branches: $(git -C "$repo" branch -r | wc -l)"
}

toolchain_phase() {
  need_build
  [ -f "$repo/mise.toml" ] || die "no repo at $repo (run: bootstrap.sh repo)."
  cd "$repo"
  say "node and pnpm from mise.toml"
  mise trust "$repo/mise.toml" >/dev/null
  mise install
  want_pm="$(jq -r .packageManager package.json)"
  mise_pnpm="$(sed -nE 's/^pnpm *= *"([^"]+)".*/\1/p' mise.toml)"
  [ "$want_pm" = "pnpm@$mise_pnpm" ] || die "package.json says $want_pm but mise.toml says pnpm $mise_pnpm (the repo's own gate asserts they match)."
  mise exec -- pnpm --version | grep -qx "$mise_pnpm" || die "pnpm on the box is not $mise_pnpm."
  mise reshim
  say "pnpm store on /work (same disk as the repos: hard links, no copies)"
  mise exec -- pnpm config set store-dir /work/cache/pnpm-store --global
  say "Encore CLI at the version of encore.dev in pnpm-lock.yaml"
  enc="$(grep -m1 -oE '^  encore\.dev@[0-9]+\.[0-9]+\.[0-9]+' pnpm-lock.yaml | cut -d@ -f2)"
  [ -n "$enc" ] || die "no encore.dev version in pnpm-lock.yaml."
  if ! "$HOME/.encore/bin/encore" version 2>/dev/null | grep -q "$enc"; then
    curl -fsSL https://encore.dev/install.sh | bash -s -- "$enc"
  fi
  "$HOME/.encore/bin/encore" version | grep -q "$enc" || die "Encore CLI is not $enc after the install."
  say "licence download caches on /work (the Pro installers rate-limit downloads; a rebuilt root disk must not re-download)"
  for d in .heroui .uniwind; do
    mkdir -p "/work/cache/${d#.}"
    [ -L "$HOME/$d" ] || { [ -e "$HOME/$d" ] && cp -a "$HOME/$d/." "/work/cache/${d#.}/" && rm -rf "${HOME:?}/$d"; ln -s "/work/cache/${d#.}" "$HOME/$d"; }
  done
  grep -q 'mise activate' "$HOME/.bashrc" 2>/dev/null || printf '\neval "$(mise activate bash)"\n' >> "$HOME/.bashrc"
  docker info >/dev/null 2>&1 || die "Docker is not usable by build yet. Log out and in (docker group), then re-run."
  say "toolchain done: node $(mise exec -- node --version), pnpm $mise_pnpm, encore $enc"
}

install_phase() {
  need_build
  [ -f "$repo/pnpm-lock.yaml" ] || die "no repo at $repo (run: bootstrap.sh repo)."
  cd "$repo"
  say "checking the HeroUI Pro token is in Infisical (names only, no value is shown)"
  if ! box-secrets --check HEROUI_AUTH_TOKEN; then
    die "HEROUI_AUTH_TOKEN is not readable from the dev-only Infisical project. Put it there yourself (OWNER-CHECKLIST.md, \"EC2 build box\", step 9), then run this phase again. Nobody else enters it."
  fi
  say "pnpm install --frozen-lockfile (the same flags as .github/actions/setup)"
  box-secrets -- mise exec -- pnpm install --frozen-lockfile --config.side-effects-cache=false
  say "Playwright Chromium and its system libraries (the same step as ci.yml)"
  pw_ver="$(node_json tests/e2e/package.json devDependencies '@playwright/test')"
  echo "Playwright $pw_ver (pinned in tests/e2e/package.json)"
  # root must not run mise (it would install a second toolchain): hand it the PATH of build's real tool directories
  tool_path="$(mise exec -- printenv PATH)"
  sudo env "PATH=$tool_path" pnpm --filter @academorix/e2e exec playwright install-deps chromium
  mise exec -- pnpm --filter @academorix/e2e exec playwright install chromium
  say "install done. Next: VERIFY.md section C."
}

node_json() { # file key sub
  python3 - "$@" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
print(d[sys.argv[2]][sys.argv[3]])
PY
}

warm_phase() { # top up the caches a fresh lane needs: pnpm store (fetch), Docker images (one Encore test), browsers. Run after install.
  need_build; [ -f "$repo/pnpm-lock.yaml" ] || die "no repo at $repo."
  cd "$repo"
  say "pnpm fetch (store top-up from pnpm-lock.yaml)"; box-secrets -- mise exec -- pnpm fetch
  say "Docker images: one small Encore test pulls what Encore needs"
  t="$(find services -name isolation.test.ts -not -path '*/node_modules/*' | head -1)"
  [ -n "$t" ] && (cd services && box-heavy -- "$HOME/.encore/bin/encore" test "${t#services/}") || echo "no isolation test found; images will be pulled on first use"
  say "browsers"; mise exec -- pnpm --filter @academorix/e2e exec playwright install chromium
  du -sh /work/cache/pnpm-store /work/cache/ms-playwright /work/docker 2>/dev/null
}

status_phase() {
  set +e
  echo "os:        $(. /etc/os-release; echo "$PRETTY_NAME") $(uname -m)"
  echo "docker:    $(docker --version 2>&1) (pinned ${DOCKER_CE_VERSION})"
  echo "mise:      $(mise --version 2>&1 | head -1) (pinned ${MISE_VERSION})"
  echo "gh:        $(gh --version 2>&1 | head -1) (pinned ${GH_VERSION})"
  echo "infisical: $(infisical --version 2>&1 | head -1) (pinned ${INFISICAL_VERSION})"
  echo "claude:    $(claude --version 2>&1 | head -1) (pinned ${CLAUDE_CODE_VERSION})"
  if [ -f "$repo/mise.toml" ]; then
    echo "node:      $(cd "$repo" && mise exec -- node --version 2>&1) (mise.toml: $(sed -nE 's/^node *= *"([^"]+)".*/\1/p' "$repo/mise.toml"))"
    echo "pnpm:      $(cd "$repo" && mise exec -- pnpm --version 2>&1) (mise.toml: $(sed -nE 's/^pnpm *= *"([^"]+)".*/\1/p' "$repo/mise.toml"))"
    echo "encore:    $("$HOME/.encore/bin/encore" version 2>&1 | head -1) (pnpm-lock.yaml: $(grep -m1 -oE '^  encore\.dev@[0-9.]+' "$repo/pnpm-lock.yaml" | cut -d@ -f2))"
  else
    echo "repo:      not at $repo yet"
  fi
  df -h /work / | sed 's/^/disk:      /'
  free -h | sed 's/^/memory:    /'
}

case "$phase" in
  system) system_phase ;;
  repo) repo_phase ;;
  toolchain) toolchain_phase ;;
  install) install_phase ;;
  warm) warm_phase ;;
  status) status_phase ;;
  *) sed -n '2,22p' "${BASH_SOURCE[0]}"; exit 2 ;;
esac
