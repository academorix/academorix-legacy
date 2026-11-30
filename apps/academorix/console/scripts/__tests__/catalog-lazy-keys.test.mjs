/** Which catalogue keys only lazy code reads (the scanner behind the lazy catalogue part, ACA-1974). */
import assert from "node:assert/strict";
import { test } from "node:test";

import { classify, factsOf } from "../../src/build/catalog-lazy-keys.plugin.ts";

const graph = (exact = [], prefixes = []) => ({
  files: new Set(),
  keys: { exact: new Set(exact), prefixes: new Set(prefixes) },
});

test("factsOf reads imports, dynamic imports and key literals (exact and prefix)", () => {
  const facts = factsOf(
    [
      `import { a } from "@/lib/a";`,
      `export { b } from "./b";`,
      `import "./side";`,
      `const Page = () => import("@/components/page");`,
      `t("console.x.title"); t(\`console.x.kind.\${k}\`); const host = "console.";`,
      `const prefix = "console.y.";`,
    ].join("\n"),
  );
  assert.deepEqual(facts.statics, ["@/lib/a", "./b", "./side"]);
  assert.deepEqual(facts.dynamics, ["@/components/page"]);
  assert.deepEqual(facts.exact, ["console.x.title"]);
  assert.deepEqual(facts.prefixes.sort(), ["console.x.kind.", "console.y."]);
});

test("a key is lazy-only when a lazy graph reads it and no eager file does", () => {
  const keys = ["console.a.one", "console.b.one", "console.b.two", "console.c.one", "console.d.x"];
  const eager = graph(["console.a.one"], ["console.d."]);
  const lazy = new Map([
    ["page1", graph(["console.b.one", "console.a.one"])],
    ["page2", graph([], ["console.b."])],
  ]);
  const r = classify(keys, eager, lazy);
  assert.deepEqual(r.eager, ["console.a.one", "console.d.x"]);
  assert.deepEqual(r.lazyOnly, ["console.b.one", "console.b.two"]);
  assert.deepEqual(r.unread, ["console.c.one"]);
  assert.deepEqual(r.byEntries, { 1: 1, 2: 1 });
});
