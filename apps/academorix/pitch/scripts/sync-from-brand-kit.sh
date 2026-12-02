#!/usr/bin/env bash
# Copy the customer pitch deck from the brand-kit deck engine output into public/.
# The engine's academorix-sales deck carries an internal appendix (truth table, objections, demo
# world) that must never be public: everything from the slide with id="slide-appendix" to </main>
# is cut. When the engine builds a separate customer deck, point SRC at it and drop the cut.
#
#   bash scripts/sync-from-brand-kit.sh [path/to/brand-kits/_deck/out]
set -euo pipefail
OUT="${1:-$HOME/Projects/brand-kits/_deck/out}"
here="$(cd "$(dirname "$0")/.." && pwd)"
for lang in en ar ru; do
  src="$OUT/academorix-sales.$lang.html"
  [ -f "$src" ] || { echo "skip $lang (no $src)"; continue; }
  dest="$here/public/index.html"; [ "$lang" != en ] && { mkdir -p "$here/public/$lang"; dest="$here/public/$lang/index.html"; }
  start=$(grep -n 'id="slide-appendix"' "$src" | cut -d: -f1 || true)
  end=$(grep -n '^</main>' "$src" | head -1 | cut -d: -f1)
  if [ -n "$start" ]; then awk -v a="$start" -v m="$end" 'NR<a || NR>=m' "$src" > "$dest"; else cp "$src" "$dest"; fi
  n=$(grep -c 'class="slide slide--' "$dest")
  sed -i '' -E "s#(<span class=\"count\" id=\"count\" aria-hidden=\"true\">1 / )[0-9]+#\\1$n#; s#(<bdi>[0-9]+ / )[0-9]+(</bdi>)#\\1$n\\2#g; s/ of [0-9]+:/ of $n:/g" "$dest"
  grep -q 'name="robots"' "$dest" || sed -i '' 's#\(<title>[^<]*</title>\)#\1\n<meta name="robots" content="noindex, nofollow">#' "$dest"
  if grep -q 'slide-appendix\|truth-table' "$dest"; then echo "ERROR: internal slides left in $dest" >&2; exit 1; fi
  echo "$lang: $n slides → ${dest#$here/}"
done

# Email previews embedded as iframes (slide "Fees", "English and العربية") and the kit images they
# reference with ../../../../academorix/assets/... (relative to the deck's assets folder).
KIT="${OUT%/_deck/out}"
mkdir -p "$here/public/assets/academorix-sales" "$here/public/academorix/assets/academy" "$here/public/academorix/assets/logos/png"
cp -R "$KIT/_deck/assets/academorix-sales/english" "$KIT/_deck/assets/academorix-sales/arabic" "$here/public/assets/academorix-sales/"
# In the kit these sit one folder deeper than here; re-point their brand assets at public/academorix/.
sed -i.bak 's#\.\./\.\./\.\./\.\./academorix/#../../../academorix/#g' "$here"/public/assets/academorix-sales/*/*.html && rm -f "$here"/public/assets/academorix-sales/*/*.html.bak
for f in academy/crest-slot-en.svg academy/crest-slot-ar.svg logos/png/wordmark-ar-light@2x.png logos/png/wordmark-en-light@2x.png; do
  cp "$KIT/academorix/assets/$f" "$here/public/academorix/assets/$f"
done
echo "assets: email previews + kit images copied"
