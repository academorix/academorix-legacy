import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { diffLines } from "../../src/components/platform/value-diff-model.ts";

describe("diffLines", () => {
  it("counts added, removed and changed key paths", () => {
    const { counts, lines } = diffLines(
      { a: 1, b: { c: 2 }, d: [1] },
      { a: 2, b: { e: 3 }, d: [1] },
    );
    assert.deepEqual(counts, { added: 1, removed: 1, changed: 1 });
    assert.deepEqual(
      lines.map((l) => l.sign + l.path),
      ["-a", "+a", "-b.c", "+b.e"],
    );
  });
  it("reports an emptied object", () => {
    const { lines } = diffLines({ dashboards: { x: { widgets: [1] } } }, { dashboards: {} });
    assert.ok(lines.length > 0);
  });
  it("is empty for equal values", () => {
    assert.equal(diffLines({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }).lines.length, 0);
  });
});
