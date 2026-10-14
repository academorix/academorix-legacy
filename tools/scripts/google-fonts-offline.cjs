/*
 * next/font/google offline shim for hand deploys from a network that can't reach
 * fonts.googleapis.com (tools/scripts/deploy-frontends.sh). Next reads
 * `NEXT_FONT_GOOGLE_MOCKED_RESPONSES` as a module path and looks up `mod[cssUrl]`; this answers
 * each css2 URL from the @fontsource packages apps/web already depends on — same families, a
 * `/* <subset> *\/` comment per face as Google sends (Next preloads by it), and absolute file
 * paths, which Next reads from disk. CI builds online and never loads this.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const webModules = path.resolve(__dirname, "../../apps/web/node_modules/@fontsource");

/** `Barlow Condensed` → its fontsource package directory. */
const dirOf = (family) => path.join(webModules, family.toLowerCase().replace(/ /g, "-"));

/** `ital,wght@0,800;1,900` | `wght@400;500` | `wght@100..900` | "" → [{ italic, weight }] or "all". */
function wanted(axes) {
  if (!axes) return [{ italic: false, weight: "400" }];
  const [names, values] = axes.split("@");
  const keys = names.split(",");
  if (values.includes("..")) return "all";
  return values.split(";").map((tuple) => {
    const v = tuple.split(",");
    const ital = keys.includes("ital") ? v[keys.indexOf("ital")] === "1" : false;
    return { italic: ital, weight: v[keys.indexOf("wght")] ?? "400" };
  });
}

function facesFor(family, axes) {
  const dir = dirOf(family);
  if (!fs.existsSync(dir))
    throw new Error(`[fonts-offline] no @fontsource package for "${family}" in apps/web`);
  const slug = path.basename(dir);
  let want = wanted(axes);
  if (want === "all")
    want = fs
      .readdirSync(dir)
      .map((f) => /^(\d+)(-italic)?\.css$/.exec(f))
      .filter(Boolean)
      .map((m) => ({ italic: Boolean(m[2]), weight: m[1] }));
  let out = "";
  for (const { italic, weight } of want) {
    const file = path.join(dir, `${weight}${italic ? "-italic" : ""}.css`);
    if (!fs.existsSync(file))
      throw new Error(`[fonts-offline] ${slug} has no ${path.basename(file)}`);
    // Each block: `/* <slug>-<subset>-<weight>-<style> */ @font-face { … }`.
    const css = fs.readFileSync(file, "utf8");
    for (const m of css.matchAll(/\/\* (\S+) \*\/\s*(@font-face\s*{[^}]*})/g)) {
      const subset = m[1].slice(slug.length + 1).replace(/-\d+-(normal|italic)$/, "");
      const face = m[2].replace(/src:[^;]*;/, (src) => {
        const woff2 = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(src);
        return `src: url(${path.join(dir, "files", woff2[1])}) format('woff2');`;
      });
      out += `/* ${subset} */\n${face}\n`;
    }
  }
  return out;
}

function cssFor(url) {
  const families = new URL(url).searchParams.getAll("family");
  return families
    .map((f) => {
      const [name, axes] = f.split(":");
      return facesFor(name.replace(/\+/g, " "), axes);
    })
    .join("");
}

/*
 * Turbopack reads the mock's keys up front (a lazy Proxy looks empty), so the exact URLs are built
 * here with Next's own helpers from the `Family({ … })` calls in apps/web's fonts.ts.
 */
function nextFontUrls() {
  const web = path.resolve(__dirname, "../../apps/web");
  const google = path.join(
    path.dirname(require.resolve("next/package.json", { paths: [web] })),
    "dist/compiled/@next/font/dist/google",
  );
  const { validateGoogleFontFunctionCall } = require(
    path.join(google, "validate-google-font-function-call.js"),
  );
  const { getFontAxes } = require(path.join(google, "get-font-axes.js"));
  const { getGoogleFontsUrl } = require(path.join(google, "get-google-fonts-url.js"));
  const src = fs.readFileSync(path.join(web, "components/site/fonts.ts"), "utf8");
  const urls = [];
  // shortcut: parses literal `Name({ … })` option objects only; fonts.ts holds nothing else.
  for (const m of src.matchAll(/=\s*([A-Z]\w*)\(\s*(\{[\s\S]*?\})\s*\);/g)) {
    const options = Function(`return (${m[2]})`)();
    const v = validateGoogleFontFunctionCall(m[1], options);
    urls.push(
      getGoogleFontsUrl(
        v.fontFamily,
        getFontAxes(v.fontFamily, v.weights, v.styles, v.selectedVariableAxes),
        v.display,
      ),
    );
  }
  return urls;
}

module.exports = Object.fromEntries(nextFontUrls().map((u) => [u, cssFor(u)]));

// Turbopack evaluates the mock in a sandbox that can't resolve `next`, so the build is pointed at
// a JSON snapshot: `node google-fonts-offline.cjs --write <file.json>`.
const out = process.argv.indexOf("--write");
if (require.main === module && out > 0) {
  fs.writeFileSync(process.argv[out + 1], JSON.stringify(module.exports));
  process.exit(0);
}

// Self-check: `node tools/scripts/google-fonts-offline.cjs`
if (require.main === module) {
  const assert = require("node:assert");
  const keys = Object.keys(module.exports);
  assert.equal(keys.length, 9, "one URL per family in fonts.ts");
  const css = Object.values(module.exports).join("");
  assert.match(css, /\/\* latin \*\/\n@font-face/);
  assert.match(css, /\/\* arabic \*\//);
  assert.match(css, /font-style: italic/);
  for (const [, p] of css.matchAll(/url\(([^)]+)\)/g)) assert.ok(fs.existsSync(p), p);
  console.log(`ok: ${(css.match(/@font-face/g) || []).length} faces`);
}
