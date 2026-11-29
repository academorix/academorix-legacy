import assert from "node:assert/strict";
import { test } from "node:test";

import { erasureReceipts, erasureStages } from "../erasure-model.ts";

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

test("receipts show only while erasing or erased, sorted, out of the expected services", () => {
  assert.equal(erasureReceipts({ status: "closing", ...base }), null);
  const r = erasureReceipts({
    status: "erasing",
    ...base,
    expectedServices: 3,
    receipts: [
      { service: "people", handledAt: "2026-02-01T10:00:00Z", retained: [] },
      { service: "commerce", handledAt: "2026-02-01T09:00:00Z", retained: ["invoices"] },
    ],
  })!;
  assert.equal(r.done, 2);
  assert.equal(r.total, 3);
  assert.deepEqual(
    r.rows.map((x) => x.service),
    ["commerce", "people"],
  );
});
test("erased is dated by the last receipt the server gave", () => {
  const s = erasureStages({
    status: "erased",
    ...base,
    receipts: [
      { service: "a", handledAt: "2026-02-01T09:00:00Z", retained: [] },
      { service: "b", handledAt: "2026-02-02T09:00:00Z", retained: [] },
    ],
  })!;
  assert.equal(s[2]!.at, "2026-02-02T09:00:00Z");
});
