/*
 * On a phone, a mirrored screen shows its start (ui.md 5e Frames, "Product pictures speak the
 * visitor's language", owner 28 Nov).
 *
 * The home's screens take the page's direction (`LiveShot`, the hero board: `LOCALE_META[locale].dir`),
 * so in ar, fa and ur the title row and the first panel sit on the right. A wide screen cropped by the
 * phone column must keep its inline-start edge on the column (the base rules in `styles/land/home.css`
 * use logical insets) and fade at its inline end. The old phone rules assumed a left-to-right screen
 * in Arabic: `[dir="rtl"] .hh-fr { inset-inline: auto 0 }` pinned the hero frame to the physical left
 * and `[dir="rtl"] .hd-con > .ld-browser { margin-inline-start: calc(100% - 640px) }` slid the console
 * so its far end showed, which on a mirrored screen is the wrong end; the fade was `to right` in every
 * language. This test fails when a phone rule moves a frame by direction again (with its must-fail
 * case), and pins the console's fade to the direction.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PHONE = join(web, "styles", "land", "phone");

/**
 * Every rule of a stylesheet as `{ selector, body }`: comments blanked, nested blocks (`@media`,
 * `@layer`, nesting) read as their own rules, `body` only the rule's own declarations.
 */
export function cssRules(text) {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const out = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "{") {
      stack.push({ selector: src.slice(start, i).trim(), body: "" });
      start = i + 1;
    } else if (c === "}") {
      const top = stack.pop();
      if (top) {
        top.body += src.slice(start, i);
        out.push({ selector: top.selector, body: top.body.trim() });
      }
      start = i + 1;
    } else if (c === ";" && stack.length) {
      stack[stack.length - 1].body += src.slice(start, i + 1);
      start = i + 1;
    }
  }
  return out;
}

/** A selector that only applies in a right-to-left page. */
const RTL = /\[dir=["']?rtl["']?\]|:dir\(rtl\)/;
/** The boxes that hold a mirrored screen (the hero board's frame, the busiest-hour console, a captured window). */
const FRAME = /\.hh-fr\b|\.hd-con\b|\.ld-browser\b|\.axl\b|\[data-ld-frame\]|\.ld-shot\b/;
/** Declarations that move a box sideways. */
const PLACE =
  /(?:^|;)\s*(inset(?:-inline(?:-start|-end)?)?|left|right|margin(?:-inline(?:-start|-end)?|-left|-right)?|translate|transform)\s*:/g;

/** The phone rules that place a mirrored frame by direction: `[{ selector, property }]`. */
export function rtlFramePlacements(css) {
  const found = [];
  for (const rule of cssRules(css)) {
    if (rule.selector.startsWith("@")) continue;
    const hits = rule.selector
      .split(",")
      .map((s) => s.trim())
      .filter((s) => RTL.test(s) && FRAME.test(s));
    if (!hits.length) continue;
    for (const m of rule.body.matchAll(PLACE))
      for (const selector of hits) found.push({ selector, property: m[1] });
  }
  return found;
}

/** A fade across a frame drawn to a physical side in every language (`to right`, `to left`). */
export function physicalFrameFades(css) {
  const found = [];
  for (const rule of cssRules(css)) {
    if (!FRAME.test(rule.selector) || RTL.test(rule.selector)) continue;
    for (const m of rule.body.matchAll(/linear-gradient\(\s*(to (?:right|left)\b)/g))
      found.push({ selector: rule.selector, direction: m[1] });
  }
  return found;
}

const sheets = readdirSync(PHONE)
  .filter((f) => f.endsWith(".css"))
  .map((f) => ({ file: f, css: readFileSync(join(PHONE, f), "utf8") }));

describe("phone: a mirrored screen shows its start", () => {
  it("refuses a phone rule that pins a frame to a side in rtl, and a physical fade (must fail)", () => {
    const old = [
      "@media (max-width: 767px) {",
      '  [dir="rtl"] .hh-fr {',
      "    inset-inline: auto 0;",
      "  }",
      "  .hd-con {",
      "    --hd-fade-x: linear-gradient(to right, black calc(100% - 64px), transparent);",
      "  }",
      '  [dir="rtl"] .hd-con > .ld-browser {',
      "    margin-inline-start: calc(100% - 640px);",
      "  }",
      "  .x, :dir(rtl) .axl { left: 0; }",
      '  [dir="rtl"] .hd-con { --hd-end: left; }',
      "}",
    ].join("\n");
    assert.deepEqual(rtlFramePlacements(old), [
      { selector: '[dir="rtl"] .hh-fr', property: "inset-inline" },
      { selector: '[dir="rtl"] .hd-con > .ld-browser', property: "margin-inline-start" },
      { selector: ":dir(rtl) .axl", property: "left" },
    ]);
    assert.deepEqual(physicalFrameFades(old), [{ selector: ".hd-con", direction: "to right" }]);
  });

  for (const { file, css } of sheets) {
    it(`${file}: no rule moves a mirrored frame by direction`, () => {
      assert.deepEqual(
        rtlFramePlacements(css).map((f) => `${f.selector} { ${f.property} }`),
        [],
      );
      assert.deepEqual(
        physicalFrameFades(css).map((f) => `${f.selector}: ${f.direction}`),
        [],
      );
    });
  }

  it("the busiest-hour console fades at its inline end in every direction", () => {
    const rules = cssRules(sheets.find((s) => s.file === "home.css").css);
    const con = rules.find((r) => r.selector === ".hd-con" && /--hd-fade-x/.test(r.body));
    assert.ok(con, "the console's fade rule");
    assert.match(con.body, /--hd-fade-x:\s*linear-gradient\(to var\(--hd-end, right\)/);
    const rtl = rules.find((r) => r.selector === '[dir="rtl"] .hd-con');
    assert.ok(rtl, "the rtl side of the fade");
    assert.match(rtl.body, /^--hd-end:\s*left;$/);
  });

  it("the frames keep their inline-start edge on the column (logical insets in home.css)", () => {
    const base = cssRules(readFileSync(join(web, "styles", "land", "home.css"), "utf8"));
    const fr = base.filter((r) => r.selector === ".hh-fr");
    assert.ok(fr.some((r) => /inset-inline:\s*0;/.test(r.body)));
    assert.ok(fr.some((r) => /inset-inline-end:\s*auto;/.test(r.body)));
    assert.ok(base.some((r) => r.selector === ".hd-con" && /overflow:\s*hidden;/.test(r.body)));
  });
});
