#!/usr/bin/env bash
# Box 1 half of the nightly landing e2e (CTO 29 Nov, option b; WB paths 2 Dec: apps/web -> apps/academorix/landing). Builds apps/academorix/landing at hub development in its own
# worktree, scans the BUILD OUTPUT with gitleaks, and packs only that output (no node_modules, no sources, no .env)
# for box 2 to serve. Usage: landing-nightly-build.sh  -> prints "<sha> <tar path> <sha256>" on the last line.
set -euo pipefail
G=/work/git/academorix.git
W=/work/worktrees/landing-nightly
OUT=/work/tmp/landing-nightly-out           # fixed folder, emptied every night
sha=$(git -C $G rev-parse refs/heads/development)
if [ ! -d "$W" ]; then git -C $G worktree add -q --detach "$W" "$sha"; fi
git -C "$W" checkout -q --force --detach "$sha"
cd "$W"
export NEXT_TELEMETRY_DISABLED=1 SANITY_DISABLED=1 RESEND_API_KEY= NEXT_PUBLIC_CONSOLE_URL=http://localhost:4200 NEXT_DIST_DIR=.next-nightly
# SOURCE scan first (CTO 30 Nov; narrowed 2 Dec to the lockfile closure): the landing and the packages it builds from, exported at $sha (tracked files
# only, no node_modules). Every finding blocks the night before anything is built. Redacted; rule/file only.
rm -rf "$OUT"; mkdir -p "$OUT/src"
# Narrowed (CTO 2 Dec): only what the landing builds from, i.e. its workspace dependency closure from the lockfile
# importers at $sha, with test files excluded (test fixtures are not shipped code).
mapfile -t SRC < <(git -C $G show "$sha:pnpm-lock.yaml" | python3 /work/tmp/landing-closure.py apps/academorix/landing)
[ "${#SRC[@]}" -gt 1 ] || { echo "landing dependency closure is empty at $sha; build stopped" >&2; exit 5; }
echo "source scan: ${#SRC[@]} workspace folders (landing closure), test files excluded" >&2
git -C $G archive "$sha" -- "${SRC[@]}" .gitleaks.toml .gitleaksignore \
  ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/*.test.*' ':(exclude,glob)**/*.spec.*' | tar -C "$OUT/src" -xf -
mise x gitleaks@8.30.1 -- gitleaks dir "$OUT/src" --config "$OUT/src/.gitleaks.toml" --gitleaks-ignore-path "$OUT/src/.gitleaksignore" --no-banner --redact --exit-code 0 --report-format json \
  --report-path "$OUT/gitleaks-src.json" >"$OUT/gitleaks-src.log" 2>&1
python3 /work/tmp/landing-gl-filter.py --mode source "$OUT/gitleaks-src.json" "$OUT/src" /work/tmp/landing-gl-allow.json >&2 \
  || { echo "GITLEAKS FINDING in the landing SOURCE at $sha; build stopped (redacted report $OUT/gitleaks-src.json)" >&2; exit 3; }
nice -n 10 mise x -- pnpm install --frozen-lockfile --reporter=silent
# HeroUI Pro builds its files in a postinstall that needs the owner's licence token, which this script never
# holds. Reuse the already-built package of the SAME version from another box 1 worktree (files only, no token).
P=$(readlink -f apps/academorix/landing/node_modules/@heroui-pro/react)
pro_ok() { node -e 'const p=require(process.argv[1]+"/package.json");process.exit(p.exports&&p.exports["./css"]?0:1)' "$1"; }
if ! pro_ok "$P"; then
  ver=$(node -p 'require(process.argv[1]+"/package.json").version' "$P")
  src=""
  for c in /work/worktrees/*/apps/academorix/landing/node_modules/@heroui-pro/react /work/worktrees/*/apps/web/node_modules/@heroui-pro/react; do
    c=$(readlink -f "$c"); [ "$c" = "$P" ] && continue
    pro_ok "$c" && [ "$(node -p 'require(process.argv[1]+"/package.json").version' "$c")" = "$ver" ] && { src=$c; break; }
  done
  [ -n "$src" ] || { echo "no built @heroui-pro/react $ver on box 1 to reuse" >&2; exit 4; }
  # Hard guard (29 Nov: a copy of "/" into a package dir filled box 1's root disk): both ends must be real package dirs.
  case "$src" in */node_modules/@heroui-pro/react) ;; *) echo "refusing: source $src is not a @heroui-pro/react package dir" >&2; exit 4;; esac
  case "$P" in */node_modules/@heroui-pro/react) ;; *) echo "refusing: target $P is not a @heroui-pro/react package dir" >&2; exit 4;; esac
  [ -f "$src/package.json" ] && [ "$src" != "/" ] && [ "$P" != "/" ] || { echo "refusing: bad source/target" >&2; exit 4; }
  # The whole built package (its package.json exports too), never its node_modules links.
  tar -C "$src" --exclude=./node_modules -cf - . | tar -C "$P" -xf -
  pro_ok "$P" || { echo "reused heroui-pro package still has no ./css export" >&2; exit 4; }
  echo "heroui-pro $ver package reused from $src" >&2
fi
rm -rf apps/academorix/landing/.next-nightly
nice -n 10 mise x -- pnpm --dir apps/academorix/landing exec next build >/work/tmp/landing-nightly-build.log 2>&1
mkdir -p "$OUT/stage"
# Build output only: no incremental cache, no source maps, no preview-props.json (CTO 29 Nov).
tar -C apps/academorix/landing --exclude=.next-nightly/cache --exclude='*.map' --exclude=.next-nightly/server/preview-props.json \
  -cf - .next-nightly | tar -C "$OUT/stage" -xf -
# Overwrite the build's own random keys in the STAGED copy only (the build output on box 1 stays as built), with
# fixed low-entropy test values. Logged by field name only. The served copy is localhost-only on box 2.
python3 - "$OUT/stage/.next-nightly" <<'PY'
import base64, json, sys
d = sys.argv[1]
p = f"{d}/prerender-manifest.json"; m = json.load(open(p))
for k, v in (("previewModeId", "0" * 32), ("previewModeSigningKey", "0" * 64), ("previewModeEncryptionKey", "0" * 64)):
    if k in m.get("preview", {}): m["preview"][k] = v; print("overwrote", k)
json.dump(m, open(p, "w"))
p = f"{d}/server/server-reference-manifest.json"; m = json.load(open(p))
if "encryptionKey" in m: m["encryptionKey"] = base64.b64encode(bytes(32)).decode(); print("overwrote encryptionKey")
json.dump(m, open(p, "w"))
PY
# Scan everything that will be copied; only the job-local (pattern, rule, sha256) allowlist passes.
mise x gitleaks@8.30.1 -- gitleaks dir "$OUT/stage" --no-banner --redact --exit-code 0 --report-format json --report-path "$OUT/gitleaks.json" >"$OUT/gitleaks.log" 2>&1
if ! python3 /work/tmp/landing-gl-filter.py --mode built "$OUT/gitleaks.json" "$OUT/stage" /work/tmp/landing-gl-allow.json >&2; then
  echo "GITLEAKS FINDING in the staged landing output; copy stopped (redacted report $OUT/gitleaks.json)" >&2
  rm -rf "$OUT/stage"; exit 3
fi
echo "scan clean" >&2
tar -C "$OUT/stage" -czf "$OUT/landing-$sha.tgz" .next-nightly
rm -rf "$OUT/stage"
sum=$(sha256sum "$OUT/landing-$sha.tgz" | cut -d" " -f1)
echo "$sha $OUT/landing-$sha.tgz $sum"
