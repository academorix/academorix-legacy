#!/usr/bin/env bash
# Image-based PDFs for every Academorix deck: one 16:9 page per slide, identical in every viewer.
# (Apple's PDF renderer — Preview, Quick Look, WhatsApp — mishandles the CSS masks the decks use.)
#   PW=<path to playwright> bash export-all.sh <out dir>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DECKS="${BRAND_KITS_DECK:-$HOME/Projects/brand-kits/_deck}/out"
OUT="$1"
one() { # one <deck.html> <out.pdf>
  local tmp
  tmp="$(mktemp -d)"
  node "$HERE/deck2img.cjs" "$1" "$tmp" >/dev/null
  magick "$tmp"/s-*.jpg -units PixelsPerInch -density 144 -quality 88 "$2"
  echo "$(basename "$2") · $(pdfinfo "$2" | awk '/^Pages/{print $2}') pages · $(du -h "$2" | cut -f1)"
}
for l in en ar ru; do one "$DECKS/academorix-sales.$l.html" "$OUT/Academorix-academies-$l.pdf"; done
# The investor deck is built only where its private folder exists (scripts/build-decks.sh).
for l in en ar; do
  if [ -f "$DECKS/academorix-investors.$l.html" ]; then
    one "$DECKS/academorix-investors.$l.html" "$OUT/Academorix-investors-$l.pdf"
  fi
done
