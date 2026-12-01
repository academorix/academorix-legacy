import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/*
 * The lead's rule (18 Nov): `data-count` goes only on a library part (the sidebar menu chip, Chip,
 * Badge), never on a bare span. The theme's count look (roles.css, [data-count]) sits after the
 * library's own layer, so it still draws the count on the part.
 */
const roots = ["../../src", "../../../ops/src"].map((p) => new URL(p, import.meta.url).pathname);

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules") yield* files(p);
    } else if (e.name.endsWith(".tsx") && !e.name.includes(".test.")) yield p;
  }
}

test("no bare element carries data-count", () => {
  const bare = [];
  for (const root of roots)
    for (const f of files(root)) {
      const src = readFileSync(f, "utf8");
      // The tag that opens before each data-count attribute.
      for (const m of src.matchAll(/data-count=/g)) {
        const before = src.slice(0, m.index);
        const tag = before.slice(before.lastIndexOf("<")).match(/^<([A-Za-z.]+)/)?.[1];
        if (tag && /^[a-z]/.test(tag)) bare.push(`${f.split("/apps/")[1]}: <${tag}>`);
      }
    }
  assert.deepEqual(bare, []);
});
