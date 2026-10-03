import { expect, test } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";

test.describe("landing navigation", () => {
  test("mega menu works from the keyboard", async ({ page }) => {
    await openLanding(page, "/");
    const nav = page.getByRole("navigation", { name: "Main" });
    const product = nav.getByRole("button", { name: "Product" });
    await expect(product).toHaveAttribute("aria-expanded", "false");

    await product.focus();
    await page.keyboard.press("Enter");
    await expect(product).toHaveAttribute("aria-expanded", "true");
    const panel = page.locator(`#${await product.getAttribute("aria-controls")}`);
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("link", { name: /Scheduling & attendance/ })).toBeVisible();

    // Tab moves into the open panel.
    await page.keyboard.press("Tab");
    await expect(panel.locator(":focus")).toHaveCount(1);

    // Escape closes and returns focus to the trigger.
    await page.keyboard.press("Escape");
    await expect(product).toHaveAttribute("aria-expanded", "false");
    await expect(product).toBeFocused();

    // Another trigger opens its own panel; only one is open at a time.
    const solutions = nav.getByRole("button", { name: "Solutions" });
    await solutions.focus();
    await page.keyboard.press("Enter");
    await expect(solutions).toHaveAttribute("aria-expanded", "true");
    await expect(product).toHaveAttribute("aria-expanded", "false");
  });

  test("a mega-menu link navigates", async ({ page }) => {
    await openLanding(page, "/");
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { name: "Product" })
      .click();
    await page.getByRole("link", { name: /^Platform overview/ }).click();
    await expect(page).toHaveURL(/\/features$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("/ar renders right-to-left in Arabic", async ({ page }) => {
    await openLanding(page, "/");
    // Answer the consent card first (it sits bottom-start, clear of the footer pickers).
    await declineConsent(page);
    await page
      .locator("footer")
      .getByRole("button", { name: /Language/ })
      .click();
    await page.getByRole("option", { name: "العربية" }).click();
    await expect(page).toHaveURL(/\/ar$/);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", /^ar/);
    await expect(html).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/[؀-ۿ]/);
    // The footer language picker offers English again.
    await declineConsent(page);
    await page
      .locator("footer")
      .getByRole("button", { name: /اللغة/ })
      .click();
    await expect(page.getByRole("option", { name: "English" })).toBeVisible();
  });

  test("/ar/pricing keeps the section in Arabic", async ({ page }) => {
    await openLanding(page, "/ar/pricing");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/[؀-ۿ]/);
  });

  test("the footer's Privacy choices reopens the consent preferences", async ({ page }) => {
    await openLanding(page, "/");
    const card = page.locator("[data-consent-banner]");
    await expect(card.getByRole("button", { name: "Accept all" })).toBeVisible();
    await declineConsent(page);
    await expect(card).toHaveCount(0);
    const reopen = page.locator("footer").getByRole("button", { name: "Privacy choices" });
    await reopen.click();
    const prefs = page.getByRole("dialog", { name: "Privacy preferences" });
    await expect(prefs).toBeVisible();
    await expect(prefs.getByRole("switch", { name: /^Analytics/ })).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(reopen).toBeFocused();
  });
});

/**
 * The free-trial action goes to the console sign-up; without NEXT_PUBLIC_CONSOLE_URL (this build)
 * it falls back to the demo form. There is no Free plan, so no `?plan=free` anywhere.
 */
const START_TRIAL = /(\/sign-up|\/demo)$/;

test.describe("header actions", () => {
  test("Sign in and a primary Start free trial; Book a demo stays in the hero", async ({
    page,
  }) => {
    await openLanding(page, "/");
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "Sign in" })).toBeVisible();
    const start = header.getByRole("link", { name: "Start free trial" });
    await expect(start).toBeVisible();
    await expect(start).toHaveAttribute("href", START_TRIAL);
    await expect(header.getByRole("link", { name: "Book a demo" })).toHaveCount(0);
    // The hero keeps "Book a demo" as its secondary action.
    const main = page.locator("main");
    await expect(main.getByRole("link", { name: "Book a demo" }).first()).toBeVisible();
    await expect(
      main.getByRole("link", { name: "Start 15-day free trial" }).first(),
    ).toHaveAttribute("href", START_TRIAL);
    await expect(page.locator("a[href*='plan=free']")).toHaveCount(0);
  });

  test("the Arabic header and hero carry the trial actions", async ({ page }) => {
    await openLanding(page, "/ar");
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "ابدأ التجربة المجانية" })).toHaveAttribute(
      "href",
      START_TRIAL,
    );
    await expect(
      page.locator("main").getByRole("link", { name: "ابدأ تجربة مجانية لمدة 15 يومًا" }).first(),
    ).toHaveAttribute("href", START_TRIAL);
  });

  test("the console's signed-in hint swaps in Open dashboard after load", async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: "amx_signed_in", value: "1", url: baseURL! }]);
    await openLanding(page, "/");
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "Open dashboard" })).toBeVisible();
    await expect(header.getByRole("link", { name: "Start free trial" })).toHaveCount(0);
    await expect(header.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  });

  test("the mobile menu leads with Start free trial, then Book a demo and Sign in", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openLanding(page, "/");
    await page.getByRole("button", { name: "Open menu" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("link", { name: "Start free trial" })).toHaveAttribute(
      "href",
      START_TRIAL,
    );
    await expect(dialog.getByRole("link", { name: "Book a demo" })).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Sign in" })).toBeVisible();
  });
});

test.describe("Careers is hidden", () => {
  test("not in the Company menu or the footer", async ({ page }) => {
    await openLanding(page, "/");
    const trigger = page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { name: "Company" });
    await trigger.click();
    const company = page.locator(`#${await trigger.getAttribute("aria-controls")}`);
    await expect(company.getByRole("link", { name: /^About/ })).toBeVisible();
    await expect(company.getByRole("link", { name: /Careers/ })).toHaveCount(0);
    await expect(page.locator("footer").getByRole("link", { name: "Careers" })).toHaveCount(0);
  });

  test("/careers and /ar/careers redirect (307) to About", async ({ page, request }) => {
    for (const [from, to] of [
      ["/careers", "/about"],
      ["/ar/careers", "/ar/about"],
    ] as const) {
      const res = await request.get(from, { maxRedirects: 0 });
      expect(res.status()).toBe(307);
      expect(new URL(res.headers()["location"]!, "http://x").pathname).toBe(to);
    }
    await page.goto("/careers");
    await expect(page).toHaveURL(/\/about$/);
  });

  test("the sitemap leaves it out", async ({ request }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    expect(xml).toContain("/about</loc>");
    expect(xml).not.toContain("/careers");
  });
});

test.describe("Solutions menu preview", () => {
  test("follows hover and focus with a real screenshot and a Learn more link", async ({ page }) => {
    await openLanding(page, "/");
    const nav = page.getByRole("navigation", { name: "Main" });
    const solutions = nav.getByRole("button", { name: "Solutions" });
    await solutions.focus();
    await page.keyboard.press("Enter");
    const panel = page.locator(`#${await solutions.getAttribute("aria-controls")}`);
    const preview = panel.locator("[data-menu-preview]");

    // Opens on the first role (owners) with the console overview.
    const shot = (name: RegExp) => preview.getByRole("img", { name });
    await expect(shot(/console overview/)).toHaveAttribute("src", /console-owner-overview\.webp/);
    await expect(preview.getByRole("link", { name: /Learn more/ })).toHaveAttribute(
      "href",
      "/solutions/academy-owners",
    );

    // Keyboard focus on an item swaps the preview.
    await panel.getByRole("link", { name: /^Coaches/ }).focus();
    await expect(shot(/coach app/)).toHaveAttribute("src", /app-coach-today\.webp/);
    // The crossfade leaves one preview behind.
    await expect(preview.getByRole("img")).toHaveCount(1);
    await expect(preview.getByRole("link", { name: /Learn more/ })).toHaveAttribute(
      "href",
      "/solutions/coaches",
    );

    // Hover on an organisation does too.
    await panel.getByRole("link", { name: /^Swim schools/ }).hover();
    await expect(shot(/attendance registers/)).toHaveAttribute("src", /console-registers\.webp/);
    await expect(preview).toContainText("Every session's register");
  });
});
