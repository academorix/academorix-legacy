// `pnpm --filter @academorix/docs test`: the internal collection after the docs move (Window B, ACA-2841).
//   - src/internal has its index and a folder for every kind of document the map moved there
//   - nothing of the root docs/ folder is left but the ADRs, which stay where code, AGENTS.md and Linear cite them
//   - the legal texts the landing serves (generated from policies/legal) are pinned by their SHA256SUMS next to them
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { INTERNAL_DIR } from "../scripts/public-build.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(app, "../..");
const plan = JSON.parse(readFileSync(join(repo, ".generated/structure/docs.json"), "utf8"));

test("the internal collection holds its index and every kind of document the map moved", () => {
  assert.ok(existsSync(join(app, INTERNAL_DIR, "README.md")));
  const kinds = Object.entries(plan.collections)
    .filter(([, c]) => c.kind === "internal")
    .map(([name]) => name);
  assert.ok(kinds.length >= 10);
  for (const kind of kinds)
    assert.ok(existsSync(join(app, INTERNAL_DIR, kind)), `${INTERNAL_DIR}/${kind}`);
  for (const d of ["dpia-oversight.md", "dpia-video-analysis.md"])
    assert.ok(existsSync(join(app, INTERNAL_DIR, "policies", d)), d);
  assert.equal(
    existsSync(join(app, INTERNAL_DIR, "adr")),
    false,
    "the ADRs are not in the internal collection",
  );
});

test("the root docs/ folder holds only the ADRs", () => {
  assert.deepEqual(readdirSync(join(repo, "docs")), ["adr"]);
  assert.ok(
    readdirSync(join(repo, "docs/adr")).filter((f) => /^\d{4}-.+\.md$/.test(f)).length >= 70,
  );
});

test("the legal texts keep their SHA256SUMS beside them", () => {
  for (const v of ["v1.0", "v1.0.1", "v2.2"])
    assert.ok(existsSync(join(app, INTERNAL_DIR, "policies/legal", v, "SHA256SUMS")), v);
});
