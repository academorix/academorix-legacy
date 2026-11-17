import type { Page } from "@playwright/test";

import { expect, test } from "../support/console-test";
import { clearVenueChoices, MARINA, chooseVenue, modeRadio, openLive } from "./venue-support";

/*
 * Speed smoke (VENUE-3D-REQUIREMENTS 9.2 T5, G9, G12). Chromium only: it needs software WebGL.
 *
 * What is asserted here is a SMOKE test, not the target. CI renders in software (SwiftShader), on a shared
 * runner with the page's other work running, so there are no timing bars on purpose (they flaked in review):
 *   - the campus sample (30 spaces, three buildings) builds, and the bench shows its build time (the "under a
 *     second" bar is asserted in the engine's Node test, `build.test.ts`, where no renderer is involved);
 *   - the bench's frame-rate measure (four seconds) answers with a median above zero.
 * The real targets are 50 frames a second on a laptop and 30 on a mid-range phone. They are measured on
 * devices (the bench's "Measure for 4 seconds" on a laptop, each release on a mid-range phone, step 8) and
 * recorded with the release; a green run here says only that 3D is not broken.
 *
 * It also proves the 3D code loads only when 3D is opened (G12): the live page in Plan fetches no script
 * that holds three.js, and choosing 3D fetches one.
 */

test.beforeEach(({ browserName }) => {
  test.skip(
    browserName !== "chromium",
    "3D needs software WebGL, which only the Chromium project has",
  );
});

test("the campus builds and the bench measures a frame rate in software WebGL", async ({
  page,
}) => {
  await page.goto("/academy/facilities/venue-bench?venue=sample:campus&view=3d");
  await expect(page.getByTestId("venue-bench")).toBeVisible();
  await expect(page.getByTestId("venue-picker")).toHaveText("Sports Campus");

  // the scene numbers appear once the model is built
  const numbers = page.getByTestId("scene-numbers");
  await expect(numbers).toContainText(/Built in\s*\d+\s*ms/);
  const buildMs = Number(/Built in\s*(\d+)\s*ms/.exec((await numbers.textContent()) ?? "")?.[1]);
  // numbers, not bars: software WebGL on a shared runner is too uneven for a hard limit (the campus build under a
  // second is asserted in the engine's Node test; 50 and 30 frames a second are measured on real devices)
  expect(buildMs, "the campus scene build, ms").toBeGreaterThan(0);

  // the bench's frame-rate measure: four seconds, then "Median N frames a second, worst second M."
  await page.getByRole("button", { name: "Measure for 4 seconds" }).click();
  const measured = page.getByRole("status").filter({ hasText: /^Median \d+ frames a second/ });
  await expect(measured).toBeVisible({ timeout: 30_000 });
  const m = /Median (\d+) frames a second, worst second (\d+)/.exec(
    (await measured.textContent()) ?? "",
  );
  expect(m, "the bench's frame-rate sentence").not.toBeNull();
  const median = Number(m![1]);
  expect(
    median,
    `median frames a second in software WebGL (worst second ${m![2]})`,
  ).toBeGreaterThan(0);
});

/** The scripts a page fetches, each with whether it holds three.js (the renderer class name is in its text). */
function watchScripts(page: Page) {
  const seen: Promise<{ url: string; three: boolean }>[] = [];
  page.on("response", (r) => {
    if (r.request().resourceType() !== "script") return;
    seen.push(
      r.text().then(
        (body) => ({ url: r.url(), three: body.includes("WebGLRenderer") }),
        () => ({ url: r.url(), three: false }),
      ),
    );
  });
  return async () => Promise.all(seen);
}

test("the 3D code loads only when 3D is opened", async ({ page }) => {
  const scripts = watchScripts(page);
  // Plan first: reduced motion and no stored choice
  await page.emulateMedia({ reducedMotion: "reduce" });
  await clearVenueChoices(page);
  await openLive(page);
  await chooseVenue(page, MARINA);
  await expect(modeRadio(page, "Plan")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("space-row-pool")).toBeVisible();
  const planOnly = await scripts();
  expect(
    planOnly.filter((s) => s.three).map((s) => s.url),
    "scripts holding three.js fetched while only the Plan was open",
  ).toEqual([]);

  // open 3D: the chunk arrives now
  await modeRadio(page, "3D").click();
  await expect(page.getByTestId("venue-quality")).toBeVisible();
  await expect
    .poll(async () => (await scripts()).some((s) => s.three), {
      message: "a script with three.js was fetched",
    })
    .toBe(true);
});
