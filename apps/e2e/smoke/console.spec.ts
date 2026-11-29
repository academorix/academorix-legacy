import { expect, test } from "@playwright/test";

import { horizontalOverflow, openConsole, useLocale } from "../support/live/ui";
import { statePath } from "./support/env";

// Read-only: signed-in sessions come from auth.setup.ts; nothing here writes.
const PAGES: Array<[path: string, name: string]> = [
  ["/", "dashboard"],
  ["/people/athletes", "athletes"],
  ["/schedule/calendar", "schedule"],
  ["/finance/invoices", "invoices"],
];

test.describe("console, smoke user", () => {
  test.use({ storageState: statePath("user"), viewport: { width: 1440, height: 900 } });

  for (const [path, name] of PAGES)
    test(`${name} renders`, async ({ page }) => {
      await openConsole(page, path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await expect(page.getByTestId("no-access")).toHaveCount(0);
    });

  test("⌘K opens the command center", async ({ page }) => {
    await openConsole(page, "/");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog", { name: "Jump to a section" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Jump to a section" })).toBeHidden();
  });
});

test.describe("console, Arabic RTL", () => {
  test.use({ storageState: statePath("user"), viewport: { width: 1440, height: 900 } });

  for (const [path, name] of PAGES.slice(0, 3))
    test(`${name} is dir=rtl without horizontal scroll`, async ({ page }) => {
      await useLocale(page, "ar");
      await openConsole(page, path);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    });
});

test.describe("console, smoke coach", () => {
  test.use({ storageState: statePath("coach") });

  test("medical status shows no clinical detail", async ({ page }) => {
    await openConsole(page, "/health/medical");
    const note = page.getByTestId("no-access");
    await expect(note).toBeVisible();
    await expect(note).toContainText("Your role can't see");
    await expect(page.getByRole("grid")).toHaveCount(0);
    await expect(page.getByText(/allerg|diagnos|medication|condition/i)).toHaveCount(0);
  });
});
