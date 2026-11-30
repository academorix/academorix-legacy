// Academorix file contract:
// Purpose: proves the rehearsal's made-up files have the counts the rehearsal test asserts (40 players, 60 guardians, 6 teams, 3 coaches), no gender in the Oryx shape, and only example.test addresses.
// Boundary: pure functions and a throwaway folder under the OS temp directory; never reads an export.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/runbooks/oryx-import-rehearsal.md
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  athletesCsv,
  balancesCsv,
  guardiansCsv,
  staffCsv,
  teamsCsv,
} from "../../src/core/scripts/deploy/oryx-import-rehearsal.script.mjs";

const rows = (csv) => csv.split("\n").slice(1);

test("the counts are the rehearsal's: 40 players in 28 families, 6 teams, 3 coaches", () => {
  assert.equal(rows(athletesCsv()).length, 40);
  assert.equal(new Set(rows(athletesCsv()).map((r) => r.split(",")[6])).size, 28);
  assert.equal(rows(teamsCsv()).length, 6);
  assert.equal(rows(staffCsv()).length, 3);
});

test("60 distinct guardians: 28 first, 28 second, 4 third", () => {
  const first = rows(athletesCsv()).map((r) => r.split(",")[6]);
  const more = rows(guardiansCsv()).map((r) => r.split(",")[3]);
  assert.equal(rows(guardiansCsv()).length, 44);
  assert.equal(new Set([...first, ...more]).size, 60);
});

test("the Oryx shape has no gender; the stand-in fills it", () => {
  assert.ok(rows(athletesCsv()).every((r) => r.split(",")[3] === ""));
  assert.ok(
    rows(athletesCsv({ genderStandIn: true })).every((r) =>
      /^(male|female)$/.test(r.split(",")[3]),
    ),
  );
});

test("every address is an example.test address and amounts keep two decimals", () => {
  const all = [athletesCsv(), guardiansCsv(), staffCsv()].join("\n");
  for (const m of all.match(/[\w.+-]+@[\w.-]+/g) ?? [])
    assert.match(m, /@orx-rehearsal\.example\.test$/);
  assert.ok(
    rows(balancesCsv())
      .slice(0, 3)
      .every((r) => /,-?\d+\.\d{2},/.test(r)),
  );
});

test("the script writes the five files into the folder it is given", () => {
  const dir = mkdtempSync(join(tmpdir(), "oryx-"));
  try {
    execFileSync("node", [
      fileURLToPath(
        new URL("../../src/core/scripts/deploy/oryx-import-rehearsal.script.mjs", import.meta.url),
      ),
      "--out",
      dir,
    ]);
    assert.deepEqual(readdirSync(dir).sort(), [
      "1-staff.csv",
      "2-teams.csv",
      "3-athletes.csv",
      "4-guardians.csv",
      "5-opening-balances.csv",
    ]);
    assert.equal(readFileSync(join(dir, "2-teams.csv"), "utf8").split("\n").length, 8);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
