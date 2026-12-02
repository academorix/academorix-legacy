// ACA-2939 (w13, owner 30 Nov, "color issues on dark" and "also in all page mockups"): the landing's
// dark colours. Product screens follow the page's theme unless a pin carries a written reason; the
// current menu tile's glyph is ink on lime in both themes; Night inside a dark mega panel is the
// lifted surface; a template card has one frame whose fade ends in its own ground.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { frameTheme, liveScreenTheme } from "../../src/functions/marketing/frame-theme.function.ts";

const web = fileURLToPath(new URL("../..", import.meta.url));
const read = (p) => readFileSync(join(web, p), "utf8");

test("a live screen's frame follows the page; a picture's frame keeps the picture's theme", () => {
  assert.equal(frameTheme(undefined, true, "light"), undefined);
  assert.equal(frameTheme(undefined, true, undefined), undefined);
  assert.equal(frameTheme(undefined, false, "light"), "light");
  assert.equal(frameTheme(undefined, false, "dark"), "dark");
  assert.equal(frameTheme("light", true, "dark"), "light", "a pin wins");
  assert.equal(frameTheme("dark", false, "light"), "dark", "a pin wins");
});

test("a live screen follows the page unless pinned or captured on a dark band", () => {
  assert.equal(liveScreenTheme(undefined, undefined), undefined);
  assert.equal(liveScreenTheme(undefined, "light"), undefined, "a light board is not a pin");
  assert.equal(liveScreenTheme(undefined, "dark"), "dark");
  assert.equal(liveScreenTheme("light", "dark"), "light");
});

/** Every .ts file under a folder. */
function tsFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...tsFiles(p));
    else if (name.endsWith(".ts")) out.push(p);
  }
  return out;
}

test("no content shot is pinned to a theme without a written reason beside it", () => {
  const files = tsFiles(join(web, "src/constants/marketing/content"));
  assert.ok(files.length > 20, `only ${files.length} content files found`);
  const bare = [];
  for (const f of files) {
    const lines = readFileSync(f, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (!/\btheme: "light"/.test(line)) return;
      const reason = /\/\/\s*theme pin:/.test(line) || /\/\/\s*theme pin:/.test(lines[i - 1] ?? "");
      if (!reason) bare.push(`${f.slice(web.length)}:${i + 1}`);
    });
  }
  assert.deepEqual(bare, [], "pin a shot light only with a `// theme pin: <reason>` comment");
});

test("the shot components resolve the theme through the one rule", () => {
  assert.match(
    read("src/components/land/kit/live-shot.tsx"),
    /liveScreenTheme\(theme, shot\.theme\)/,
  );
  assert.doesNotMatch(read("src/components/land/kit/live-shot.tsx"), /theme \?\? shot\.theme/);
  for (const p of [
    "src/components/land/kit/shot.tsx",
    "src/components/land/sections/roles/art.tsx",
  ]) {
    const src = read(p);
    assert.match(src, /frameTheme\(shot\.theme,/, p);
    assert.doesNotMatch(src, /shot\.theme \?\? SHOT_THEMES/, p);
  }
});

test("the current menu tile's glyph is ink on the lime, past the dark pictogram colour", () => {
  const css = read("src/styles/land.css");
  assert.match(css, /\.dark \.ld-picto svg \{\s*color: var\(--mark\);/, "the rule it must beat");
  assert.match(
    css,
    /\.ld-mlink:is\(\.on, \[aria-current="page"\]\) \.ld-picto svg \{\s*color: var\(--accent-foreground\);/,
  );
  assert.match(
    css,
    /\.ld-mlink:is\(\.on, \[aria-current="page"\]\) \.ld-picto \.lk-fam:not\(\.is-night\) > \.ink-paper \{\s*display: block;/,
  );
});

test("Night inside a dark mega panel, and the header over it, are the lifted surface", () => {
  const css = read("src/styles/land.css");
  assert.match(
    css,
    /\.lk-head\.dark \.ld-mega :is\(\.lk-ovs-row, \.lk-ovs-card\.band\) \{\s*background: var\(--surface-tertiary\);\s*box-shadow: inset 0 0 0 1px var\(--border\);/,
  );
  assert.match(
    css,
    /\.lk-head\.ld-glass\.dark:has\(\.ld-mega:not\(\.hidden\)\) \{\s*background-color: var\(--overlay\);/,
  );
  assert.match(css, /\.ld-mega \.lk-ovs-note \{\s*white-space: normal;/);
});

test("a template card has one frame, and its fade ends in the card's own ground", () => {
  const css = read("src/styles/land/library-templates.css");
  assert.match(css, /\.rs-tpl > \.rs-tray \{\s*--rs-tray-ground: var\(--surface\);/);
  assert.match(
    css,
    /\.rs-tpl > \.rs-tray::after \{[^}]*box-shadow: inset 0 0 0 1px var\(--separator\);[^}]*var\(--rs-tray-ground\)/,
  );
  assert.match(
    css,
    /\.rs-tpl > \.rs-tray \[data-shot\^="library\/tpl-"\] > \.axl \.rs-tray \{\s*background: transparent;\s*box-shadow: none;/,
  );
  assert.match(
    css,
    /\.rs-tpl > \.rs-tray \[data-shot\^="library\/tpl-"\] > \.axl \.rs-tray::after \{\s*content: none;/,
  );
});
