/*
 * Console bundle diet, round 2: papaparse is dropped while nothing reads it (src/build/side-effect-free.plugin.ts).
 * The plugin marks only the listed packages side-effect free and resolves them as before; the
 * build registers it; and console code still never reads papaparse, so dropping it changes no
 * behaviour: no source imports it, and none calls Refine's CSV hooks (`useImport`, `useExport`,
 * `importCSVMapper`), its only importer.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { SIDE_EFFECT_FREE, sideEffectFree } from "../../src/build/side-effect-free.plugin.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

/** The plugin's resolveId, run with a stand-in for the bundler's own resolver. */
async function resolveWith(source, resolved) {
  const calls = [];
  const ctx = {
    resolve: async (...args) => {
      calls.push(args);
      return resolved;
    },
  };
  const out = await sideEffectFree().resolveId.call(ctx, source, "/app/src/x.ts", {
    isEntry: false,
  });
  return { out, calls };
}

test("papaparse resolves as usual, marked side-effect free", async () => {
  assert.deepEqual(SIDE_EFFECT_FREE, ["papaparse"]);
  const resolved = { id: "/nm/papaparse/papaparse.min.js", external: false };
  const { out, calls } = await resolveWith("papaparse", resolved);
  assert.deepEqual(out, { ...resolved, moduleSideEffects: false });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "papaparse");
  assert.equal(calls[0][1], "/app/src/x.ts");
  assert.equal(calls[0][2].skipSelf, true, "the bundler's own resolution, not this plugin again");
});

test("anything else is left to the other resolvers", async () => {
  for (const source of ["qs", "papaparse/papaparse.js", "./papaparse", "lodash-es"]) {
    const { out, calls } = await resolveWith(source, { id: "/x.js" });
    assert.equal(out, null, source);
    assert.equal(calls.length, 0, source);
  }
  const { out } = await resolveWith("papaparse", null);
  assert.equal(out, null, "an unresolvable import stays unresolved");
});

test("the console build registers the plugin", () => {
  const config = readFileSync(here("../../vite.config.ts"), "utf8");
  assert.match(
    config,
    /import \{ sideEffectFree \} from "\.\/src\/build\/side-effect-free\.plugin\.ts";/,
  );
  assert.match(config, /\n\s+sideEffectFree\(\),\n/);
});

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name === "node_modules" || e.name === "dist"
      ? []
      : e.isDirectory()
        ? walk(join(dir, e.name))
        : /\.(ts|tsx|mjs|js)$/.test(e.name) && !/\.test\.(ts|tsx|mjs)$/.test(e.name)
          ? [join(dir, e.name)]
          : [],
  );

test("console code never reads papaparse, nor Refine's CSV hooks that import it", () => {
  const roots = [
    here("../../src"),
    here("../../../../../packages/academorix"),
    here("../../../../../packages/figentra"),
    here("../../../../../packages/oversight"),
    here("../../../../../packages/venue"),
  ];
  const files = roots.flatMap(walk);
  assert.ok(files.length > 100, `sources read: ${files.length}`);
  for (const f of files) {
    const code = readFileSync(f, "utf8");
    assert.doesNotMatch(code, /from\s*["']papaparse["']|import\(\s*["']papaparse["']\s*\)/, f);
    for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@refinedev\/core["']/g))
      assert.doesNotMatch(m[1], /\b(useImport|useExport|importCSVMapper)\b/, f);
  }
});
