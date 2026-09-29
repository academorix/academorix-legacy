import { expect, type Page } from "@playwright/test";

/**
 * The console's identifier-first sign-in (apps/console/src/routes/sign-in.tsx):
 *   email → (academy picker, when the account has several) → method → session.
 */
export class ConsoleSignIn {
  constructor(readonly page: Page) {}

  async open(next?: string) {
    await this.page.goto(next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in");
    await expect(
      this.page.getByRole("heading", { name: "Academy console", level: 1 }),
    ).toBeVisible();
  }

  /** Decline optional analytics so the banner never covers the page under test. */
  async dismissConsent() {
    const necessary = this.page
      .locator("[data-consent-banner]")
      .getByRole("button", { name: /^(Necessary only|الضروري فقط)$/ });
    if (await necessary.isVisible().catch(() => false)) await necessary.click();
  }

  async identify(email: string) {
    await this.page.getByLabel("Work email").fill(email);
    await this.page.getByRole("button", { name: "Continue" }).click();
  }

  /** Picks Elite Sports Academy when the account belongs to several academies. */
  async pickAcademy(name = "Elite Sports Academy") {
    const picker = this.page.getByRole("list", { name: "Your academies" });
    await picker.or(this.page.getByLabel("Password")).first().waitFor();
    if (await picker.isVisible())
      await picker.getByRole("button", { name: new RegExp(name) }).click();
  }

  async withPassword(password = "demo-password") {
    await this.page.getByLabel("Password").fill(password);
    await this.page.getByRole("button", { name: "Sign in", exact: true }).click();
  }

  /** The whole flow; resolves once the console shell is on screen. */
  async signIn(email: string) {
    await this.open();
    await this.dismissConsent();
    await this.identify(email);
    await this.pickAcademy();
    await this.withPassword();
    await expect(
      this.page.getByRole("complementary", { name: "Console navigation" }),
    ).toBeVisible();
  }
}
