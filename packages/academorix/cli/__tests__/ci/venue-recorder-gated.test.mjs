// node --test packages/academorix/cli/__tests__/ci/venue-recorder-gated.test.mjs  (also in pnpm ci:scripts:test)
// The venue recorder (workers/venue-recorder, ACA-2832) is no workspace: turbo never sees it, so its tests and its
// typecheck run only because ci.yml calls `pnpm recorder:test`. Dropping that call, or the script's test or tsc half,
// would leave every other check green while nothing gates the box's lease, offline and outbound-only rules.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const read = (p) => readFileSync(resolve(root, p), "utf8");

test("recorder:test runs the recorder's tests and its typecheck", () => {
  // ACA-2999: the root script is the alias ci.yml still calls; `academorix test recorder` runs the two halves
  const alias = JSON.parse(read("package.json")).scripts["recorder:test"];
  assert.equal(alias, "pnpm academorix test recorder");
  const script = read("packages/academorix/cli/src/core/commands/test/recorder.command.mjs");
  assert.match(script, /node --test workers\/venue-recorder\/__tests__\/\*\.test\.ts/);
  assert.match(script, /tsc -p workers\/venue-recorder\b/);
});

test("ci.yml's verify job runs recorder:test", () => {
  const ci = read(".github/workflows/ci.yml");
  const runs = ci.split("\n").filter((l) => /^\s+run: .*pnpm recorder:test\b/.test(l));
  assert.equal(runs.length, 1, "exactly one step of ci.yml runs pnpm recorder:test");
});

test("the recorder still has tests for the script to run", () => {
  const tests = readdirSync(resolve(root, "workers/venue-recorder/__tests__")).filter((f) =>
    f.endsWith(".test.ts"),
  );
  assert.ok(tests.length >= 5, `found ${tests.length} test files`);
});
