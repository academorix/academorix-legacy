/**
 * The Workers' main modules export only handlers (ACA-2942). workerd treats every export of a
 * Worker's main module as an entrypoint and refuses to boot when one is not a function or an
 * ExportedHandler ("Incorrect type for map entry 'MAX_TEXTS'"). This reads `main` from each
 * wrangler config in the package, imports that module, and checks its exports: a default
 * ExportedHandler object whose members are all functions, and named exports that are classes
 * (Durable Objects, WorkerEntrypoints). It also checks each Durable Object binding's class is one
 * of those exports.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Every wrangler config in this package, relative to the package folder. */
const CONFIGS = ["wrangler.jsonc", "eval/wrangler.jsonc"] as const;

/** The handler names an ExportedHandler may carry. */
const HANDLER_KEYS: ReadonlySet<string> = new Set([
  "fetch",
  "scheduled",
  "queue",
  "email",
  "tail",
  "trace",
  "tailStream",
  "test",
]);

function isClass(v: unknown): boolean {
  return typeof v === "function" && /^class\b/.test(Function.prototype.toString.call(v));
}

/**
 * The exports a Worker's main module must not have.
 *
 * @param mod - the module namespace.
 * @returns one line per bad export; empty when the module exports only handlers.
 */
function badExports(mod: Record<string, unknown>): string[] {
  const bad: string[] = [];
  for (const [name, value] of Object.entries(mod)) {
    if (name === "default") {
      if (typeof value !== "object" || value === null) {
        bad.push("default: not an ExportedHandler object");
        continue;
      }
      const members = Object.entries(value);
      if (!members.length) bad.push("default: no handler");
      for (const [key, member] of members)
        if (!HANDLER_KEYS.has(key) || typeof member !== "function")
          bad.push(`default.${key}: not a handler`);
    } else if (!isClass(value)) bad.push(`${name}: not a class`);
  }
  return bad;
}

function readConfig(config: string): { main: string; classNames: string[] } {
  const text = readFileSync(join(pkg, config), "utf8");
  const main = /"main"\s*:\s*"([^"]+)"/.exec(text)?.[1];
  assert.ok(main, `${config} names no main module`);
  const classNames = [...text.matchAll(/"class_name"\s*:\s*"([^"]+)"/g)].map((m) => m[1] ?? "");
  return { main: join(pkg, dirname(config), main), classNames };
}

test("the check refuses a main module that exports a constant or a plain function", () => {
  assert.deepEqual(badExports({ default: { fetch: () => new Response("ok") } }), []);
  assert.deepEqual(badExports({ default: { fetch: () => new Response("ok") }, MAX_TEXTS: 100 }), [
    "MAX_TEXTS: not a class",
  ]);
  assert.deepEqual(
    badExports({ default: { fetch: () => new Response("ok") }, handle: () => null }),
    ["handle: not a class"],
  );
  assert.deepEqual(badExports({ default: { fetch: () => null, limit: 5 } }), [
    "default.limit: not a handler",
  ]);
  assert.deepEqual(
    badExports({
      default: { fetch: () => null },
      Counter: class Counter {
        fetch = () => null;
      },
    }),
    [],
  );
});

for (const config of CONFIGS) {
  test(`${config}: the main module exports only handlers`, async () => {
    const { main, classNames } = readConfig(config);
    const mod = (await import(pathToFileURL(main).href)) as Record<string, unknown>;
    assert.ok(mod.default, `${config}: the main module has no default export`);
    assert.deepEqual(badExports(mod), [], `${config}: ${main}`);
    for (const name of classNames)
      assert.ok(isClass(mod[name]), `${config}: Durable Object class ${name} is not exported`);
  });
}
