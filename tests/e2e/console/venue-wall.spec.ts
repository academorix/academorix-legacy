import { expect, test } from "../support/console-test";
import { MARINA, venueByName } from "./venue-support";

/*
 * The wall (/venue/wall?venue=<id>): the venue live on a big screen. Another worker adds the route, so this
 * spec skips itself, with its reason, while the console still answers "Page not found" for it (the SPA
 * answers 200 for every path; the console's own NotFound page is the 404). Once the route exists it asserts
 * the page loads for a venue of the academy, shows that venue and throws no uncaught error (the shared
 * `pageErrors` fixture). Add the wall's own data-testids here when it lands.
 */

test("the wall opens for a venue of the academy", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the wall draws in 3D, which needs software WebGL");
  const venue = await venueByName(page, MARINA);
  const path = `/venue/wall?venue=${encodeURIComponent(venue.venueId)}`;
  await page.goto(path);

  const notFound = page.getByText("Nothing lives here");
  const missing = await notFound.waitFor({ state: "visible", timeout: 10_000 }).then(
    () => true,
    () => false,
  );
  test.skip(
    missing,
    "/venue/wall is not in the console yet: the console answered Page not found (404)",
  );

  await expect(page).toHaveURL(/\/venue\/wall\?/);
  await expect(page).toHaveURL(new RegExp(`[?&]venue=${venue.venueId}(&|$)`));
  await expect(page.getByText(MARINA).first()).toBeVisible();
});
