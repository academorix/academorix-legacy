import assert from "node:assert/strict";
import { test } from "node:test";

import { erasureStages } from "./erasure-model.ts";

const base = { closingAt: "2026-01-01", eraseAfter: "2026-01-31" };

test("active academy has no stages", () => {
  assert.equal(erasureStages({ status: "active", ...base }), null);
});
test("closing is current, rest upcoming", () => {
  const s = erasureStages({ status: "closing", ...base })!;
  assert.deepEqual(
    s.map((x) => x.state),
    ["current", "upcoming", "upcoming"],
  );
  assert.equal(s[1]!.at, "2026-01-31");
});
test("erased is all done", () => {
  const s = erasureStages({ status: "erased", ...base })!;
  assert.ok(s.every((x) => x.state === "done"));
});
