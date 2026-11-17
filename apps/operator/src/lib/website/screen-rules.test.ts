import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * Source rules for the Ops Website screens that no type can hold (ui.md 5e): a link out of Ops goes
 * through `ExternalLink` (new tab, `noopener noreferrer`, the mark and "(opens in a new tab)"), and
 * a hand-tinted notice strip is a `StatusNote`/`Alert`, never a div with a `-soft` background.
 */

const dir = new URL("../../screens/website/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".tsx"));
const read = (f: string) => readFileSync(new URL(f, dir), "utf8");

test("the Website screens are found", () => {
  assert.ok(files.includes("content-parts.tsx"));
  assert.ok(files.length >= 15);
});

test("only ExternalLink opens a new tab", () => {
  for (const f of files) {
    const src = read(f);
    const opens = (src.match(/target[=:] ?"_blank"|window\.open\(/g) ?? []).length;
    if (f === "content-parts.tsx") {
      // The one anchor in ExternalLink (the icon look and the others share a `common` object).
      assert.equal(opens, 1, `${f} has exactly one new-tab anchor`);
    } else if (f === "pages.tsx") {
      // The row menu opens the editor with the mark and the spoken words in the item (checked next).
      assert.equal(opens, 1, `${f} has exactly one window.open`);
    } else {
      assert.equal(opens, 0, `${f} must use ExternalLink instead of its own new-tab link`);
    }
  }
});

test("ExternalLink says it opens a new tab and keeps noopener noreferrer", () => {
  const src = read("content-parts.tsx");
  assert.match(src, /rel: "noopener noreferrer"/);
  assert.match(src, /target: "_blank"/);
  assert.match(src, /p\("newTab"\)/);
  assert.match(src, /look === "icon"/);
});

test("the editor item of the Pages row menu carries the new-tab words", () => {
  const src = read("pages.tsx");
  assert.match(src, /textValue=\{`\$\{w\("actEditor"\)\} \(\$\{c\("newTab"\)\}\)`\}/);
  assert.match(src, /sr-only">\(\{c\("newTab"\)\}\)/);
});

test("a failed check is an Alert, not a hand-tinted strip", () => {
  const src = read("page-detail.tsx");
  const block = src.slice(
    src.indexOf("function FailedCheckBlock"),
    src.indexOf("function PassedChecks"),
  );
  assert.ok(block.includes("<Alert"), "FailedCheckBlock uses Alert");
  assert.ok(!/bg-(danger|warning)-soft/.test(block), "no -soft background in FailedCheckBlock");
});
