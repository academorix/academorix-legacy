import type { Page } from "@playwright/test";

import { expect, openConsole, test } from "../support/console-test";

/*
 * ACA-2372: a person's colour preset recolours their accent surfaces only. The page, the chart
 * series and the status colours stay the academy's, and so do the Branding preview's controls.
 * The test puts the person's colour back to "Academy" whatever happens.
 */

const TOKENS = ["--accent", "--background", "--chart-3", "--chart-accent", "--success"] as const;

async function tokens(page: Page) {
  return page.evaluate(
    (names) => {
      const s = getComputedStyle(document.documentElement);
      return Object.fromEntries(names.map((n) => [n, s.getPropertyValue(n).trim()]));
    },
    TOKENS as unknown as string[],
  );
}

async function pickColour(page: Page, name: RegExp) {
  await page.getByRole("button", { name: "Edit appearance" }).click();
  const dialog = page.getByRole("dialog", { name: "Appearance", exact: true });
  await dialog.getByRole("radio", { name }).check();
  await dialog.getByRole("button", { name: /close/i }).first().click();
  await expect(dialog).toBeHidden();
}

test.describe("a personal colour stays on the person's accent surfaces (owner)", () => {
  test("Cobalt moves the accent, never the page, the charts or the status colours", async ({
    page,
  }) => {
    await openConsole(page, "/settings/you/appearance");
    await expect(page.getByTestId("settings-window-body")).toBeVisible();
    const before = await tokens(page);
    try {
      await pickColour(page, /^Cobalt/);
      await expect.poll(async () => (await tokens(page))["--accent"]).not.toBe(before["--accent"]);
      const after = await tokens(page);
      expect(after["--background"]).toBe(before["--background"]);
      expect(after["--chart-accent"]).toBe(before["--chart-accent"]);
      expect(after["--success"]).toBe(before["--success"]);
      // Chart series follow the academy's accent, not the person's.
      const chart = await page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.color = "var(--chart-3)";
        document.body.append(probe);
        const c = getComputedStyle(probe).color;
        probe.style.color = "var(--chart-accent)";
        const a = getComputedStyle(probe).color;
        probe.remove();
        return { c, a };
      });
      expect(chart.c).toBe(chart.a);
      // The Branding preview's own tabs and switch wear the academy's accent, not Cobalt.
      await openConsole(page, "/settings/branding");
      const preview = page.getByTestId("branding-preview");
      await expect(preview).toBeVisible();
      const previewAccent = await preview.evaluate((el) =>
        getComputedStyle(el).getPropertyValue("--accent").trim(),
      );
      expect(previewAccent).toBe(before["--accent"]);
    } finally {
      await openConsole(page, "/settings/you/appearance");
      await pickColour(page, /^Academy/);
    }
  });
});
