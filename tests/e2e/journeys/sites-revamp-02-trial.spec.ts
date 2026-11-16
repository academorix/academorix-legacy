import { expect, test } from "@playwright/test";

import { ELITE_SITE, refuseOutside } from "../support/sites-revamp/env";

/*
 * Sites revamp, journey 2: a family books a trial. The public site only hands off (it collects
 * nothing): /trial lists the dates, a place card filters them, a picked date leaves to the
 * academy's own booking link. The leaving link is asserted, never followed.
 */

/** An outside link in the page body that is not a map: the academy's booking link. */
const BOOKING_LINK = 'main a[target="_blank"][href^="https://"]:not([href*="google.com/maps"])';

test.describe("book a trial", () => {
  test("/trial lists dates and a place card narrows them", async ({ page }) => {
    await page.goto(`${ELITE_SITE}/trial`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Book a trial session" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Trial dates" })).toBeVisible();

    const places = page.locator('a.st-daycard[href^="/trial/at/"]');
    const count = await places.count();
    test.skip(count < 2, "the academy's trial dates are at one place only: no place filter to try");

    const everywhere = page.getByRole("link", { name: /^All places/ });
    await expect(everywhere).toHaveAttribute("aria-current", "true");

    const pitch = places.first();
    const placeName = (await pitch.locator("b").first().textContent())?.trim() ?? "";
    await pitch.click();
    await expect(page).toHaveURL(/\/trial\/at\/[^/?]+$/);
    await expect(page.getByRole("link", { name: new RegExp(`^${placeName}`) })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(page.getByRole("heading", { name: new RegExp(placeName) })).toBeVisible();
  });

  test("a date with no online booking says how to book, with real contact links", async ({
    page,
  }) => {
    await page.goto(`${ELITE_SITE}/trial`);
    const hasLink = (await page.locator(BOOKING_LINK).count()) > 0;
    test.skip(hasLink, "this academy has a booking link: see the hand-off test");
    await expect(page.getByText(/takes bookings by phone or email/)).toBeVisible();
    await expect(page.getByRole("link", { name: /^\+971/ }).first()).toHaveAttribute(
      "href",
      /^tel:\+971/,
    );
    await expect(page.getByRole("link", { name: /\.example$/ }).first()).toHaveAttribute(
      "href",
      /^mailto:.+\.example$/,
    );
  });

  test("a picked date leaves to the academy's booking link (href asserted, not followed)", async ({
    page,
  }) => {
    const outside = await refuseOutside(page, ELITE_SITE);
    await page.goto(`${ELITE_SITE}/trial`);
    const dates = page.locator('#bk-dates a[href^="/trial/date/"]');
    test.skip(
      (await dates.count()) === 0,
      "no date can be picked: neither the sample nor the seed gives the trials section an external " +
        'booking link (their `booking.href` is "/trial", which is the page itself). It runs once a ' +
        "trials section carries e.g. https://book.elite.example/trial",
    );

    await dates.first().click();
    await expect(page).toHaveURL(/\/trial\/date\/[^/?]+$/);
    await expect(page.getByText(/Step 2 of 2|2 of 2/)).toBeVisible();

    const leave = page.locator(BOOKING_LINK).first();
    await expect(leave).toHaveAttribute("href", /^https:\/\//);
    await expect(leave).toHaveAttribute("rel", /noopener/);
    await expect(leave).toHaveAccessibleName(/opens in a new tab/);
    const href = await leave.getAttribute("href");
    expect(new URL(href ?? "").origin).not.toBe(new URL(ELITE_SITE).origin);
    expect(outside, "the journey never followed the link").toEqual([]);
  });
});
