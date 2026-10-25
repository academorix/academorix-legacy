import { expect, test } from "../support/console-test";
import { personas } from "../support/personas";

test.describe("sign-in (identifier → method → session, real API)", () => {
  test.use({ persona: null });

  test("owner signs in with a password and lands on the overview", async ({ page, signInPage }) => {
    await signInPage.open();
    await signInPage.dismissConsent();
    // CON-001: the passkey (and any configured provider) is on the first screen, above the email.
    await expect(page.getByRole("button", { name: "Use a passkey" })).toBeVisible();
    await signInPage.identify(personas.owner.email);
    await signInPage.pickAcademy();

    // Method step: the password or an emailed link — no duplicate passkey / social buttons.
    await expect(page.getByRole("button", { name: "Email me a link" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Use a passkey" })).toHaveCount(0);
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

  for (const who of ["coach", "parent"] as const) {
    test(`a ${who} is sent to the mobile app`, async ({ page, signInPage }) => {
      await signInPage.open();
      await signInPage.dismissConsent();
      await signInPage.identify(personas[who].email);
      await signInPage.pickAcademy();
      await signInPage.withPassword();
      await expect(page.getByText(`${personas[who].firstName} uses the mobile app.`)).toBeVisible();
      await expect(page).toHaveURL(/\/sign-in/);
    });
  }

  test("signed-out visits redirect to sign-in with next", async ({ page }) => {
    await page.goto("/finance/invoices");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Ffinance/);
  });
});
