import { expect, type Page } from "@playwright/test";

import { declineConsent, shell } from "./ui";

/*
 * The console's identifier-first sign-in against the real Better Auth backend
 * (apps/academorix/console/src/routes/sign-in.tsx): email → [academy picker when the account has several]
 * → password → console shell. The password comes from the caller (never from this repo).
 */
export class LiveSignIn {
  constructor(readonly page: Page) {}

  async signIn(email: string, password: string, academy = "Elite Sports Academy"): Promise<void> {
    const { page } = this;
    await page.goto("/sign-in");
    await expect(page.getByRole("heading", { name: "Academy console", level: 1 })).toBeVisible();
    await declineConsent(page);
    await page.getByLabel("Work email").fill(email);
    await page.getByRole("button", { name: "Continue" }).click();

    // One account may belong to several academies: choose, else go straight to the password.
    const picker = page.getByRole("list", { name: "Your academies" });
    const passwordField = page.getByLabel("Password", { exact: true });
    await picker.or(passwordField).first().waitFor();
    if (await picker.isVisible()) {
      await picker.getByRole("button", { name: new RegExp(academy) }).click();
    }
    await passwordField.fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(shell(page)).toBeVisible();
  }
}
