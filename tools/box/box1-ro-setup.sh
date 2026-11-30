#!/usr/bin/env bash
# box1-ro-setup.sh — the OWNER's one step for the read-only SSH path to box 1 (ACA-2955, CTO addendum 30 Nov 2026).
# Run once on the Mac, from the repository root; safe to run again (every step checks before it changes anything):
#
#   bash tools/box/box1-ro-setup.sh            # do it
#   bash tools/box/box1-ro-setup.sh --dry-run  # print the plan, change nothing (reads box 1 over the existing ssh)
#
# 1. key      ~/.ssh/academorix_box1_ro: created if missing (ed25519, its own file, no passphrase, comment box1-ro).
#             An existing key is kept. The private key is never printed, copied or sent anywhere.
# 2. shell    tools/box/box1-ro-shell -> box 1 /home/build/bin/box1-ro-shell over the EXISTING ssh access
#             (ssh build@academorix-box1): mkdir -p ~/bin, mode 0755, replaced only when the content differs.
# 3. key line box 1 ~/.ssh/authorized_keys gets
#               restrict,command="/home/build/bin/box1-ro-shell",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 <key> box1-ro
#             appended ONLY when that exact key is not there yet; the file is backed up first
#             (authorized_keys.bak-<UTC time>) and stays mode 600. If the key is there in any other form (say,
#             without the forced command) nothing is changed and the script stops: fix that line by hand.
# 4. probes   one read through box1-ro (df -i /work) must work, and one write (touch) must be refused (exit 126).
#
# It prints what changed: created / copied / appended / unchanged, then the probe results. Existing access (the
# build key every lane writes with) is never touched. Test: tools/box/box1-ro-shell.test.mjs (fake HOME, fake ssh and
# ssh-keygen, fake box). Runbook: docs/runbooks/box.md. Written for macOS's bash 3.2.
set -euo pipefail

REMOTE=build@academorix-box1
FORCED=/home/build/bin/box1-ro-shell
KEY="$HOME/.ssh/academorix_box1_ro"
HERE="$(cd "$(dirname "$0")" && pwd)"
SHELL_SRC="$HERE/box1-ro-shell"
WRAPPER="$HERE/box1-ro"

DRY=0
case "${1:-}" in
  "") ;;
  --dry-run) DRY=1 ;;
  *) echo "usage: bash tools/box/box1-ro-setup.sh [--dry-run]" >&2; exit 2 ;;
esac

die() { echo "box1-ro-setup: $1" >&2; exit 1; }
say() { echo "box1-ro-setup: $1"; }
[ -f "$SHELL_SRC" ] || die "missing $SHELL_SRC (run from a checkout of the repository)"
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

# ---- 2. shell --------------------------------------------------------------------------------------------------
# Each box-side step is a small script sent base64-encoded on the command line of ONE ssh call over the existing
# access (any POSIX login shell decodes it; nothing is quoted by hand), with its arguments: the mode (apply | check)
# and, for step 3, the public key (base64 characters only).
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
  would-copy) say "shell: would copy tools/box/box1-ro-shell to $FORCED (mode 0755)" ;;
  *) die "unexpected answer from box 1 while copying the shell: $shell_result" ;;
esac

# ---- 3. authorized_keys line -----------------------------------------------------------------------------------
# The line is built from the same template on both sides: OPTIONS + the key + the comment box1-ro.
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
if [ -f "$ak" ] && grep -qxF -- "$line" "$ak"; then echo unchanged; exit 0; fi
if [ -f "$ak" ] && grep -qF -- " $key" "$ak"; then echo conflict; exit 0; fi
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
    unchanged) say "authorized_keys: unchanged (the box1-ro line is there)" ;;
    appended) say "authorized_keys: appended the box1-ro line (backup kept next to it, mode 600)" ;;
    would-append) say "authorized_keys: would append the box1-ro line (after a backup, mode 600)" ;;
    conflict) die "authorized_keys: the box1-ro key is there in another form; nothing changed. Make that line read: $LINE" ;;
    *) die "unexpected answer from box 1 while adding the key line: $ak_result" ;;
  esac
  say "the line: $LINE"
fi

# ---- 4. probes -------------------------------------------------------------------------------------------------
if [ "$DRY" = 1 ]; then
  say "probes: would run 'df -i /work' through box1-ro (must work) and 'touch /work/tmp/box1-ro-probe' (must be refused)"
  exit 0
fi
if "$WRAPPER" df -i /work >/dev/null; then
  say "probe read: ok (df -i /work through box1-ro)"
else
  die "probe read FAILED: 'df -i /work' through box1-ro did not work"
fi
set +e
"$WRAPPER" touch /work/tmp/box1-ro-probe 2>/dev/null
rc=$?
set -e
if [ "$rc" = 126 ]; then
  say "probe write: refused as it should be (exit 126)"
else
  die "probe write: expected a refusal (exit 126), got exit $rc"
fi
say "done"
