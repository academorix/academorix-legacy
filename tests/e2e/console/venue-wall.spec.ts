import { expect, test } from "../support/console-test";
import { MARINA, venueByName } from "./venue-support";

/*
 * The wall (/venue/wall?venue=<id>): the venue live on a big screen. The route exists, so a missing page fails here.
 * It asserts the page loads for a venue of the academy, shows that venue and throws no uncaught error (the shared
 * `pageErrors` fixture).
 */

test("the wall opens for a venue of the academy", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the wall draws in 3D, which needs software WebGL");
  const venue = await venueByName(page, MARINA);
  const path = `/venue/wall?venue=${encodeURIComponent(venue.venueId)}`;
  await page.goto(path);

  // the route exists: a missing page would fail here, not skip
  await expect(page.getByTestId("venue-wall")).toBeVisible();
  await expect(page).toHaveURL(/\/venue\/wall\?/);
  await expect(page).toHaveURL(new RegExp(`[?&]venue=${venue.venueId}(&|$)`));
  await expect(page.getByText(MARINA).first()).toBeVisible();
});
