import { expect, openConsole, test } from "../support/console-test";

/*
 * ACA-2371: Your settings > Appearance shows one switch style (the settings-row switch: the
 * label at the start, one switch size at the end of the row), the override row says "Override
 * the default", and the General page's section tabs never run under the window's close button.
 */

test.describe("settings: one switch style, tabs clear of the close button (owner)", () => {
  test("Appearance: every switch is the same size, at the end of its row", async ({ page }) => {
    await openConsole(page, "/settings/you/appearance");
    const body = page.getByTestId("settings-window-body");
    await expect(body).toBeVisible();
    const controls = body.locator(".switch__control");
    await expect(controls.first()).toBeVisible();
    const count = await controls.count();
    expect(count).toBeGreaterThan(1);
    const first = (await controls.first().boundingBox())!;
    for (let i = 0; i < count; i++) {
      const control = controls.nth(i);
      if (!(await control.isVisible())) continue;
      const box = (await control.boundingBox())!;
      expect(Math.round(box.width)).toBe(Math.round(first.width));
      expect(Math.round(box.height)).toBe(Math.round(first.height));
      // The switch closes its row: nothing of the row lies after it.
      const row = (await control.locator("xpath=ancestor::label[1]").boundingBox())!;
      expect(row.x + row.width - (box.x + box.width)).toBeLessThan(2);
    }
    await expect(body.getByText("Override Default's value")).toHaveCount(0);
  });

  test("Framework rows: the Calendar switch closes its row, the info icon clears it", async ({
    page,
  }) => {
    await openConsole(page, "/settings/general");
    const body = page.getByTestId("settings-window-body");
    const label = body.locator("label", { hasText: "Busy blocks on the agenda" }).first();
    await expect(label).toBeVisible();
    const control = label.locator(".switch__control");
    const c = (await control.boundingBox())!;
    const row = (await label
      .locator("xpath=ancestor::*[contains(@class,'relative')][1]")
      .boundingBox())!;
    const l = (await label.boundingBox())!;
    // The label fills its row (it is not shrunk to its text) and the switch ends it.
    expect(Math.abs(l.x + l.width - (row.x + row.width))).toBeLessThan(2);
    expect(l.x + l.width - (c.x + c.width)).toBeLessThan(2);
    // The info icon, when the row has one, never lies over the switch.
    const info = label
      .locator("xpath=ancestor::*[contains(@class,'relative')][1]")
      .getByRole("button");
    if (await info.count()) {
      const i = (await info.first().boundingBox())!;
      const overlaps =
        i.x < c.x + c.width && c.x < i.x + i.width && i.y < c.y + c.height && c.y < i.y + i.height;
      expect(overlaps).toBe(false);
    }
  });

  test("General: the last section tab scrolls clear of the close button", async ({ page }) => {
    await openConsole(page, "/settings/organization");
    const window = page.getByTestId("settings-window");
    await expect(window).toBeVisible();
    const tabs = window.getByRole("navigation", { name: /sections/i }).getByRole("list");
    await expect(tabs).toBeVisible();
    await tabs.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    const last = (await tabs.getByRole("link").last().boundingBox())!;
    const close = (await window.getByRole("button", { name: "Close settings" }).boundingBox())!;
    const overlaps =
      last.x < close.x + close.width &&
      close.x < last.x + last.width &&
      last.y < close.y + close.height &&
      close.y < last.y + last.height;
    expect(overlaps).toBe(false);
  });
});
