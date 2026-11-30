/**
 * Guardrail for the page route factory: `src/components/land/page-route.tsx` is the only
 * implementation (both `pageRoute` and `productRoute` exported from it), the old copy under
 * `components/land/routes/` and the second translation notice under `components/site/` are gone,
 * and nothing imports a second page-route module.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FACTORY = join(WEB, "src", "components", "land", "page-route.tsx");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx?|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

test("the factory exports pageRoute and productRoute", () => {
  const src = readFileSync(FACTORY, "utf8");
  assert.match(src, /export function pageRoute\b/);
  assert.match(src, /export function productRoute\b/);
});

test("no second page-route module exists", () => {
  const copies = [
    ...walk(join(WEB, "src", "components")),
    ...walk(join(WEB, "src", "app")),
    ...walk(join(WEB, "src", "functions")),
  ]
    .filter((f) => /(^|\/)page-route\.tsx?$/.test(f))
    .map((f) => relative(WEB, f));
  assert.deepEqual(copies, ["src/components/land/page-route.tsx"]);
  assert.equal(existsSync(join(WEB, "src/components/site/translation-notice.tsx")), false);
});

test("every import of a page-route module resolves to the factory", () => {
  for (const file of [...walk(join(WEB, "src", "components")), ...walk(join(WEB, "src", "app"))]) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/from\s+"([^"]*page-route)"/g)) {
      const spec = m[1];
      const target = spec.startsWith("@/")
        ? join(WEB, spec.slice(2))
        : resolve(dirname(file), spec);
      assert.equal(target + ".tsx", FACTORY, `${relative(WEB, file)} imports ${spec}`);
    }
  }
});
