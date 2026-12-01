#!/usr/bin/env bash
# box1-ro-setup.sh — the OWNER's one step for the read-only SSH path to box 1 (ACA-2955; r2 1 Dec 2026: OpenSSH on
# its own port). Run on the Mac, from the repository root, AFTER Lukas has applied the sshd drop-in
# (apps/academorix/docs/src/internal/runbooks/box.md, "The sshd drop-in"); safe to run again (every step checks before it changes anything):
#
#   bash packages/academorix/cli/src/core/scripts/box/box1-ro-setup.sh            # do it
#   bash packages/academorix/cli/src/core/scripts/box/box1-ro-setup.sh --dry-run  # print the plan, change nothing (reads box 1 over the existing ssh)
#
# 1. key      ~/.ssh/academorix_box1_ro: created if missing (ed25519, its own file, no passphrase, comment box1-ro).
#             An existing key is kept. The private key is never printed, copied or sent anywhere.
# 2. port     box 1's OpenSSH on port 2222 (BOX1_RO_PORT), host academorix-box1 (BOX1_RO_HOST). ssh-keyscan reads
#             its banner: it must say OpenSSH; a Tailscale banner is a hard stop (Tailscale SSH ignores
#             authorized_keys and the forced command, so nothing would be read-only). The ed25519 host key it
#             offers must equal box 1's own /etc/ssh/ssh_host_ed25519_key.pub (read over the existing access); it
#             is then pinned in ~/.ssh/known_hosts_box1_ro (the wrapper's only known_hosts) and its fingerprint is
#             printed. A different key already pinned there is a hard stop.
# 3. shell    packages/academorix/cli/src/core/scripts/box/box1-ro-shell -> box 1 /home/build/bin/box1-ro-shell over the EXISTING ssh access
#             (ssh build@academorix-box1): mkdir -p ~/bin, mode 0755, replaced only when the content differs.
# 4. key line box 1 ~/.ssh/authorized_keys gets
#               restrict,command="/home/build/bin/box1-ro-shell",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 <key> box1-ro
#             appended ONLY when that exact key is not there yet; the file is backed up first
#             (authorized_keys.bak-<UTC time>) and stays mode 600. If the key is there in any other form (say,
#             without the forced command) or on more than one line, nothing is changed and the script stops.
# 5. probes   through packages/academorix/cli/src/core/scripts/box/box1-ro (same port and options): one read (df -i /work) must work, and a write
#             (touch) and a command off the allow-list (whoami) must both be refused with exit 126. A probe that
#             is not refused fails the setup: box1-ro is then NOT read-only.
#
# It prints what changed: created / copied / appended / pinned / unchanged, then the probe results. Existing access
# (the build key every lane writes with, Tailscale SSH on port 22) is never touched. Test:
# packages/academorix/cli/__tests__/box/box1-ro-shell.test.mjs (fake HOME, fake ssh / ssh-keygen / ssh-keyscan, fake box). Runbook:
# apps/academorix/docs/src/internal/runbooks/box.md. Written for macOS's bash 3.2.
set -euo pipefail

REMOTE=build@academorix-box1
FORCED=/home/build/bin/box1-ro-shell
KEY="$HOME/.ssh/academorix_box1_ro"
KNOWN="$HOME/.ssh/known_hosts_box1_ro"
HOSTKEY_PUB=/etc/ssh/ssh_host_ed25519_key.pub
PORT="${BOX1_RO_PORT:-2222}"
HOST="${BOX1_RO_HOST:-academorix-box1}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SHELL_SRC="$HERE/box1-ro-shell"
WRAPPER="$HERE/box1-ro"

DRY=0
case "${1:-}" in
  "") ;;
  --dry-run) DRY=1 ;;
  *) echo "usage: bash packages/academorix/cli/src/core/scripts/box/box1-ro-setup.sh [--dry-run]" >&2; exit 2 ;;
esac

die() { echo "box1-ro-setup: $1" >&2; exit 1; }
say() { echo "box1-ro-setup: $1"; }
[ -f "$SHELL_SRC" ] || die "missing $SHELL_SRC (run from a checkout of the repository)"
case "$PORT" in '' | *[!0-9]*) die "BOX1_RO_PORT must be a port number, got '$PORT'" ;; esac
case "$HOST" in '' | -* | *[!A-Za-z0-9.:-]*) die "BOX1_RO_HOST must be a host name or IP address, got '$HOST'" ;; esac
[ "$DRY" = 1 ] && say "dry run: nothing is changed"

# ---- 1. key ----------------------------------------------------------------------------------------------------
if [ -f "$KEY" ] && [ -f "$KEY.pub" ]; then
  say "key: unchanged ($KEY)"
elif [ -f "$KEY.pub" ]; then
  die "$KEY.pub exists without $KEY: move it away, then run this again"
elif [ -f "$KEY" ]; then
  if [ "$DRY" = 1 ]; then
    say "key: would write the missing $KEY.pub from $KEY"
  else
    ssh-keygen -y -f "$KEY" >"$KEY.pub.tmp" && mv "$KEY.pub.tmp" "$KEY.pub"
    say "key: unchanged ($KEY); created its missing $KEY.pub"
  fi
else
  if [ "$DRY" = 1 ]; then
    say "key: would create $KEY (ed25519, no passphrase, comment box1-ro)"
  else
    mkdir -p "$HOME/.ssh"
    chmod 700 "$HOME/.ssh"
    ssh-keygen -q -t ed25519 -N "" -C box1-ro -f "$KEY" </dev/null >/dev/null
    say "key: created $KEY"
  fi
fi

PUB=""
if [ -f "$KEY.pub" ]; then
  read -r ktype kb64 _rest <"$KEY.pub" || true
  [ "${ktype:-}" = ssh-ed25519 ] || die "$KEY.pub is not an ssh-ed25519 key"
  case "${kb64:-}" in '' | *[!A-Za-z0-9+/=]*) die "$KEY.pub has no readable key" ;; esac
  PUB="$kb64"
fi

# ---- 2. port: OpenSSH, not Tailscale; pin its host key -----------------------------------------------------------
# ssh-keyscan prints the server's banner as a comment ("# host:port SSH-2.0-...") next to the key line
# ("[host]:port ssh-ed25519 AAAA..."). Nothing on box 1 changes before this check passes.
NO_SSHD="Lukas applies the sshd drop-in in apps/academorix/docs/src/internal/runbooks/box.md first (OpenSSH on box 1's tailnet IP, port $PORT); then run this again"
scan="$(ssh-keyscan -4 -T 10 -t ed25519 -p "$PORT" "$HOST" 2>&1 || true)"
banners="$(printf '%s\n' "$scan" | awk '/^# / { print }')"
case "$(printf '%s' "$banners" | tr '[:upper:]' '[:lower:]')" in
  *tailscale*)
    die "port $PORT on $HOST answers as Tailscale SSH ($banners). Tailscale SSH ignores authorized_keys and the forced command, so box1-ro would NOT be read-only. Refusing to finish. $NO_SSHD"
    ;;
esac
banner="$(printf '%s\n' "$banners" | awk '$3 ~ /^SSH-/ && b == "" { sub(/^# [^ ]* /, ""); b = $0 } END { print b }')"
[ -n "$banner" ] || die "nothing answered as SSH on $HOST port $PORT. $NO_SSHD"
case "$banner" in
  SSH-2.0-OpenSSH_*) say "port: $HOST:$PORT is OpenSSH ($banner)" ;;
  *) die "port $PORT on $HOST is not OpenSSH (banner: $banner). Refusing to finish. $NO_SSHD" ;;
esac
keyline="$(printf '%s\n' "$scan" | awk '/^[^# \t][^ \t]* ssh-ed25519 [A-Za-z0-9+\/=]+$/ && k == "" { k = $0 } END { print k }')"
[ -n "$keyline" ] || die "port $PORT on $HOST offered no ed25519 host key"
offered="$(printf '%s\n' "$keyline" | awk '{ print $3 }')"
own="$(ssh -o BatchMode=yes "$REMOTE" cat "$HOSTKEY_PUB")" ||
  die "could not read box 1's host key over the existing ssh ($REMOTE)"
own="$(printf '%s\n' "$own" | awk '$1 == "ssh-ed25519" && o == "" { o = $2 } END { print o }')"
case "$own" in '' | *[!A-Za-z0-9+/=]*) die "box 1's $HOSTKEY_PUB has no readable ed25519 key" ;; esac
[ "$offered" = "$own" ] ||
  die "the host key on $HOST port $PORT is not box 1's own ed25519 host key ($HOSTKEY_PUB). Something else answers there; nothing is pinned."
fingerprint="$(printf '%s\n' "$keyline" | ssh-keygen -l -f -)" || die "ssh-keygen could not fingerprint the host key"
if [ -f "$KNOWN" ]; then
  if [ "$(cat "$KNOWN")" = "$keyline" ]; then
    say "known_hosts: unchanged ($KNOWN)"
  else
    die "$KNOWN pins another host key than box 1 now offers on port $PORT. If box 1's host key really changed (rebuilt box), move that file away and run this again."
  fi
elif [ "$DRY" = 1 ]; then
  say "known_hosts: would pin $KNOWN"
else
  mkdir -p "$HOME/.ssh"
  chmod 700 "$HOME/.ssh"
  (umask 077 && printf '%s\n' "$keyline" >"$KNOWN.tmp") && mv "$KNOWN.tmp" "$KNOWN"
  say "known_hosts: pinned $KNOWN"
fi
say "host key fingerprint (box 1's own ed25519 key): $fingerprint"

# ---- 3. shell --------------------------------------------------------------------------------------------------
# Each box-side step is a small script sent base64-encoded on the command line of ONE ssh call over the existing
# access (any POSIX login shell decodes it; nothing is quoted by hand), with its arguments: the mode (apply | check)
# and, for step 4, the public key (base64 characters only).
remote() {
  local script_b64
  script_b64="$(printf '%s' "$1" | base64 | tr -d '\n')"
  shift
  ssh -o BatchMode=yes "$REMOTE" "bash -c \"\$(echo $script_b64 | base64 -d)\" box1-ro-setup $*"
}
mode=apply
[ "$DRY" = 1 ] && mode=check

# The new content arrives on stdin. check compares only; apply writes it to a temp file in ~/bin and renames it over
# ~/bin/box1-ro-shell only when the content differs (and fixes the mode when only that is off).
shell_script_text() {
  cat <<'EOF'
set -eu
mode="$1"
dst="$HOME/bin/box1-ro-shell"
if [ "$mode" = check ]; then
  if [ -f "$dst" ] && cmp -s - "$dst"; then echo unchanged; else echo would-copy; fi
  exit 0
fi
mkdir -p "$HOME/bin"
new="$(mktemp "$HOME/bin/.box1-ro-shell.XXXXXX")"
trap 'rm -f "$new"' EXIT
cat >"$new"
if [ -f "$dst" ] && cmp -s "$new" "$dst"; then
  if [ "$(stat -c %a "$dst")" != 755 ]; then chmod 0755 "$dst"; echo mode-fixed; else echo unchanged; fi
  exit 0
fi
chmod 0755 "$new"
mv -f "$new" "$dst"
echo copied
EOF
}
shell_result="$(remote "$(shell_script_text)" "$mode" <"$SHELL_SRC")" ||
  die "could not reach box 1 over the existing ssh ($REMOTE)"
case "$shell_result" in
  unchanged) say "shell: unchanged ($FORCED)" ;;
  mode-fixed) say "shell: unchanged content, mode set to 0755 ($FORCED)" ;;
  copied) say "shell: copied to $FORCED (mode 0755)" ;;
  would-copy) say "shell: would copy packages/academorix/cli/src/core/scripts/box/box1-ro-shell to $FORCED (mode 0755)" ;;
  *) die "unexpected answer from box 1 while copying the shell: $shell_result" ;;
esac

# ---- 4. authorized_keys line -----------------------------------------------------------------------------------
# The line is built from the same template on both sides: OPTIONS + the key + the comment box1-ro. Exactly ONE line
# may carry the box1-ro key. Under Tailscale SSH (port 22) this line is inert; sshd on the box1-ro port enforces it.
OPTIONS="restrict,command=\"$FORCED\",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding"
if [ -z "$PUB" ]; then
  say "authorized_keys: would append the box1-ro line for the new key ($OPTIONS ssh-ed25519 <new key> box1-ro)"
else
  LINE="$OPTIONS ssh-ed25519 $PUB box1-ro"
  ak_script_text() {
    cat <<'EOF'
set -eu
mode="$1"
key="$2"
line="restrict,command=\"/home/build/bin/box1-ro-shell\",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 $key box1-ro"
ak="$HOME/.ssh/authorized_keys"
n=0
if [ -f "$ak" ]; then n="$(grep -cF -- " $key" "$ak" || true)"; fi
if [ "$n" -gt 1 ]; then echo duplicate; exit 0; fi
if [ -f "$ak" ] && grep -qxF -- "$line" "$ak"; then echo unchanged; exit 0; fi
if [ "$n" -gt 0 ]; then echo conflict; exit 0; fi
if [ "$mode" = check ]; then echo would-append; exit 0; fi
mkdir -p "$HOME/.ssh"
chmod 700 "$HOME/.ssh"
if [ -f "$ak" ]; then
  cp -p "$ak" "$ak.bak-$(date -u +%Y%m%dT%H%M%SZ)"
  if [ -s "$ak" ] && [ -n "$(tail -c 1 "$ak")" ]; then printf '\n' >>"$ak"; fi
fi
printf '%s\n' "$line" >>"$ak"
chmod 600 "$ak"
echo appended
EOF
  }
  ak_result="$(remote "$(ak_script_text)" "$mode" "$PUB" </dev/null)" ||
    die "could not reach box 1 over the existing ssh ($REMOTE)"
  case "$ak_result" in
    unchanged) say "authorized_keys: unchanged (the box1-ro line is there, once)" ;;
    appended) say "authorized_keys: appended the box1-ro line (backup kept next to it, mode 600)" ;;
    would-append) say "authorized_keys: would append the box1-ro line (after a backup, mode 600)" ;;
    conflict) die "authorized_keys: the box1-ro key is there in another form; nothing changed. Make that line read: $LINE" ;;
    duplicate) die "authorized_keys: the box1-ro key is on more than one line; nothing changed. Keep only ONE line: $LINE" ;;
    *) die "unexpected answer from box 1 while adding the key line: $ak_result" ;;
  esac
  say "the line: $LINE"
fi

# ---- 5. probes: the HARD GATE --------------------------------------------------------------------------------------
if [ "$DRY" = 1 ]; then
  say "probes: would run 'df -i /work' through box1-ro on port $PORT (must work), then 'touch /work/tmp/box1-ro-probe' and 'whoami' (each must be refused with exit 126)"
  exit 0
fi
if BOX1_RO_PORT="$PORT" BOX1_RO_HOST="$HOST" "$WRAPPER" df -i /work >/dev/null; then
  say "probe read: ok (df -i /work through box1-ro on port $PORT)"
else
  die "probe read FAILED: 'df -i /work' through box1-ro on port $PORT did not work"
fi
for probe in "touch /work/tmp/box1-ro-probe" whoami; do
  set +e
  # shellcheck disable=SC2086 # the probe is split into its words on purpose
  BOX1_RO_PORT="$PORT" BOX1_RO_HOST="$HOST" "$WRAPPER" $probe >/dev/null 2>&1
  rc=$?
  set -e
  if [ "$rc" = 126 ]; then
    say "probe refused: '$probe' refused as it should be (exit 126)"
  else
    die "probe FAILED: '$probe' through box1-ro was not refused (exit $rc, expected 126). box1-ro is NOT read-only on $HOST port $PORT: no lane may use it. Check that sshd on that port runs the forced command (apps/academorix/docs/src/internal/runbooks/box.md)."
  fi
done
say "done"
