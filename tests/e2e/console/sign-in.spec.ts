import { expect, test } from "../support/fixtures";
import { personas } from "../support/personas";

test.describe("sign-in (identifier → academy → method)", () => {
  test.use({ persona: null });

  test("owner signs in with a password and lands on the overview", async ({ page, signInPage }) => {
    await signInPage.open();
    await signInPage.dismissConsent();
    await signInPage.identify(personas.owner.email);

    // Step 2: the account belongs to two academies — pick one.
    const academies = page.getByRole("list", { name: "Your academies" });
    await expect(academies).toBeVisible();
    await expect(academies.getByRole("button", { name: /Coastal Tennis Club/ })).toBeDisabled();
    await academies.getByRole("button", { name: /Elite Sports Academy/ }).click();

    // Step 3: method.
    await expect(page.getByRole("heading", { name: "Elite Sports Academy" })).toBeVisible();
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

  test("magic link: send, then open it from the demo outbox", async ({ page, signInPage }) => {
    await signInPage.open();
    await signInPage.dismissConsent();
    await signInPage.identify(personas.frontDesk.email);
    await signInPage.pickAcademy();
    await page.getByRole("button", { name: "Email me a link" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "We sent a sign-in link" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Open the link (demo)" }).click();
    await expect(
      page.getByRole("button", { name: `Account: ${personas.frontDesk.name}` }),
    ).toBeVisible();
  });

  test("the ?next= target is honoured after sign-in", async ({ page, signInPage }) => {
    await signInPage.open("/athletes");
    await signInPage.dismissConsent();
    await signInPage.identify(personas.owner.email);
    await signInPage.pickAcademy();
    await signInPage.withPassword();
    await expect(page).toHaveURL(/\/athletes$/);
    await expect(page.getByRole("heading", { name: "Athletes", level: 1 })).toBeVisible();
  });

  test("an unknown email is refused", async ({ page, signInPage }) => {
    await signInPage.open();
    await signInPage.dismissConsent();
    await signInPage.identify("nobody@example.com");
    await expect(
      page.getByText("We couldn't find a console account for that email."),
    ).toBeVisible();
  });

  for (const who of ["coach", "parent"] as const) {
    test(`a ${who} is sent to the mobile app`, async ({ page, signInPage }) => {
      await signInPage.open();
      await signInPage.dismissConsent();
      await signInPage.identify(personas[who].email);
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: `Hi ${personas[who].firstName} — this account uses the mobile app.` }),
      ).toBeVisible();
      await expect(page.getByLabel("Password")).toHaveCount(0);
      await expect(page).toHaveURL(/\/sign-in/);
    });
  }

  test("signed-out visits redirect to sign-in with next", async ({ page }) => {
    await page.goto("/finance");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Ffinance/);
  });
});
