// Academorix file contract:
// Purpose: proves database discovery follows the declaration, not the file name or depth, and fails below its floor.
// Boundary: builds a throwaway repository under the OS temp directory; the one real-repository test only counts names.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md (section 8, decision 1)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  databaseNames,
  declaredDatabases,
  MIN_DATABASES,
} from "../../src/core/api/functions/encore-databases.function.mjs";

const root = mkdtempSync(join(tmpdir(), "encore-databases-"));
after(() => rmSync(root, { recursive: true, force: true }));
const put = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

put(
  "services/academorix/care/medical/src/infra/database.ts",
  'export const db = new SQLDatabase("medical", { migrations: "./migrations" });\n',
);
put(
  "services/academorix/care/safety/src/config/safety.config.ts",
  'export const db = new SQLDatabase( "safety" , {});\n',
);
put("services/academorix/care/safety/src/__tests__/x.test.ts", 'new SQLDatabase("not_counted", {});\n');
put(
  "services/academorix/care/documents/reads.ts",
  'const other = SQLDatabase.named("medical");\nconst name = "x";\nnew SQLDatabase(name, {});\n',
);
put("services/care/node_modules/p/db.ts", 'new SQLDatabase("vendored", {});\n');

test("a database is found by its declaration at any depth, with or without spacing", () => {
  assert.deepEqual(databaseNames(root, { floor: 0 }), ["medical", "safety"]);
});

test("a reference, a non-literal name, a test and vendored code declare nothing", () => {
  const names = databaseNames(root, { floor: 0 });
  for (const wrong of ["not_counted", "vendored", "x", "name"])
    assert.ok(!names.includes(wrong), wrong);
});

test("the file of each database is reported", () => {
  const medical = declaredDatabases(root, { floor: 0 }).find((d) => d.name === "medical");
  assert.ok(medical.file.endsWith("services/academorix/care/medical/src/infra/database.ts"));
});

test("fewer databases than the floor is an error, not a smaller answer", () => {
  assert.throws(() => databaseNames(root, { floor: 3 }), /fewer than the floor of 3/);
  assert.throws(() => databaseNames(root), /fewer than the floor of 41/);
});

test("the real repository still declares at least the floor", () => {
  const real = fileURLToPath(new URL("../../../../..", import.meta.url));
  assert.ok(databaseNames(real).length >= MIN_DATABASES);
});
