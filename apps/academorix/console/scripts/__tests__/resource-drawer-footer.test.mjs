import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * ResourceDrawer's `footerEnd` ("custom buttons before the primary") was accepted and never drawn,
 * so the till receipt's Print button and resource-detail's actions never showed. Both footers (the
 * phone sheet and the side drawer) draw it before the primary, and it alone is enough to show the
 * footer.
 */
const src = readFileSync(
  new URL("../../src/components/dashboard/drawer/resource-drawer.tsx", import.meta.url),
  "utf8",
);

test("both drawer footers draw footerEnd before the primary", () => {
  const placed = src.match(/\{footerEnd\}\s*\{primary \? <ActionButton primary/g) ?? [];
  assert.equal(placed.length, 2);
});

test("footerEnd alone shows the footer", () => {
  assert.match(src, /hasFooter = Boolean\([^)]*footerEnd/);
});
