#!/usr/bin/env bash
# Build the Academorix decks from this repo's content (src/content/deck/content) and media (src/content/deck/media) with the
# brand-kit deck engine, then refresh both sites:
#   apps/academorix/pitch/public      the customer deck (en, ar, ru) — internal appendix cut by sync-from-brand-kit.sh
#   the investor deck (en, ar) is private and NOT in this repo: when its folder exists
#   ($ACADEMORIX_INVESTOR_DIR, default ~/Projects/figentra/reference/legal/academorix/investor-deck:
#   content/, media/, site/) it is built too and written to <that folder>/site/generated
#
#   bash scripts/build-decks.sh            # build + sync both sites
#   bash scripts/build-decks.sh --pdf DIR  # also export image-based PDFs into DIR
#
# Needs: the engine at $BRAND_KITS_DECK (default ~/Projects/brand-kits/_deck), Node 22+, and for the
# social previews / PDFs an installed Chrome (PITCH_CHROME) and Playwright from this repo.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$here/../.." && pwd)"
ENGINE="${BRAND_KITS_DECK:-$HOME/Projects/brand-kits/_deck}"
[ -f "$ENGINE/engine/build.mjs" ] || { echo "no deck engine at $ENGINE (set BRAND_KITS_DECK)" >&2; exit 1; }

PRIVATE="${ACADEMORIX_INVESTOR_DIR:-$HOME/Projects/figentra/reference/legal/academorix/investor-deck}"
content="$here/src/content/deck/content"
media="$here/src/content/deck/media"
decks=(academorix-sales)
if [ -d "$PRIVATE/content" ]; then
  # The engine reads one content folder and one media folder: join the public and private ones.
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  mkdir -p "$work/content" "$work/media"
  cp "$here"/deck/content/*.json "$PRIVATE"/content/*.json "$work/content/"
  cp -R "$here/src/content/deck/media/." "$work/media/"
  [ -d "$PRIVATE/media" ] && cp -R "$PRIVATE/media/." "$work/media/"
  content="$work/content"
  media="$work/media"
  decks+=(academorix-investors)
fi
export DECK_CONTENT_DIR="$content"
export ACADEMORIX_DECK_MEDIA="$media"
export STACKRA_TOKENS_DIST="${STACKRA_TOKENS_DIST:-$here/src/content/deck/tools/tokens-shim.mjs}"
export PITCH_CHROME="${PITCH_CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

for deck in "${decks[@]}"; do
  (cd "$ENGINE" && node engine/build.mjs "$deck" --lang all --check)
done

bash "$here/scripts/sync-from-brand-kit.sh" "$ENGINE/out"
node "$here/scripts/finalize.mjs"
if [ "${#decks[@]}" -gt 1 ]; then
  mkdir -p "$PRIVATE/site/generated"
  python3 "$here/src/content/deck/tools/investor-site.py" "$PRIVATE/site/generated" "$ENGINE/out" "$here/public/icons"
fi

if [ "${1:-}" = "--pdf" ]; then
  out="${2:?usage: build-decks.sh --pdf <dir>}"
  mkdir -p "$out"
  PW="${PW:-$(ls -d "$repo"/node_modules/.pnpm/playwright@*/node_modules/playwright | head -1)}" \
    BRAND_KITS_DECK="$ENGINE" bash "$here/src/content/deck/tools/export-all.sh" "$out"
  if [ "${#decks[@]}" -gt 1 ]; then
    mkdir -p "$PRIVATE/site/generated/pdf"
    cp "$out"/Academorix-*.pdf "$PRIVATE/site/generated/pdf/"
  fi
fi
echo "decks built: apps/academorix/pitch/public${PRIVATE:+ (investor deck: $([ "${#decks[@]}" -gt 1 ] && echo "$PRIVATE/site/generated" || echo "skipped, no private folder"))}"
