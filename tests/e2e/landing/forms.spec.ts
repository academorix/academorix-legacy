import { expect, test } from "@playwright/test";

import { declineConsent, openLanding } from "../support/landing";

/*
 * Landing forms: demo booking, newsletter signup, contact.
 * SANITY_DISABLED=1 serves local content; RESEND_API_KEY="" blocks sends, but the forms still submit.
 */
test.describe("demo booking", () => {
  test("submit the demo form with all fields", async ({ page }) => {
    await openLanding(page, "/demo");
    await declineConsent(page);

    const form = page.getByRole("form", { name: "Book a demo" });
    await form.getByLabel("Name").fill("E2E Test");
    await form.getByLabel("Email").fill("e2e@example.com");
    await form.getByLabel("Academy name").fill("E2E Academy");
    await form.getByRole("button", { name: "Book my demo" }).click();

    // Success state (Resend disabled → local mock).
    await expect(page.getByText(/thanks|received|we'll be in touch/i)).toBeVisible();
  });

  test("validation: required fields", async ({ page }) => {
    await openLanding(page, "/demo");
    await declineConsent(page);

    const form = page.getByRole("form", { name: "Book a demo" });
    await form.getByRole("button", { name: "Book my demo" }).click();

    await expect(form.getByLabel("Name")).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
    await expect(form.getByLabel("Academy name")).toHaveAttribute("aria-invalid", "true");
  });

  test("demo form with plan query param", async ({ page }) => {
    await openLanding(page, "/demo?plan=pro");
    await declineConsent(page);

    const form = page.getByRole("form", { name: "Book a demo" });
    await expect(form.getByText(/Pro plan/i)).toBeVisible();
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

test.describe("contact form", () => {
  test("submit the contact form", async ({ page }) => {
    await openLanding(page, "/contact");
    await declineConsent(page);

    const form = page.getByRole("form", { name: "Contact" });
    await form.getByLabel("Name").fill("E2E Contact");
    await form.getByLabel("Email").fill("e2e-contact@example.com");
    await form.getByLabel("Message").fill("This is an E2E test message.");
    await form.getByRole("button", { name: "Send message" }).click();

    await expect(page.getByText(/thanks|received|we'll be in touch/i)).toBeVisible();
  });
});
