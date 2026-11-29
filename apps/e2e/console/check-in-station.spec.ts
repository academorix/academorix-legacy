import { expect, openConsole, test } from "../support/console-test";

/*
 * 3D.7 — the check-in station page (/front-desk/kiosk) in the BROWSER: front desk opens it from
 * the front desk's "Check-in station" button and gets the first-run PIN set-up; a coach is
 * refused. The desktop window (src-tauri kiosk.rs) is out of scope until the desktop branch merges.
 * Front desk opens it the way staff do: a station with no PIN on the device signs out unless it
 * was opened on purpose a moment ago (review L2: the press leaves a short-lived note,
 * lib/kiosk-lock.ts). A coach typing the address is stopped by the console's access map before
 * the station renders (the same refusal as the reception page).
 */

test.describe("the check-in station", () => {
  test.describe("as front desk", () => {
    test.use({ persona: "frontDesk" });

    test("opens from the front desk on the first-run PIN set-up", async ({ page }) => {
      await openConsole(page, "/front-desk");
      await page.getByRole("button", { name: "Check-in station", exact: true }).click();
      await page.waitForURL(/\/front-desk\/kiosk$/);
      await expect(
        page.getByRole("heading", { name: "Set a PIN for this station", level: 1 }),
      ).toBeVisible();
      await expect(page.getByRole("group", { name: "PIN keypad" })).toBeVisible();
      await expect(page.getByText("Your role can't use the check-in station.")).toHaveCount(0);
      // A full-screen page: no console navigation around it.
      await expect(page.getByRole("complementary", { name: "Console navigation" })).toHaveCount(0);
    });
  });

  test.describe("as a coach", () => {
    test.use({ persona: "consoleCoach" });

    test("is refused", async ({ page }) => {
      await page.goto("/front-desk/kiosk");
      await expect(page).toHaveURL(/\/front-desk\/kiosk$/);
      await expect(
        page.getByText(/Your role can't (see reception|use the check-in station)/),
      ).toBeVisible();
      await expect(page.getByRole("heading", { name: "Set a PIN for this station" })).toHaveCount(
        0,
      );
      await expect(page.getByText("Scan a code to check in")).toHaveCount(0);
    });
  });
});
