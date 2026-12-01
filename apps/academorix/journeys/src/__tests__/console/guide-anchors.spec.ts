// The generated manifest itself (type-only imports), so the spec and the Sidekick share names.
import { GUIDE_MANIFEST } from "../../../../../../packages/academorix/domain/src/core/generated/guide-manifest";

import { expect, openConsole, test } from "../support/console-test";

/*
 * Guide anchors (plan ai-full-scope §15): the anchors the Sidekick composes guides from, found the
 * same way the guide player and AI spotlight find them (`[data-guide-id=…]`). A renamed or removed
 * anchor fails here and in the manifest drift check (packages/academorix/cli/src/core/scripts/gen/guide-anchors-gen.script.mjs --check),
 * so a saved guide can't silently point at nothing.
 */

const anchor = (id: string) => `[data-guide-id="${id}"]`;

test.describe("guide anchors (owner)", () => {
  test("the header anchors the welcome tour spotlights are on every page", async ({ page }) => {
    await openConsole(page, "/");
    for (const id of ["header.search", "header.help", "header.assistant"]) {
      expect(GUIDE_MANIFEST[id]?.apps).toContain("console");
      await expect(page.locator(anchor(id)).first()).toBeVisible();
    }
  });

  test("the invoices page carries its anchors (new, filter, a row)", async ({ page }) => {
    await openConsole(page, "/finance/invoices");
    for (const id of ["invoices.new", "invoices.statusFilter", "invoices.row"]) {
      expect(GUIDE_MANIFEST[id]?.route).toBe("finance.invoices");
      await expect(page.locator(anchor(id)).first()).toBeVisible();
    }
    // Send reminder is a write control: a guide waits for the person's press on it.
    expect(GUIDE_MANIFEST["invoices.sendReminder"]?.write).toBe(true);
  });

  test("sidebar entries are nav anchors for registered routes", async ({ page }) => {
    await openConsole(page, "/finance/invoices");
    await expect(page.locator(anchor("nav.finance.invoices")).first()).toBeAttached();
  });
});
