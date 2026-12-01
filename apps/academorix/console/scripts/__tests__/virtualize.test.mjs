import assert from "assert";

// @ts-check
/** @param {number} count */
const virtualize = (await import("../../src/components/dashboard/crud/virtualize.ts"))
  .shouldVirtualize;
const ROW_HEIGHT = (await import("../../src/components/dashboard/crud/virtualize.ts")).ROW_HEIGHT;
const VIRTUALIZE_ABOVE = (await import("../../src/components/dashboard/crud/virtualize.ts"))
  .VIRTUALIZE_ABOVE;

console.log("virtualize.test: 50 rows do not virtualise");
assert.strictEqual(virtualize(50), false, "50 rows should NOT virtualise");

console.log("virtualize.test: 51 rows virtualise");
assert.strictEqual(virtualize(51), true, "51 rows should virtualise");

console.log("virtualize.test: row heights are fixed numbers");
assert.strictEqual(typeof ROW_HEIGHT.comfortable, "number", "comfortable height must be a number");
assert.strictEqual(typeof ROW_HEIGHT.compact, "number", "compact height must be a number");
assert.strictEqual(ROW_HEIGHT.comfortable, 48, "comfortable height must be 48");
assert.strictEqual(ROW_HEIGHT.compact, 36, "compact height must be 36");

console.log("virtualize.test: VIRTUALIZE_ABOVE is 50");
assert.strictEqual(VIRTUALIZE_ABOVE, 50, "VIRTUALIZE_ABOVE must be 50");

console.log("✓ virtualize.test passed");
