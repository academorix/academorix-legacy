/**
 * Wave 3i on the public site (owner's eight UI rules, 15 Nov 2026): the lint that fails on a link that
 * leaves without the mark or a plain code input, the one place each is written, the moving code field,
 * arrow links, chip and button sizes, the accent primary, big figures and the stylesheet's budget.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  contrast,
  parseColor as rgb,
  textOnFill,
  v3Colors,
} from "../../src/functions/color.function.ts";
import { intl, siteMoney } from "../../src/functions/intl.function.ts";
import { violations } from "../check-owner-ui.mjs";

const SITES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (...p) => readFileSync(join(SITES, ...p), "utf8");
const walk = (dir) =>
  readdirSync(join(SITES, dir)).flatMap((f) => {
    const rel = join(dir, f);
    return statSync(join(SITES, rel)).isDirectory() ? walk(rel) : [rel];
  });
const kinds = (src, rel = "src/components/site/x.tsx") => violations(rel, src).map((v) => v.kind);

// --- rule 1: a link that leaves ------------------------------------------------------------------------

test("check-owner-ui: a link that leaves is found unless it goes through ExtLink", () => {
  // (an internal address on a plain <a> is also a soft navigation breach, rule 5: site-spa.test.mjs)
  assert.deepEqual(kinds('const a = <a href="/x" target="_blank">x</a>;').sort(), [
    "external",
    "spa",
  ]);
  assert.deepEqual(kinds('const a = <a href="https://maps.example/x">x</a>;'), ["external"]);
  assert.deepEqual(kinds("const a = <a href={`https://${h}/`}>x</a>;"), ["external"]);
  assert.deepEqual(kinds('const a = <a href="/x" rel="noopener">x</a>;').sort(), [
    "external",
    "spa",
  ]);
  assert.deepEqual(kinds('const a = <Ic name="ext" size={14} />;'), ["external"]);
  assert.deepEqual(kinds('const a = <ExtLink href="https://x.example" v2={v}>x</ExtLink>;'), []);
  assert.deepEqual(kinds('const a = <a href="/programmes">x</a>;'), ["spa"]);
  assert.deepEqual(kinds('const a = <a href="tel:+9715550100">x</a>;'), []);
  // the one place it is written, and the classic site, which must not change
  assert.deepEqual(kinds('const a = <a target="_blank">x</a>;', "src/components/site/ext.tsx"), []);
  assert.deepEqual(
    kinds('const a = <a target="_blank">x</a>;', "src/components/sections/sections.tsx"),
    [],
  );
  // a reasoned exception (an `owner-ui:` comment also covers the soft navigation rule)
  assert.deepEqual(
    kinds('// owner-ui: opens a PDF viewer\nconst a = <a href="/x" target="_blank">x</a>;'),
    [],
  );
});

test("ExtLink: the mark after the words, a new tab, noopener, and a name that says so", () => {
  const src = read("src", "components", "site", "ext.tsx");
  assert.match(src, /target="_blank"/);
  assert.match(src, /rel = OUTBOUND_REL/);
  // children first, then the mark, then the screen reader words
  assert.ok(src.indexOf("{children}") < src.indexOf("<ExtMark />"));
  assert.ok(src.indexOf("<ExtMark />") < src.indexOf("v2.newTab}</span>"));
  assert.match(src, /aria-label=\{label \? `\$\{label\} \$\{v2\.newTab\}`/);
  // 14 px, and the arrow mirrors right to left like the arrows that point the way of reading
  assert.match(src, /name="ext" size=\{14\}/);
  assert.match(
    read("src", "components", "site", "icons.tsx"),
    /DIRECTIONAL = new Set<IconName>\(\[[^\]]*"ext"/,
  );
});

test("no page writes a link that leaves by hand: every outside link of the site goes through ExtLink", () => {
  const files = ["src/app", "src/components"].flatMap(walk).filter((f) => f.endsWith(".tsx"));
  const bad = files.flatMap((f) =>
    violations(f.split("\\").join("/"), read(f)).map((v) => `${f}:${v.line} ${v.text}`),
  );
  assert.deepEqual(bad, []);
});

// --- rule 2: the code field ----------------------------------------------------------------------------

test("check-owner-ui: a plain code input is found, the shared field is not", () => {
  assert.deepEqual(kinds('const a = <input autoComplete="one-time-code" />;'), ["code-field"]);
  assert.deepEqual(kinds('const a = <input name="code" />;'), ["code-field"]);
  assert.deepEqual(kinds('const a = <input name="email" />;'), []);
  assert.deepEqual(
    kinds(
      'const a = <input autoComplete="one-time-code" />;',
      "src/components/site/code-field.tsx",
    ),
    [],
  );
});

test("the code field: digits 90 ms apart, a caret, a success wave, one shake, reduced motion settled", () => {
  const src = read("src", "components", "site", "code-field.tsx");
  assert.match(src, /DIGIT_STEP = 90/);
  assert.match(src, /autoComplete="one-time-code"/);
  assert.match(src, /dir="ltr"/);
  const css = read("public", "v3", "generated", "code.css");
  assert.match(css, /@keyframes st-otp-in\{from\{opacity:0;transform:translateY\(10px\)\}\}/);
  assert.match(css, /st-otp-caret/);
  assert.match(css, /st-otp-shake/);
  assert.match(css, /st-otp-wave/);
  assert.match(css, /animation:st-otp-wave 520ms ease both calc\(var\(--i\) \* 60ms\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /var\(--font-mono\)/);
  // the booking form uses it, and a right code plays the wave before moving on
  const form = read("src", "components", "site", "booking-forms", "code-form.tsx");
  assert.match(form, /<CodeField/);
  assert.match(form, /success=\{!!state\.done\}/);
  assert.match(form, /router\.push\(done\)/);
  assert.match(form, /prefers-reduced-motion: reduce/);
  const actions = read("src", "components", "site", "booking-forms", "actions.ts");
  const code = actions.slice(actions.indexOf("export async function codeStep"));
  assert.equal(/redirect\(/.test(code), false, "a right code answers `done`, the field moves on");
  assert.match(code, /done: pathOf\(fd, "done", handle\)/);
});

test("codes and references are set in Geist Mono, which ships with the site", () => {
  assert.ok(existsSync(join(SITES, "public", "v3", "fonts", "geist-mono-latin-500-normal.woff2")));
  assert.ok(existsSync(join(SITES, "public", "v3", "fonts", "LICENSE-geist-mono.txt")));
  assert.match(read("public", "v3", "site.css"), /font-family:"Geist Mono"/);
});

// --- rules 3 and 4: arrow links, chips and buttons -----------------------------------------------------

test("an arrow link moves only its arrow, 4 px, mirrored in Arabic; no underline; sentence links stay underlined", () => {
  const css = read("public", "v3", "site.css");
  assert.match(css, /a\.st-link:has\(\.ic\.dir\):hover\{text-decoration:none\}/);
  assert.match(css, /a\.st-link:has\(\.ic\.dir\):hover \.ic\.dir:last-child\{translate:4px 0\}/);
  assert.match(
    css,
    /\[dir="rtl"\] a\.st-link:has\(\.ic\.dir\):hover \.ic\.dir:last-child\{translate:-4px 0\}/,
  );
  assert.match(
    css,
    /a\.st-link:has\(\.ic\.dir\):focus-visible \.ic\.dir:last-child\{translate:4px 0\}/,
  );
  assert.match(css, /\.st-ilink\{[^}]*text-decoration:underline/);
  // the links inside a sentence (consent lines, policy text) use it
  for (const f of ["register-form.tsx", "details-form.tsx", "enquiry-form.tsx"])
    assert.match(read("src", "components", "site", "booking-forms", f), /className="st-ilink"/, f);
  assert.match(
    read("src", "components", "site", "generated", "policy.tsx"),
    /className="st-ilink"/,
  );
});

test("check-owner-ui: buttons in one row share one size", () => {
  assert.deepEqual(kinds("const a = <div><Btn small /><Btn /></div>;"), ["one-size"]);
  assert.deepEqual(
    kinds('const a = <div><a className="st-btn st-btn-sm" /><a className="st-btn" /></div>;'),
    ["one-size"],
  );
  assert.deepEqual(kinds("const a = <div><Btn small /><Btn small /></div>;"), []);
  assert.deepEqual(kinds('const a = <div><Btn small /><Btn look="quiet" /></div>;'), []);
  assert.deepEqual(kinds("const a = <div>{x ? <Btn small /> : null}{y && <Btn />}</div>;"), [
    "one-size",
  ]);
});

test("status and fact chips share one height, 28 px with 13 px text and a 14 px icon", () => {
  const css = read("public", "v3", "site.css");
  assert.match(css, /\.ax \.tag\{[^}]*height:28px/);
  assert.match(css, /\.ax \.st\{[^}]*height:28px/);
  assert.match(css, /\.ax \.st \.ic\{width:14px;height:14px/);
});

// --- rule 5: the primary is the accent fill ------------------------------------------------------------

test("the primary action is the accent fill, never white: no white button remains, the brand slab gets ink", () => {
  const css = read("public", "v3", "site.css");
  assert.equal(/st-btn-light/.test(css), false);
  for (const f of ["src/components", "src/app"].flatMap(walk).filter((x) => x.endsWith(".tsx")))
    assert.equal(/st-btn-light|look="light"|st-btn-line|look="line"/.test(read(f)), false, f);
  assert.match(
    css,
    /\.st-hero-brand \.st-btn:not\(\.st-btn-ghost,\.st-btn-quiet\)[^{]*\{background:var\(--ink\)/,
  );
  // the hero's main button and the call to action's are the filled look
  assert.match(
    read("src", "components", "site", "sections", "hero.tsx"),
    /link=\{s\.cta\} look="fill"/,
  );
  assert.match(
    read("src", "components", "site", "sections", "cta.tsx"),
    /link=\{s\.link\} look="fill"/,
  );
});

test("text on the accent fill reads at 4.5:1 for the brand colours an academy picks, in both themes", () => {
  for (const brand of [
    "#2563eb",
    "#16a34a",
    "#dc2626",
    "#7c3aed",
    "#0f766e",
    "#b91c1c",
    "#facc15",
    "#000000",
    "#ffffff",
    // the middle of the range, where neither white nor ink reads: the text steps to black or white
    "#777777",
    "#808080",
    "#7a7a7a",
  ]) {
    const c = v3Colors(brand);
    assert.ok(contrast(textOnFill(rgb(brand)), rgb(brand)) >= 4.5, `${brand} light fill`);
    assert.equal(
      c.onBrand,
      `#${[...textOnFill(rgb(brand))].map((v) => v.toString(16).padStart(2, "0")).join("")}`,
    );
    assert.ok(contrast(rgb(c.onAccentDark), rgb(c.accentDark)) >= 4.5, `${brand} dark fill`);
  }
});

test("one accent action in view: the header steps back to a ghost when the page opens with its own primary, the phone's bar steps aside", () => {
  const frame = read("src", "components", "site", "frame.tsx");
  assert.match(frame, /look=\{leadHasPrimary\(ctx\) \? "ghost" : "fill"\}/);
  assert.match(frame, /<StickyEnhance \/>/);
  assert.match(read("src", "components", "site", "sticky-enhance.tsx"), /data-st-primary/);
  assert.match(
    read("public", "v3", "site.css"),
    /\.st-stickybar\[data-st-hide\]\{visibility:hidden/,
  );
});

// --- rule 6: figures -----------------------------------------------------------------------------------

test("a big figure is the display face, 900 italic, tabular; upright in Arabic; Latin digits", () => {
  const css = read("public", "v3", "site.css");
  assert.match(
    css,
    /\.st-num-v,\.ax \.st-price:not\(\.st-sm\) b\{font-family:var\(--font-display\);font-style:italic;font-weight:900;font-variant-numeric:tabular-nums/,
  );
  assert.match(
    css,
    /\[lang="ar"\] \.st-num-v,\.ax \[lang="ar"\] \.st-price:not\(\.st-sm\) b\{font-style:normal/,
  );
  assert.match(
    read("public", "v3", "generated", "results.css"),
    /\.st-score\{font-family:var\(--font-display\);font-style:italic;font-weight:900/,
  );
  // money is printed with Latin digits in every language
  assert.match(read("src", "functions", "locales.function.ts"), /"ar-u-nu-latn"/);
  assert.match(siteMoney({ amountMinor: 45000, currency: "AED" }), /^AED.450\.00$/);
  assert.equal(
    /[٠-٩]/.test(new Intl.DateTimeFormat(intl("ar"), { day: "numeric" }).format(new Date())),
    false,
  );
});

// --- the sheets stay within budget and the results sheet is linked where results are drawn -----------

test("the results sheet is linked by every part that draws results", () => {
  for (const f of ["sections/results.tsx", "widgets/results-body.tsx"])
    assert.match(read("src", "components", "site", f), /<ResultsSheet \/>/, f);
  assert.ok(existsSync(join(SITES, "public", "v3", "generated", "results.css")));
});

test("the pending words file is gone, folded into the seed", () => {
  assert.equal(existsSync(join(SITES, "scripts", "fixtures", "pending-words.json")), false);
  for (const f of ["scripts/dev-api.mjs", "scripts/fixtures/words.mjs", "README.md"])
    assert.equal(/pending-words/.test(read(f)), false, f);
});
