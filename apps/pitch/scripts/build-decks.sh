#!/usr/bin/env bash
# Build the Academorix decks from this repo's content (deck/content) and media (deck/media) with the
# brand-kit deck engine, then refresh both sites:
#   apps/pitch/public      the customer deck (en, ar, ru) — internal appendix cut by sync-from-brand-kit.sh
#   apps/investors/generated  the investor deck (en, ar) — private, behind Cloudflare Access
#
#   bash scripts/build-decks.sh            # build + sync both sites
#   bash scripts/build-decks.sh --pdf DIR  # also export image-based PDFs into DIR (and apps/investors/generated/pdf)
#
# Needs: the engine at $BRAND_KITS_DECK (default ~/Projects/brand-kits/_deck), Node 22+, and for the
# social previews / PDFs an installed Chrome (PITCH_CHROME) and Playwright from this repo.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$here/../.." && pwd)"
ENGINE="${BRAND_KITS_DECK:-$HOME/Projects/brand-kits/_deck}"
[ -f "$ENGINE/engine/build.mjs" ] || { echo "no deck engine at $ENGINE (set BRAND_KITS_DECK)" >&2; exit 1; }

export DECK_CONTENT_DIR="$here/deck/content"
export ACADEMORIX_DECK_MEDIA="$here/deck/media"
export STACKRA_TOKENS_DIST="${STACKRA_TOKENS_DIST:-$here/deck/tools/tokens-shim.mjs}"
export PITCH_CHROME="${PITCH_CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

for deck in academorix-sales academorix-investors; do
  (cd "$ENGINE" && node engine/build.mjs "$deck" --lang all --check)
done

bash "$here/scripts/sync-from-brand-kit.sh" "$ENGINE/out"
node "$here/scripts/finalize.mjs"
python3 "$here/deck/tools/investor-site.py" "$repo/apps/investors/generated" "$ENGINE/out" "$here/public/icons"

if [ "${1:-}" = "--pdf" ]; then
  out="${2:?usage: build-decks.sh --pdf <dir>}"
  mkdir -p "$out" "$repo/apps/investors/generated/pdf"
  PW="${PW:-$(ls -d "$repo"/node_modules/.pnpm/playwright@*/node_modules/playwright | head -1)}" \
    BRAND_KITS_DECK="$ENGINE" bash "$here/deck/tools/export-all.sh" "$out"
  cp "$out"/Academorix-*.pdf "$repo/apps/investors/generated/pdf/"
fi
echo "decks built: apps/pitch/public and apps/investors/generated"
