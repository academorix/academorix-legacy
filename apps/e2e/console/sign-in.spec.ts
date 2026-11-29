import { hasDemoPassword } from "../support/console-auth";
import { expect, test } from "../support/console-test";
import { personas } from "../support/personas";

/** These sign in through the password form itself: no demo password, nothing to type. */
const NEEDS_PASSWORD = "ACADEMORIX_DEMO_PASSWORD is not set: the password form cannot be exercised";

test.describe("sign-in (identifier → method → session, real API)", () => {
  test.use({ persona: null });

  test("owner signs in with a password and lands on the overview", async ({ page, signInPage }) => {
    test.skip(!hasDemoPassword(), NEEDS_PASSWORD);
    await signInPage.open();
    await signInPage.dismissConsent();
    await signInPage.identify(personas.owner.email);
    await signInPage.pickAcademy();

    // Method step: password, passkey or an emailed link.
    await expect(page.getByRole("button", { name: "Use a passkey" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Email me a link" })).toBeVisible();
    await signInPage.withPassword();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
    await expect(
      page.getByRole("button", { name: `Account: ${personas.owner.name}` }),
    ).toBeVisible();
  });

  test("an empty password is refused with an inline error", async ({ page, signInPage }) => {
    await signInPage.open();
    await signInPage.dismissConsent();
    await signInPage.identify(personas.owner.email);
    await signInPage.pickAcademy();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Enter your password.")).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("magic link: the link is emailed", async ({ page, signInPage }) => {
    await signInPage.open();
    await signInPage.dismissConsent();
    await signInPage.identify(personas.frontDesk.email);
    await signInPage.pickAcademy();
    await page.getByRole("button", { name: "Email me a link" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "We sent a sign-in link" }),
    ).toBeVisible();
  });

  test("the ?next= target is honoured after sign-in", async ({ page, signInPage }) => {
    test.skip(!hasDemoPassword(), NEEDS_PASSWORD);
    await signInPage.open("/people/athletes");
    await signInPage.dismissConsent();
    await signInPage.identify(personas.owner.email);
    await signInPage.pickAcademy();
    await signInPage.withPassword();
    await expect(page).toHaveURL(/\/people\/athletes$/);
    await expect(page.getByRole("heading", { name: "Athletes", level: 1 })).toBeVisible();
  });

  test("a wrong password is refused", async ({ page, signInPage }) => {
    await signInPage.open();
    await signInPage.dismissConsent();
    await signInPage.identify("nobody@example.com");
    await signInPage.pickAcademy();
    await signInPage.withPassword("not-the-password-1");
    await expect(page.getByText("That email and password don't match.")).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("a guardian is sent to the mobile app", async ({ page, signInPage }) => {
    test.skip(!hasDemoPassword(), NEEDS_PASSWORD);
    await signInPage.open();
    await signInPage.dismissConsent();
    await signInPage.identify(personas.parent.email);
    await signInPage.pickAcademy();
    await signInPage.withPassword();
    await expect(page.getByText(`${personas.parent.firstName} uses the mobile app.`)).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
  });

  // A head coach holds a console role (the coach console: his teams only), so the console opens.
  test("a head coach signs in to the coach console, not the mobile-app notice", async ({
    page,
    signInPage,
  }) => {
    test.skip(!hasDemoPassword(), NEEDS_PASSWORD);
    await signInPage.open();
    await signInPage.dismissConsent();
    await signInPage.identify(personas.coach.email);
    await signInPage.pickAcademy();
    await signInPage.withPassword();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Hello, Omar", level: 1 })).toBeVisible();
    await expect(page.getByText(`${personas.coach.firstName} uses the mobile app.`)).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
  });

  test("signed-out visits redirect to sign-in with next", async ({ page }) => {
    await page.goto("/finance/invoices");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Ffinance/);
  });
});
