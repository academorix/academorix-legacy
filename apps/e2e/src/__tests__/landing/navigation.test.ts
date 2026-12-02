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
    await expect(panel.getByRole("link", { name: /Schedule and attendance/ })).toBeVisible();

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
    const trigger = page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { name: "Product" });
    await trigger.click();
    const panel = page.locator(`#${await trigger.getAttribute("aria-controls")}`);
    await panel.getByRole("link", { name: /^Schedule and attendance/ }).click();
    await expect(page).toHaveURL(/\/product\/schedule$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // The panel's foot links to the overview of the whole platform.
    await trigger.click();
    await panel.getByRole("link", { name: /platform overview/i }).click();
    await expect(page).toHaveURL(/\/product$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("/ar renders right-to-left in Arabic", async ({ page }) => {
    await openLanding(page, "/");
    // Answer the consent card first (it sits bottom-start, clear of the footer pickers).
    await declineConsent(page);
    // The footer's language control is the official LanguageSwitcher (ACA-2285): its trigger is a
    // group named "Language: <current language>" that opens a searchable list named "Language"; each
    // row reads its native name first ("العربية, Arabic").
    await page.locator("footer").getByRole("group", { name: "Language: English" }).click();
    await page
      .getByRole("listbox", { name: "Language" })
      .getByRole("option", { name: /^العربية/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/ar$/);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", /^ar/);
    await expect(html).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/[؀-ۿ]/);
    // The footer language control, now named in Arabic, offers English again.
    await declineConsent(page);
    await page
      .locator("footer")
      .getByRole("group", { name: /^اللغة/ })
      .click();
    await expect(
      page
        .getByRole("listbox", { name: "اللغة" })
        .getByRole("option", { name: /^English/ })
        .first(),
    ).toBeVisible();
  });

  test("/ar/pricing keeps the section in Arabic", async ({ page }) => {
    await openLanding(page, "/ar/pricing");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/[؀-ۿ]/);
  });

  test("the footer's Privacy choices reopens the consent preferences", async ({ page }) => {
    await openLanding(page, "/");
    const card = page.locator("[data-consent-banner]");
    // Three actions of one size: Only what is needed, Allow all, Choose.
    await expect(card.getByRole("button", { name: "Allow all" })).toBeVisible();
    await expect(card.getByRole("button", { name: "Choose" })).toBeVisible();
    await declineConsent(page);
    await expect(card).toHaveCount(0);
    const reopen = page.locator("footer").getByRole("button", { name: "Privacy choices" });
    await reopen.click();
    // The preferences are a modal dialog straight away (the banner does not come back first).
    const prefs = page.getByRole("dialog", { name: "Your choices" });
    await expect(prefs).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(prefs.getByRole("switch", { name: /^Analytics/ })).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(prefs).toBeHidden();
    await expect(card).toHaveCount(0);
    await expect(reopen).toBeFocused();
  });
});

/**
 * The free-trial action goes to the console sign-up; without NEXT_PUBLIC_CONSOLE_URL it falls back
 * to the demo form. There is no Free plan, so no `?plan=free` anywhere.
 */
const START_TRIAL = /(\/sign-up|\/demo)$/;
const BOOK_DEMO = /\/demo$/;

test.describe("header actions", () => {
  // PAGE-TYPES 10 and 11: the header carries Book a demo with Sign in beside it; "Start free trial"
  // is never lime, it is the hero's outline button. One lime action in view (DH-0003; CTO, 1 Dec
  // 2026, ACA-2940, which supersedes ACA-2380's "always lime"; ui.md "Floating sub-nav pill
  // (landing)", "The header"; boards LandSubnavPillDark / LandSubnavPillLight): the header's Book a
  // demo is the ghost button while the hero's primary action is on screen and the lime primary once
  // it has scrolled out. Never the secondary.
  test("Sign in and Book a demo in the header; the free trial is the hero's outline button", async ({
    page,
  }) => {
    await openLanding(page, "/");
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "Sign in" })).toBeVisible();
    const demo = header.getByRole("link", { name: "Book a demo" });
    await expect(demo).toBeVisible();
    await expect(demo).toHaveAttribute("href", BOOK_DEMO);
    await expect(header.getByRole("link", { name: /free trial/i })).toHaveCount(0);

    // The hero's Book a demo is the one lime action in view, so the header's beside it is the ghost
    // button (same as sticky-bars.test), never the primary, the secondary or the outline.
    const main = page.locator("main");
    const heroDemo = main.getByRole("link", { name: "Book a demo" }).first();
    await expect(heroDemo).toHaveClass(/button--primary/);
    await expect(heroDemo).toHaveAttribute("data-volt", "");
    await expect(demo).toHaveClass(/button--ghost/);
    await expect(demo).toHaveClass(/lk-head-cta/);
    await expect(demo).not.toHaveClass(/button--(primary|secondary|outline)/);

    // The trial is the hero's secondary action: the console sign-up, never lime.
    const trial = main.getByRole("link", { name: /^Start (15-day )?free trial/ }).first();
    await expect(trial).toBeVisible();
    await expect(trial).toHaveAttribute("href", START_TRIAL);
    await expect(trial).not.toHaveClass(/button--primary/);
    await expect(trial).not.toHaveAttribute("data-volt", "");
    await expect(page.locator("a[href*='plan=free']")).toHaveCount(0);
  });

  test("the header's action is ghost at the top and lime once the hero's has scrolled out", async ({
    page,
  }) => {
    // ACA-2940 (DH-0003, one lime action in view): ghost beside the hero's lime action at the top,
    // the lime primary in the long middle of the page.
    await openLanding(page, "/");
    const demo = page.locator("header").first().getByRole("link", { name: "Book a demo" });
    await expect(demo).toHaveClass(/button--ghost/);
    await expect(demo).not.toHaveClass(/button--(primary|secondary)/);
    // The long middle of the home page; the header shows again on a scroll up (ACA-2449), and with
    // the hero's action out of view its Book a demo is the lime primary.
    await page.locator("#every-sport").scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, -120);
    await expect(demo).toBeVisible();
    await expect(demo).toHaveClass(/button--primary/);
    await expect(demo).not.toHaveClass(/button--(ghost|secondary)/);
  });

  test("the Arabic header and hero carry the demo and trial actions", async ({ page }) => {
    await openLanding(page, "/ar");
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "احجز عرضاً توضيحياً" })).toHaveAttribute(
      "href",
      BOOK_DEMO,
    );
    await expect(header.getByRole("link", { name: "تسجيل الدخول" })).toBeVisible();
    await expect(
      page.locator("main").getByRole("link", { name: "ابدأ التجربة المجانية" }).first(),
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
    await expect(header.getByRole("link", { name: "Book a demo" })).toHaveCount(0);
    await expect(header.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  });

  test("the mobile menu pins Start free trial, then Sign in, with Oversight inside Product", async ({
    page,
  }) => {
    // ACA-2359 (CTO decision, 26 Nov; scripts/mobile-menu-structure.test.mjs): signed out, the phone
    // menu pins "Start free trial" (primary) then "Sign in" (secondary) at its bottom, under the
    // menu rows; it carries no Book a demo row, and the Oversight card sits inside Product.
    await page.setViewportSize({ width: 375, height: 812 });
    await openLanding(page, "/");
    await page.getByRole("button", { name: "Open menu" }).click();
    const dialog = page.getByRole("dialog");
    const trial = dialog.getByRole("link", { name: "Start 15-day free trial" });
    await expect(trial).toBeVisible();
    await expect(trial).toHaveAttribute("href", START_TRIAL);
    await expect(trial).toHaveClass(/button--primary/);
    const signIn = dialog.getByRole("link", { name: "Sign in" });
    await expect(signIn).toBeVisible();
    await expect(signIn).toHaveClass(/button--secondary/);
    await expect(signIn).not.toHaveClass(/button--primary/);
    await expect(dialog.getByRole("link", { name: "Book a demo" })).toHaveCount(0);
    // The trial comes before Sign in in reading order, and both sit under the menu's rows.
    const resources = dialog.getByRole("button", { name: "Resources", exact: true });
    const [r, t, s] = await Promise.all([
      resources.boundingBox(),
      trial.boundingBox(),
      signIn.boundingBox(),
    ]);
    if (!r || !t || !s) throw new Error("the phone menu is not drawn");
    expect(t.y).toBeLessThan(s.y);
    expect(t.y).toBeGreaterThanOrEqual(r.y + r.height - 1);
    // Oversight is part of the Product row's list, not a row of its own.
    await expect(dialog.getByRole("button", { name: "Oversight" })).toHaveCount(0);
    const product = dialog.getByRole("button", { name: "Product", exact: true });
    await expect(product).toHaveAttribute("aria-expanded", "false");
    await product.click();
    await expect(product).toHaveAttribute("aria-expanded", "true");
    const panel = dialog.locator(`[id="${await product.getAttribute("aria-controls")}"]`);
    await expect(panel).toContainText("Academorix Oversight");
    await expect(panel.locator('a[href^="/oversight"]').first()).toBeVisible();
  });

  test("the signed-in hint turns the phone menu's actions into Open dashboard", async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: "amx_signed_in", value: "1", url: baseURL! }]);
    await page.setViewportSize({ width: 375, height: 812 });
    await openLanding(page, "/");
    await page.getByRole("button", { name: "Open menu" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("link", { name: "Open dashboard" })).toBeVisible();
    await expect(dialog.getByRole("link", { name: /free trial/i })).toHaveCount(0);
    await expect(dialog.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  });
});

test.describe("Careers is hidden", () => {
  test("not in any menu or the footer", async ({ page }) => {
    await openLanding(page, "/");
    const nav = page.getByRole("navigation", { name: "Main" });
    // Company links live in the footer; the header has no Company menu.
    await expect(nav.getByRole("button", { name: "Company" })).toHaveCount(0);
    for (const name of ["Product", "Solutions", "Sports", "Resources"]) {
      const trigger = nav.getByRole("button", { name });
      await trigger.click();
      const panel = page.locator(`#${await trigger.getAttribute("aria-controls")}`);
      await expect(panel.getByRole("link").first()).toBeVisible();
      await expect(panel.getByRole("link", { name: /Careers/ })).toHaveCount(0);
      await trigger.click();
    }
    const footer = page.locator("footer");
    await expect(footer.getByRole("link", { name: "About" })).toBeVisible();
    await expect(footer.getByRole("link", { name: /Careers/ })).toHaveCount(0);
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

test.describe("Solutions menu", () => {
  // PAGE-TYPES 12: every menu has one anatomy (a pictogram or avatar, a title, a one-line excerpt)
  // and one featured panel with the photo; no bare text lists, no photo beside an item.
  test("opens with role avatars, organisations and the featured photo panel", async ({ page }) => {
    await openLanding(page, "/");
    const nav = page.getByRole("navigation", { name: "Main" });
    const solutions = nav.getByRole("button", { name: "Solutions" });
    await solutions.focus();
    await page.keyboard.press("Enter");
    await expect(solutions).toHaveAttribute("aria-expanded", "true");
    const panel = page.locator(`#${await solutions.getAttribute("aria-controls")}`);

    // By role: the drawn avatar, the title and its excerpt, linking to the role's page.
    const owners = panel.getByRole("link", { name: /^Academy owners/ });
    await expect(owners).toHaveAttribute("href", "/solutions/academy-owners");
    await expect(owners.locator("img").first()).toHaveAttribute("src", /avatars\/owner\.svg/);
    await expect(owners).toContainText("The whole academy on one screen");
    await expect(panel.getByRole("link", { name: /^Coaches/ })).toHaveAttribute(
      "href",
      "/solutions/coaches",
    );

    // By organisation, and Oversight in its own row for authorities.
    await expect(panel.getByRole("link", { name: /^Swim schools/ })).toHaveAttribute(
      "href",
      "/solutions/swim-schools",
    );
    await expect(panel.getByRole("link", { name: /^Academorix Oversight/ })).toHaveAttribute(
      "href",
      "/oversight",
    );

    // The featured panel is one link to all solutions and carries the only photo.
    const featured = panel.getByRole("link", { name: /All solutions/ });
    await expect(featured).toHaveAttribute("href", "/solutions");
    await expect(featured).toContainText("One platform, every role");
    await expect(featured.locator("img")).toHaveCount(1);
    await expect(owners.locator("img[src*='/photos/']")).toHaveCount(0);

    // Hovering an item does not swap anything: the panel stays as drawn.
    await panel.getByRole("link", { name: /^Coaches/ }).hover();
    await expect(featured).toContainText("One platform, every role");
  });
});
