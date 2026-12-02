import assert from "node:assert/strict";
import { test } from "node:test";
import { main } from "../../../src/core/functions/run.function.mjs";
import { captureIo, tempRepo } from "../../../src/testing/index.mjs";

test("meta list prints every registered command", async () => {
  const cap = captureIo();
  assert.equal(await main(["meta", "list"], { io: cap.io, repoRoot: tempRepo() }), 0);
  const rows = JSON.parse(cap.out.join("\n"));
  assert.ok(rows.some((r) => r.group === "structure" && r.name === "check"));
});
