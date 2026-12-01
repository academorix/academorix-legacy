import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  checkMigrations,
  migrationFolders,
} from "../../src/core/scripts/check/check-migration-numbers.script.mjs";

const repo = fileURLToPath(new URL("../../../../..", import.meta.url));
const folder = (root, svc, files) => {
  const dir = join(root, "services", svc, "migrations");
  mkdirSync(dir, { recursive: true });
  for (const f of files) writeFileSync(join(dir, f), "-- test\n");
  return dir;
};
const tmp = () => mkdtempSync(join(tmpdir(), "migrations-"));

test("passes on the repository: every migration folder has unique numbers", () => {
  const { folders, problems } = checkMigrations(join(repo, "services"));
  assert.deepEqual(problems, []);
  assert.ok(folders >= 41, `${folders} folders found`);
});

test("fails on a copy of the identity folder that has the duplicate 27 (the 16 Nov merge)", () => {
  const root = tmp();
  const dir = folder(root, "id/identity", []);
  const src = join(repo, "services/platform/identity/accounts/src/database/migrations");
  cpSync(src, dir, { recursive: true });
  // The state the merge left: the realm series back on its first numbers, next to 27_operator_sign_in.
  writeFileSync(join(dir, "27_realm_sessions.up.sql"), "-- duplicate of number 27\n");
  const { problems } = checkMigrations(join(root, "services"));
  assert.equal(problems.length, 1);
  assert.match(
    problems[0],
    /number 27 \(up\) is used twice: 27_operator_sign_in\.up\.sql and 27_realm_sessions\.up\.sql/,
  );
  assert.ok(readdirSync(dir).length > 30);
});

test("a duplicate in one service is found among many clean ones; up and down of one number are fine", () => {
  const root = tmp();
  folder(root, "a/one", ["1_a.up.sql", "2_b.up.sql", "2_b.down.sql"]);
  folder(root, "b/two", ["1_x.up.sql", "1_y.up.sql"]);
  folder(root, "c/three", ["3_z.up.sql"]);
  const { folders, problems } = checkMigrations(join(root, "services"));
  assert.equal(folders, 3);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^b\/two\/migrations: number 1/);
});

test("numbers compare as numbers (07 and 7 are the same) and odd names are reported", () => {
  const root = tmp();
  folder(root, "a/one", ["7_a.up.sql", "07_b.up.sql", "notes.sql"]);
  const { problems } = checkMigrations(join(root, "services"));
  assert.equal(problems.length, 2);
  assert.ok(problems.some((p) => /used twice/.test(p)));
  assert.ok(problems.some((p) => /not named <number>_<name>/.test(p)));
  assert.deepEqual(migrationFolders(join(root, "services")).length, 1);
});
