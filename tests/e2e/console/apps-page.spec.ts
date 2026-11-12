import { expect, openConsole, test } from "../support/console-test";

/*
 * X19 — /apps: a sub-page with four cards (desktop app, phone app, front desk, stay signed in
 * everywhere). In the browser the front-desk card offers the check-in station as a link to
 * /front-desk/kiosk (the desktop window opens it in its own window instead; out of scope here).
 */

const CARDS = ["Desktop app", "Phone app", "Front desk", "Stay signed in everywhere"];

test.describe("the Apps page", () => {
  test("renders its four cards", async ({ page }) => {
    await openConsole(page, "/apps");
    await expect(page.getByRole("heading", { name: "Academorix on every device" })).toBeVisible();
    const cards = page.getByRole("list", { name: "The Academorix apps" });
    // The cards are the list's own items (a card's sample may hold a list of its own).
    await expect(cards.locator(":scope > li")).toHaveCount(4);
    for (const title of CARDS) {
      const heading = cards.getByRole("heading", { name: title, level: 3 });
      await expect(heading).toBeVisible();
      // The card's illustration never squeezes its title to a word per line.
      const box = (await heading.boundingBox())!;
      expect(box.width, `${title}: title width`).toBeGreaterThan(120);
    }
  });

  test.describe("as front desk", () => {
    test.use({ persona: "frontDesk" });

    test("the front-desk card links to the check-in station", async ({ page }) => {
      await openConsole(page, "/apps");
      const card = page
        .getByRole("listitem")
        .filter({ has: page.getByRole("heading", { name: "Front desk", level: 3 }) });
      const station = card.getByRole("link", { name: "Open the check-in station" });
      await expect(station).toBeVisible();
      await expect(station).toHaveAttribute("href", /\/front-desk\/kiosk$/);
    });
  });
});
