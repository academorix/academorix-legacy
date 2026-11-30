#!/usr/bin/env bash
# Builds the plugin zip: dist/academorix-widgets-<version>.zip (+ a .sha256 beside it).
# Compiles the .po files to .mo in a staging copy (no gettext needed), lints the PHP when php is
# installed, and zips with the plugin's folder as the root, as WordPress expects. No network, no secrets.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
src="$root/src/core/academorix-widgets"
version="$(sed -n 's/^ \* Version: *//p' "$src/academorix-widgets.php" | head -1 | tr -d '[:space:]')"
stable="$(sed -n 's/^Stable tag: *//p' "$src/readme.txt" | head -1 | tr -d '[:space:]')"
if [ -z "$version" ] || [ "$version" != "$stable" ]; then
  echo "Version in the plugin header ($version) and readme.txt Stable tag ($stable) must match." >&2
  exit 1
fi
if command -v php >/dev/null 2>&1; then
  while IFS= read -r f; do php -l "$f" >/dev/null; done < <(find "$src" -name '*.php')
  echo "php -l: ok"
else
  echo "php is not installed: PHP lint skipped" >&2
fi
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
cp -R "$src" "$stage/academorix-widgets"
node "$here/tools/po2mo.mjs" --dir "$stage/academorix-widgets/languages"
find "$stage" -name '.DS_Store' -delete
mkdir -p "$root/dist"
out="$root/dist/academorix-widgets-$version.zip"
rm -f "$out"
(cd "$stage" && zip -X -q -r "$out" academorix-widgets)
(cd "$root/dist" && shasum -a 256 "academorix-widgets-$version.zip" > "academorix-widgets-$version.zip.sha256")
echo "Built $out"
