import type { Page } from "@playwright/test";

import { expect, test } from "../support/console-test";

/*
 * The Venue bench (/academy/facilities/venue-bench, developer tools; VENUE-3D-REQUIREMENTS 9.2 T1, T4):
 * pick a sample venue, the scene builds, the bench's own checks pass, and "Click every space" finds every
 * space through the camera at its on-screen centre, as a person would. Chromium only: it needs software
 * WebGL (Playwright's headless Chromium passes --enable-unsafe-swiftshader).
 */

test.beforeEach(({ browserName }) => {
  test.skip(
    browserName !== "chromium",
    "3D needs software WebGL, which only the Chromium project has",
  );
});

/** Samples with their labels in the bench's picker (packages/academorix/venue/src/samples/index.ts). */
const SAMPLES = [
  { key: "downtown", label: "Downtown Sports Park" },
  { key: "marina", label: "Marina Aquatics Centre" },
  { key: "dojo", label: "Corner Dojo" },
  { key: "campus", label: "Sports Campus" },
] as const;

async function openBench(page: Page) {
  await page.goto("/academy/facilities/venue-bench");
  await expect(page.getByTestId("venue-bench")).toBeVisible();
}

test.describe("Venue bench", () => {
  test("opens on a sample with the scene built", async ({ page }) => {
    await openBench(page);
    // no venue in the address: the first sample, Plan and 3D side by side
    await expect(page.getByTestId("venue-picker")).toHaveText("Downtown Sports Park");
    await expect(page.getByTestId("scene-numbers")).toContainText(/Built in\s*\d+\s*ms/);
    await expect(page.getByTestId("check-tally")).toContainText(/0 failed/);
  });

  for (const sample of SAMPLES) {
    test(`the ${sample.label} sample builds and its click test passes`, async ({ page }) => {
      await openBench(page);
      await page.getByTestId("venue-picker").click();
      await page.getByRole("menuitem", { name: new RegExp(`^${sample.label}\\s*Sample$`) }).click();
      await expect(page).toHaveURL(new RegExp(`[?&]venue=sample(:|%3A)${sample.key}(&|$)`));
      await expect(page.getByTestId("venue-picker")).toHaveText(sample.label);

      // the scene builds (the numbers appear once the model is built) and the checks have nothing failing
      await expect(page.getByTestId("scene-numbers")).toContainText(/Built in\s*\d+\s*ms/);
      await expect(page.getByTestId("check-tally")).toContainText(/0 failed/);

      // click every space through the camera: all of them are found
      const click = page.getByTestId("click-test");
      await expect(click).toBeEnabled();
      await click.click();
      const result = page.getByTestId("click-result");
      await expect(result).toBeVisible();
      const text = (await result.textContent()) ?? "";
      const m = /(\d+) of (\d+) spaces found/.exec(text);
      expect(m, `click result "${text}"`).not.toBeNull();
      const [found, tested] = [Number(m![1]), Number(m![2])];
      expect(tested).toBeGreaterThan(0);
      expect(found, `spaces found of ${tested}: ${text}`).toBe(tested);
      await expect(result).not.toContainText("Not found");
    });
  }

  test("choosing a space in the list opens Details with its size", async ({ page }) => {
    await openBench(page);
    await page.getByTestId("space-row-padel-1").click();
    await expect(page.getByRole("tab", { name: "Details" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByTestId("space-details")).toContainText("20 x 10 m");
    await expect(page).toHaveURL(/[?&]space=padel-1(&|$)/);
    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/[?&]space=/);
  });
});
