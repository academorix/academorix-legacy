import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// The shadow fixes in src/styles/land/enter.css name generated screens by `[data-shot="<area>/<name>"]`
// (the open-clip lists: "Shadow fixes, group A", "group B" and the bare-screens list). A name that
// no longer exists as a generated live shot (renamed or dropped on a frame regeneration) would
// silently stop matching, so each one is checked against src/constants/marketing/live-shots/index.ts, and a
// name may not be listed twice in one selector list. Reads files only: no browser, no network.

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(resolve(here, "..", "..", "src", "styles", "land", "enter.css"), "utf8");
const index = readFileSync(
  resolve(here, "..", "..", "src", "constants", "marketing", "live-shots", "index.ts"),
  "utf8",
);

const shots = new Set([...index.matchAll(/^\s*"([^"]+)":\s*\(\)\s*=>/gm)].map((m) => m[1]));

// Every selector list (the text before a `{`) of the stylesheet with comments removed, so a
// `data-shot` mentioned in a comment is not read as a selector.
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
const lists = [...noComments.matchAll(/([^{}]+)\{/g)]
  .map((m) => m[1])
  .filter((prelude) => prelude.includes("[data-shot="))
  .map((prelude) => [...prelude.matchAll(/\[data-shot=(["'])([^"']*)\1\]/g)].map((m) => m[2]));

describe("enter.css shadow clip lists", () => {
  it("the live-shot index is readable and the three sections are in the file", () => {
    assert.ok(shots.size > 100, `read ${shots.size} generated shots`);
    // every entry of the generated index is a lazy `() => import(...)`: the key regex missed none
    const loaders = [...index.matchAll(/\(\)\s*=>\s*import\(/g)].length;
    assert.equal(shots.size, loaders, "the index key pattern and the loader count disagree");
    for (const heading of [
      "Shadow fixes, group A",
      "Shadow fixes, group B",
      "A screen that stands bare on the page",
    ]) {
      assert.ok(css.includes(heading), `enter.css lost the section "${heading}"`);
    }
  });

  it("every data-shot selector outside a comment was read (no other quoting or spelling)", () => {
    const mentioned = [...noComments.matchAll(/\[data-shot\b/g)].length;
    const read = lists.flat().length;
    assert.ok(read > 0, "no data-shot name was read");
    assert.equal(read, mentioned, `${mentioned} data-shot selectors, ${read} names read`);
  });

  it("finds the open-clip lists (the bare-screens list is the longest)", () => {
    assert.ok(lists.length >= 4, `found ${lists.length} selectors with data-shot`);
    assert.ok(Math.max(...lists.map((l) => l.length)) >= 20);
  });

  it("every listed name is a generated live shot", () => {
    const missing = [...new Set(lists.flat())].filter((name) => !shots.has(name));
    assert.deepEqual(
      missing,
      [],
      `not in src/constants/marketing/live-shots/index.ts: ${missing.join(", ")}`,
    );
  });

  it("no name is listed twice in the same list", () => {
    const repeated = lists.flatMap((names) => names.filter((n, i) => names.indexOf(n) !== i));
    assert.deepEqual(repeated, [], `listed twice: ${repeated.join(", ")}`);
  });
});
