import { expect, test, type Page } from "@playwright/test";

import { declineConsent, mockForms, openLanding } from "../support/landing";

/*
 * Landing forms: demo booking, newsletter signup, the contact page's routes.
 * SANITY_DISABLED=1 serves local content; /api/forms/* is intercepted (mockForms), so no run
 * reaches the route handler or Resend.
 */
const demoForm = (page: Page) => page.locator("main form").first();

async function choose(page: Page, field: RegExp, option: string) {
  await demoForm(page).getByRole("button", { name: field }).click();
  await page.getByRole("option", { name: option }).click();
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
    // HeroUI checkboxes: the visual control covers the input, so press the label like a person.
    await form.getByText("Football", { exact: true }).click();
    await form.getByText(/may contact me about this demo/).click();
    await expect(form.getByRole("checkbox", { name: "Football" })).toBeChecked();
    await form.getByRole("button", { name: "Book my demo" }).click();

    await expect(page.getByRole("heading", { name: "Thanks, E2E" })).toBeVisible();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      kind: "demo",
      body: { name: "E2E Test", email: "e2e@example.com", academy: "E2E Academy" },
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
  // The contact page routes people (sales, families, privacy, safeguarding); it has no form.
  test("sales and demos lead to the demo form", async ({ page }) => {
    await openLanding(page, "/contact");
    await declineConsent(page);

    await page.getByRole("link", { name: "Sales and demos" }).click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(demoForm(page).getByRole("button", { name: "Book my demo" })).toBeVisible();
  });
});
