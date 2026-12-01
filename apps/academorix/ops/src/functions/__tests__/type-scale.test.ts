import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/*
 * Ops writes the brand's type scale as `type-*` utilities (apps/academorix/docs/src/internal/standards/ui.md), defined once in its
 * stylesheet. Every `type-*` a screen writes must be defined there, and no screen writes a raw
 * Tailwind text size or a pixel size (the console's ratchet counts them too).
 */
const src = new URL("../..", import.meta.url).pathname;
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
const files = sources(src).filter((f) => !f.endsWith(".test.ts"));
const css = readFileSync(join(src, "styles", "styles.css"), "utf8");
const defined = new Set([...css.matchAll(/@utility (type-[a-z0-9-]+)/g)].map((m) => m[1]));

test("every type-* utility a screen writes is defined in the Ops stylesheet", () => {
  const used = new Set<string>();
  for (const f of files)
    for (const m of readFileSync(f, "utf8").matchAll(/(?<![\w-])(type-[a-z][a-z0-9-]*)/g))
      used.add(m[1] as string);
  const missing = [...used].filter((u) => !defined.has(u));
  assert.deepEqual(missing, []);
});

// The base's Website control screens (src/screens/website/*, another lane's files) still write raw
// sizes; their owner converts them and this exclusion goes (the console's typography ratchet counts
// them against a ceiling meanwhile).
const OTHER_LANES = "/screens/website/";

test("no screen of the sites lane writes a raw text size", () => {
  const raw = /(?<![\w-])text-(?:xs|sm|base|lg|xl|[2-9]xl|\[[0-9.]+px\])(?![\w-])/;
  const offenders = files
    .filter((f) => !f.includes(OTHER_LANES))
    .filter((f) => raw.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
});
