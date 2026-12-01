import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/*
 * The brand's type roles stay defined in the Ops stylesheet (apps/academorix/docs/src/internal/standards/ui.md). A merge once took
 * an older styles.css wholesale and dropped every `@utility type-*`, so each Ops page that writes
 * `type-small`, `type-caption` and the rest rendered unstyled. These checks fail on any such loss:
 * the whole role set is there, every role a page writes has its utility, and each utility reads a
 * brand token that @academorix/brand/tokens.css declares.
 */
const src = new URL("../..", import.meta.url).pathname;
const css = readFileSync(join(src, "styles", "styles.css"), "utf8");
const tokens = readFileSync(new URL(import.meta.resolve("@academorix/brand/tokens.css")), "utf8");

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : [];
  });

// Each `@utility type-*` block with its body (a nested `&:lang(ar)` rule is indented; the block
// closes at a brace in the first column).
const utilities = new Map(
  [...css.matchAll(/^@utility (type-[a-z0-9-]+) \{([\s\S]*?)^\}/gm)].map(
    (m) => [m[1] as string, m[2] as string] as const,
  ),
);

const ROLES = [
  "type-display-xl",
  "type-display",
  "type-title",
  "type-h1",
  "type-h2",
  "type-h3",
  "type-body-lg",
  "type-body",
  "type-small",
  "type-data",
  "type-label",
  "type-caption",
];

test("the Ops stylesheet defines the brand's whole type-role set", () => {
  assert.deepEqual(
    ROLES.filter((r) => !utilities.has(r)),
    [],
  );
});

test("every type-* class an Ops page writes has an @utility in styles.css", () => {
  const used = new Set<string>();
  for (const file of sources(src).filter((f) => !f.endsWith(".test.ts")))
    // Not after "/": a module path such as "@/lib/type-modules" is not a class (ACA-2630).
    for (const m of readFileSync(file, "utf8").matchAll(/(?<![\w/-])(type-[a-z][a-z0-9-]*)/g))
      used.add(m[1] as string);
  assert.ok(used.size > 0, "the Ops pages write type-* roles");
  assert.deepEqual([...used].filter((u) => !utilities.has(u)).sort(), []);
});

test("each type role sets a font from a token the brand declares", () => {
  for (const [name, body] of utilities) {
    assert.match(body, /^\s*font: var\(--[a-z0-9-]+\);/m, `${name} sets the font shorthand`);
    const vars = [...body.matchAll(/var\(--([a-z0-9-]+)\)/g)]
      .map((m) => m[1] as string)
      .filter((v) => !v.startsWith("font-"));
    for (const v of vars)
      assert.match(tokens, new RegExp(`^\\s*--${v}:`, "m"), `${name}: --${v} is a brand token`);
  }
});
