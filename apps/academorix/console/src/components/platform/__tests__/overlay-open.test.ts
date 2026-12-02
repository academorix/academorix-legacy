import assert from "node:assert/strict";
import { test } from "node:test";

import { MODAL_OVERLAY_SELECTOR, modalOverlayOpen } from "../overlay-open.ts";

/** A page as a list of elements (their attributes), queried with the attribute selectors used. */
type Attrs = Record<string, string>;
const page = (...elements: Attrs[]) => ({
  querySelector(selector: string) {
    const parts = selector.split(",").map((s) => [...s.matchAll(/\[([\w-]+)="([^"]*)"\]/g)]);
    const hit = elements.find((el) =>
      parts.some((conds) => conds.every(([, name, value]) => el[name!] === value)),
    );
    return (hit ?? null) as Element | null;
  },
});

test("the Assistant drawer (a HeroUI Pro Sheet, no aria-modal) counts as open", () => {
  assert.equal(modalOverlayOpen(page({ role: "dialog", "data-slot": "sheet-dialog" })), true);
});
test("HeroUI Modal, Drawer and AlertDialog count as open", () => {
  assert.equal(modalOverlayOpen(page({ role: "dialog", "data-slot": "modal-dialog" })), true);
  assert.equal(modalOverlayOpen(page({ role: "dialog", "data-slot": "drawer-dialog" })), true);
  assert.equal(
    modalOverlayOpen(page({ role: "alertdialog", "data-slot": "alert-dialog-dialog" })),
    true,
  );
});
test("an aria-modal dialog still counts", () => {
  assert.equal(modalOverlayOpen(page({ role: "dialog", "aria-modal": "true" })), true);
});
test("a non-modal dialog (an inline guide) or a plain page does not block", () => {
  assert.equal(modalOverlayOpen(page({ role: "dialog", "aria-modal": "false" })), false);
  assert.equal(modalOverlayOpen(page({ role: "region", "data-slot": "panel" })), false);
  assert.equal(modalOverlayOpen(page()), false);
});
test("no document (server render): nothing is open", () => {
  assert.equal(modalOverlayOpen(null), false);
});
test("the selector names every library dialog slot", () => {
  for (const slot of ["sheet-dialog", "modal-dialog", "drawer-dialog", "alert-dialog-dialog"])
    assert.ok(MODAL_OVERLAY_SELECTOR.includes(`"${slot}"`), slot);
});
