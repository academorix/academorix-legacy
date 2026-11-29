// The docs move as applied in this tree (Window B, ACA-2841): what the map promised is what the tree holds.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as config from "../../src/config/structure/docs-homes.config.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const plan = JSON.parse(readFileSync(join(REPO, ".generated/structure/docs.json"), "utf8"));

test("every moved file is at its new home and no old path is left, except the ADRs", () => {
  for (const [from, e] of Object.entries(plan.files)) {
    assert.equal(existsSync(join(REPO, from)), false, `${from} is still there`);
    if (e.to) assert.ok(existsSync(join(REPO, e.to)), `${e.to} is missing`);
  }
  assert.ok(existsSync(join(REPO, "docs/adr")), "docs/adr stays");
  for (const gone of ["plans", "history"])
    assert.equal(existsSync(join(REPO, "docs", gone)), false, `docs/${gone} is still there`);
});

test("every referencer of a kept file exists and names the kept file's new home", () => {
  for (const r of config.RESCUES)
    for (const file of r.referencedBy) {
      assert.ok(existsSync(join(REPO, file)), `${file} (references ${r.from}) is missing`);
      assert.ok(
        readFileSync(join(REPO, file), "utf8").includes(r.to),
        `${file} does not name ${r.to}`,
      );
    }
});
