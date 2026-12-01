// runSteps: the steps of a thin command wrapper (ACA-2841 step 5), an argv step and a shell step.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { runSteps } from "../../src/core/functions/run-steps.function.mjs";

const root = mkdtempSync(join(tmpdir(), "run-steps-"));
after(() => rmSync(root, { recursive: true, force: true }));
writeFileSync(
  join(root, "echo.mjs"),
  'import { writeFileSync } from "node:fs";\nwriteFileSync(process.env.RUN_STEPS_OUT, JSON.stringify(process.argv.slice(2)));\n',
);

test("an argv step resolves @repo/ against the root and gets the extra arguments", () => {
  const out = join(root, "argv.json");
  process.env.RUN_STEPS_OUT = out;
  const code = runSteps(root, { default: [{ argv: ["node", "@repo/echo.mjs", "fixed"] }] }, [
    "a",
    "b",
  ]);
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")), ["fixed", "a", "b"]);
});

test("a shell step has no argv and runs its body with the extra arguments as $@", () => {
  // the body gets the arguments appended as "$@": `test ok = "$@"`
  const spec = { default: [{ shell: "test ok =" }] };
  assert.equal(runSteps(root, spec, ["ok"]), 0);
  assert.equal(runSteps(root, spec, ["no"]), 1);
});
