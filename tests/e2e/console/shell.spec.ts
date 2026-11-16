import { expect, openConsole, test } from "../support/console-test";
import { openList, picker } from "../support/ui";

test.describe("console shell (owner)", () => {
  test("Privacy choices in the account menu reopens the consent preferences", async ({ page }) => {
    await openConsole(page, "/");
    // auth.setup answered "Necessary only", so the card is closed until reopened.
    const card = page.locator("[data-consent-banner]");
    await expect(card).toHaveCount(0);
    await page.getByRole("button", { name: /^Account: / }).click();
    // Privacy choices is a view inside the account drawer, not the floating consent card.
    const drawer = page.getByRole("dialog", { name: /^(Account|الحساب)$/ });
    await drawer.getByTestId("account-row-privacy").click();
    const choices = drawer.getByTestId("privacy-choices-view");
    await expect(choices).toBeVisible();
    await expect(choices.getByRole("switch", { name: /^Analytics/ })).not.toBeChecked();
    await expect(card).toHaveCount(0);
    await drawer
      .getByRole("button", { name: /^(Close|إغلاق)$/ })
      .first()
      .click();
    await expect(drawer).toBeHidden();
  });

  test("the notification bell opens its inbox", async ({ page }) => {
    await openConsole(page, "/");
    const bell = page.getByRole("button", { name: /^Notifications/ });
    await expect(bell).toHaveCount(1); // one control, not a button inside a button
    await bell.click();
    const inbox = page.getByRole("dialog", { name: "Notifications" });
    await expect(inbox).toBeVisible();
    // A floating drawer (the overlay system), not a popover: Unread / All is a segment.
    await expect(inbox.getByRole("radio", { name: "Unread" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await inbox.getByRole("radio", { name: "All" }).click();
    await expect(inbox.getByRole("radio", { name: "All" })).toHaveAttribute("aria-checked", "true");
    await expect(inbox.getByRole("link", { name: "Delivery log" })).toBeVisible();
    await expect(inbox.getByRole("link", { name: "Notification settings" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Notifications" })).toBeHidden();
  });

  test("⌘K jumps to a section", async ({ page }) => {
    await openConsole(page, "/");
    // The sidebar and the header both carry the jump button; either opens the palette.
    await page.getByRole("button", { name: "Jump to a section (Command K)" }).first().click();
    const palette = page.getByRole("dialog").last();
    await expect(palette).toBeVisible();
    await page.keyboard.type("Wallets");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/wallets$/);
    await expect(page.getByRole("heading", { name: "Wallets", level: 1 })).toBeVisible();
  });
});

test.describe("families & guardians (owner)", () => {
  test("households list opens a household drawer", async ({ page }) => {
    await openConsole(page, "/people/guardians");
    await expect(
      page.getByRole("heading", { name: "Families & guardians", level: 1 }),
    ).toBeVisible();
    const grid = page.getByRole("grid", { name: "Households" });
    await expect(grid.getByRole("row").nth(1)).toBeVisible();
    await grid.getByRole("rowheader").first().click();
    const drawer = page.getByRole("dialog").last();
    await expect(drawer.getByText("Guardians · contact order")).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Open Messages" })).toBeVisible();
  });
});

test.describe("pickers are select-style triggers", () => {
  test("the header scope switcher opens a list of scopes", async ({ page }) => {
    await openConsole(page, "/people/athletes");
    const scope = picker(page, /Scope$/).first();
    await expect(scope).toBeAttached();
    await scope.focus();
    await scope.press("ArrowDown");
    const list = openList(page).last();
    await expect(list).toBeVisible();
    await expect(list.getByRole("option").first()).toBeVisible();
    await page.keyboard.press("Escape");
  });

  // Feedback #51 / #58: resizing across the 768 / 1280 px breakpoints (full screen) looped renders (React #185).
  for (const path of ["/settings/sports", "/reports?tab=reports", "/"])
    test(`${path} survives resizing across the breakpoints`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
      await page.setViewportSize({ width: 1440, height: 900 });
      await openConsole(page, path);
      for (const width of [1279, 1281, 767, 769, 1920, 700, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(150);
      }
      await expect(page.getByText("Something went wrong")).toHaveCount(0);
      expect(errors, "no render loop").toEqual([]);
    });
});
