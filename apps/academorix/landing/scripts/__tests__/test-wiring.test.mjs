/*
 * Guard: a `scripts/*.test.mjs` that is not in the `test` script of package.json never runs, and
 * nobody notices. Every test file is either named in that script, or listed in ALLOWED below with
 * the reason it stays out. The counts are asserted so the guard cannot pass on an empty list.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const scriptsDir = new URL(".", import.meta.url);
const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

/** Test files that stay out of the `test` script: file name -> reason. Keep it empty if you can. */
const ALLOWED = new Map([]);

const testScript = String(pkg.scripts?.test ?? "");
const onDisk = readdirSync(scriptsDir)
  .filter((n) => n.endsWith(".test.mjs"))
  .sort();
const wired = new Set(
  [...testScript.matchAll(/(?:^|\s)scripts\/(?:__tests__\/)?([\w.-]+\.test\.mjs)(?=\s|$)/g)].map(
    (m) => m[1],
  ),
);

test("the guard sees the test files and the test script", () => {
  assert.ok(onDisk.length > 40, `only ${onDisk.length} test files found on disk`);
  assert.ok(wired.size > 40, `only ${wired.size} test files found in the test script`);
  assert.ok(wired.has("test-wiring.test.mjs"), "this guard is not wired into the test script");
});

test("every scripts/*.test.mjs is wired into the test script or allowed with a reason", () => {
  const missing = onDisk.filter((n) => !wired.has(n) && !ALLOWED.has(n));
  assert.deepEqual(
    missing,
    [],
    `not in the "test" script of apps/academorix/landing/package.json (wire it, or add it to ALLOWED with a reason): ${missing.join(", ")}`,
  );
});

test("the test script names no test file that does not exist at the path it names", () => {
  const named = [
    ...testScript.matchAll(/(?:^|\s)((?:scripts|src|app)\/[\w./-]+\.test\.mjs)(?=\s|$)/g),
  ].map((m) => m[1]);
  assert.ok(
    named.includes("src/components/land/kit/__tests__/link-url.test.mjs"),
    "the guard sees the link-url test",
  );
  const gone = named.filter((p) => !existsSync(new URL(`../../${p}`, import.meta.url)));
  assert.deepEqual(gone, [], `named in the test script but missing on disk: ${gone.join(", ")}`);
});

test("the test script names no file under scripts/ that does not exist", () => {
  const gone = [...wired].filter((n) => !onDisk.includes(n));
  assert.deepEqual(gone, [], `named in the test script but missing on disk: ${gone.join(", ")}`);
});

test("a file is wired twice or allowed and wired: never", () => {
  const twice = [...testScript.matchAll(/scripts\/(?:__tests__\/)?([\w.-]+\.test\.mjs)/g)]
    .map((m) => m[1])
    .filter((n, i, all) => all.indexOf(n) !== i);
  assert.deepEqual(twice, [], `named twice in the test script: ${twice.join(", ")}`);
  for (const [name, reason] of ALLOWED) {
    assert.ok(onDisk.includes(name), `ALLOWED lists ${name}, which does not exist`);
    assert.ok(!wired.has(name), `${name} is wired and also in ALLOWED: drop it from ALLOWED`);
    assert.ok(String(reason).trim().length > 10, `ALLOWED ${name} needs a reason`);
  }
});
