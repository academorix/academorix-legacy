import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * react/refs in the studio context menu: the element to give focus back to on close was written
 * into a ref while rendering. It is captured once in the first render's state initialiser (the
 * same moment, before any effect moves focus into the menu), and the close effect restores it.
 */
const src = readFileSync(
  new URL("../../src/components/studio/studio-context-menu.tsx", import.meta.url),
  "utf8",
);

test("the focused element is captured in a state initialiser, not a ref written while rendering", () => {
  assert.match(src, /const \[lastFocused\] = useState\(\(\) =>/);
  assert.doesNotMatch(src, /lastFocusedRef/);
});

test("closing the menu gives focus back to that element if it is still on the page", () => {
  assert.match(src, /if \(lastFocused && lastFocused\.isConnected\) lastFocused\.focus\(\);/);
});
