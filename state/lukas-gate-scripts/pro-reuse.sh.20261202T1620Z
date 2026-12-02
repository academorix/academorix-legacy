#!/usr/bin/env bash
# pro-reuse.sh <worktree>: HeroUI Pro builds its files in a postinstall that needs the owner's licence token, which
# the box never holds. Reuse the already-built package of the SAME version from another box 1 worktree (files only,
# never a token), exactly as landing-nightly-build.sh does. KS box (2 Dec): /work/repos/academorix (token install by
# box-secrets) is also a source. Guarded: both ends must be @heroui-pro/react package dirs.
set -u
W=${1:?worktree}; cd "$W" || exit 2
pro_ok() { node -e 'const p=require(process.argv[1]+"/package.json");process.exit(p.exports&&p.exports["./css"]?0:1)' "$1" 2>/dev/null; }
targets=$(for a in apps/*/*/node_modules/@heroui-pro/react apps/*/node_modules/@heroui-pro/react; do [ -e "$a" ] && readlink -f "$a"; done | sort -u)
[ -n "$targets" ] || { echo "pro-reuse: no @heroui-pro/react in $W"; exit 0; }
for P in $targets; do
  pro_ok "$P" && { echo "pro-reuse: already built $P"; continue; }
  ver=$(node -p 'require(process.argv[1]+"/package.json").version' "$P")
  src=""
  for c in /work/worktrees/*/apps/academorix/*/node_modules/@heroui-pro/react /work/worktrees/*/apps/*/node_modules/@heroui-pro/react /work/repos/academorix/apps/academorix/*/node_modules/@heroui-pro/react /work/repos/academorix/apps/*/node_modules/@heroui-pro/react; do
    [ -e "$c" ] || continue; c=$(readlink -f "$c"); [ "$c" = "$P" ] && continue
    pro_ok "$c" && [ "$(node -p 'require(process.argv[1]+"/package.json").version' "$c")" = "$ver" ] && { src=$c; break; }
  done
  [ -n "$src" ] || { echo "pro-reuse: no built @heroui-pro/react $ver on box 1"; exit 4; }
  case "$src" in */node_modules/@heroui-pro/react) ;; *) echo "refusing source $src"; exit 4;; esac
  case "$P" in */node_modules/@heroui-pro/react) ;; *) echo "refusing target $P"; exit 4;; esac
  [ -f "$src/package.json" ] && [ "$src" != "/" ] && [ "$P" != "/" ] || { echo "refusing: bad source/target"; exit 4; }
  tar -C "$src" --exclude=./node_modules -cf - . | tar -C "$P" -xf -
  pro_ok "$P" || { echo "pro-reuse: copy still has no ./css export"; exit 4; }
  echo "pro-reuse: heroui-pro $ver reused into $P from $src"
done
