// Academorix file contract:
// Purpose: proves the unit check scores a fixture repository the way the unit standard says: a unit in the target shape passes, a flat one fails the right rules, a Python worker and an owned unit are handled by declaration.
// Boundary: builds a throwaway repository under the OS temp directory; never reads the real units.
// Runtime: node
// Governing contract: .claude/worktrees/MEMBER-STANDARD.md (step 2)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { checkUnits } from "../unit-check.mjs";

const root = mkdtempSync(join(tmpdir(), "unit-check-"));
after(() => rmSync(root, { recursive: true, force: true }));

const HEADER =
  "// Academorix file contract:\n// Purpose: x\n// Boundary: x\n// Runtime: node\n// Governing contract: x\n";
const PII = "# AGENTS\n\n## PII\n\n| Data | Where | Notes |\n|---|---|---|\n";

function put(path, text = "") {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

// A service already in the target shape.
const good = "services/care/good";
put(`${good}/encore.service.ts`, `${HEADER}export {};\n`);
for (const doc of ["README.md", "CHANGELOG.md"]) put(`${good}/${doc}`, "# x\n");
put(`${good}/AGENTS.md`, PII);
put(
  `${good}/src/modules/people/actions/add-person.action.ts`,
  `${HEADER}/** Adds a person. */\nexport const addPerson = 1;\n`,
);
put(`${good}/src/modules/people/actions/__tests__/add-person.test.ts`, "export {};\n");

// A flat service: code at the root, a test beside the code, a PascalCase file.
const flat = "services/care/flat";
put(`${flat}/encore.service.ts`, "export {};\n");
put(`${flat}/api.ts`, "export const a = 1;\n");
put(`${flat}/api.test.ts`, "export {};\n");
put(`${flat}/README.md`, "# x\n");
put(`${flat}/AGENTS.md`, "# no pii here\n");

// A Python worker and the console, which another lane owns.
put("workers/py/pyproject.toml", "[project]\n");
put("workers/py/README.md", "# x\n");
put("apps/console/package.json", "{}");

const rows = Object.fromEntries(checkUnits({ root }).map((r) => [r.unit, r]));
const status = (unit, id) => rows[unit].results.find((r) => r.id === id)?.status;

test("a service in the target shape fails nothing", () => {
  assert.deepEqual(rows["services/care/good"].failing, []);
  assert.equal(status("services/care/good", "src-modules"), "pass");
  assert.equal(status("services/care/good", "kind-suffix"), "pass");
});

test("a flat service fails on layout, tests, docs and headers", () => {
  const failing = rows["services/care/flat"].failing;
  for (const id of [
    "changelog",
    "pii",
    "src-modules",
    "root-clean",
    "tests-placement",
    "headers",
  ]) {
    assert.ok(failing.includes(id), `${id} should fail, got ${failing}`);
  }
});

test("rules that wait for the pilot are pending, not failed", () => {
  for (const id of ["tsconfig-role", "turbo-jsonc", "package-json"]) {
    assert.equal(status("services/care/flat", id), "pending");
  }
  assert.ok(!rows["services/care/flat"].failing.includes("tsconfig-role"));
});

test("a Python worker has no package.json, tsconfig or turbo file to fail", () => {
  for (const id of ["package-json", "tsconfig-role", "turbo-jsonc"])
    assert.equal(status("workers/py", id), "n/a");
});

test("a unit another lane owns is listed and carries its owner", () => {
  assert.equal(rows["apps/console"].owner, "console-revamp");
});
