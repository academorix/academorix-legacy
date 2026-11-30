import { expect, test, type Page } from "@playwright/test";

import { declineConsent, mockForms, openLanding } from "../support/landing";

/*
 * Landing forms: demo booking, newsletter signup, the contact page's routes.
 * SANITY_DISABLED=1 serves local content; /api/forms/* is intercepted (mockForms), so no run
 * reaches the route handler or Resend.
 */
const demoForm = (page: Page) => page.locator("main form").first();

/**
 * Closing a list moves the page under a pointer that stays where the option was; resting on the
 * sticky header it can hover-open the desktop mega menu, whose page scrim then takes the next click
 * (the menu closes only when the pointer leaves the nav). Move the pointer down, clear of the header
 * and the menu panel, as a person would, and let the scrim go.
 */
async function clearPointer(page: Page) {
  const vp = page.viewportSize();
  if (vp) await page.mouse.move(vp.width / 2, vp.height - 8);
  await expect(page.getByTestId("mega-menu-scrim")).toBeHidden();
}

async function choose(page: Page, field: RegExp, option: string) {
  await demoForm(page).getByRole("button", { name: field }).click();
  await page.getByRole("option", { name: option }).click();
  await clearPointer(page);
}

test.describe("demo booking", () => {
  test("submit the demo form with all required fields", async ({ page }) => {
    const posts = await mockForms(page);
    await openLanding(page, "/demo");
    await declineConsent(page);

    const form = demoForm(page);
    await form.getByLabel("Full name").fill("E2E Test");
    await form.getByLabel("Work email").fill("e2e@example.com");
    await form.getByLabel("Academy name").fill("E2E Academy");
    await choose(page, /Your role/, "Owner or director");
    await choose(page, /Academy size/, "Fewer than 50 athletes");
    await choose(page, /Country/, "United Arab Emirates");
    // Sports is a multiple-choice picker, the library Autocomplete in multiple mode (eb26340742):
    // its visible trigger is the group inside the field (the keyboard button in it is visually
    // hidden), the options are a listbox under a search field, the group counts the choices and
    // each choice is a Tag under it.
    const sports = form.locator('[data-field="sports"]');
    const sportsTrigger = sports.getByRole("group").first();
    await sportsTrigger.click();
    const football = page.getByRole("option", { name: "Football", exact: true });
    await football.click();
    await page.keyboard.press("Escape");
    await expect(football).toBeHidden();
    await clearPointer(page);
    await expect(sportsTrigger).toContainText(/1 selected/);
    await expect(sports.getByRole("grid")).toContainText("Football");
    // HeroUI checkboxes: the visual control covers the input, so press the label like a person.
    await form.getByText(/may contact me about this demo/).click();
    await expect(
      form.getByRole("checkbox", { name: /may contact me about this demo/ }),
    ).toBeChecked();
    await form.getByRole("button", { name: "Book my demo" }).click();

    await expect(page.getByRole("heading", { name: "Thanks, E2E" })).toBeVisible();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      kind: "demo",
      body: {
        name: "E2E Test",
        email: "e2e@example.com",
        academy: "E2E Academy",
        sports: ["football"],
      },
    });
  });

  test("validation: required fields", async ({ page }) => {
    const posts = await mockForms(page);
    await openLanding(page, "/demo");
    await declineConsent(page);

    const form = demoForm(page);
    await form.getByRole("button", { name: "Book my demo" }).click();

    await expect(form.getByLabel("Full name")).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByLabel("Work email")).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByLabel("Academy name")).toHaveAttribute("aria-invalid", "true");
    expect(posts).toHaveLength(0);
  });

  test("demo form with plan query param", async ({ page }) => {
    await openLanding(page, "/demo?plan=pro");
    await declineConsent(page);

    await expect(demoForm(page).getByText(/Pro plan/i)).toBeVisible();
  });
});

test.describe("newsletter signup", () => {
  test("signup in the footer", async ({ page }) => {
    await openLanding(page, "/");
    await declineConsent(page);

    const footer = page.locator("footer");
    const email = footer.getByLabel("Email");
    if (await email.isVisible()) {
      await email.fill("e2e-newsletter@example.com");
      await footer.getByRole("button", { name: "Subscribe" }).click();
      await expect(page.getByText(/subscribed|thanks/i)).toBeVisible();
    }
  });
});

test.describe("contact page", () => {
  // The contact page routes people (sales, families, privacy, safeguarding) in "Your route and the
  // contact form" (contactHero + contactDesk, ACA-2339; "Every route" until a visitor picks who they
  // are); each route is a card with its own links ("Sales and demos" is the card's heading).
  test("sales and demos lead to the demo form", async ({ page }) => {
    await openLanding(page, "/contact");
    await declineConsent(page);

    const sales = page
      .getByRole("region", { name: "Your route and the contact form" })
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "Sales and demos" }) });
    await sales.getByRole("link", { name: "Book a demo" }).click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(demoForm(page).getByRole("button", { name: "Book my demo" })).toBeVisible();
  });
});
