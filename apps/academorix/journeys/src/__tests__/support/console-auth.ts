import { expect, type Page } from "@playwright/test";

import { API_URL } from "../api/support/env";
import { devConsoleSignIn } from "./dev-session";
import { devSessionAllowed } from "./dev-session-guard";

/**
 * The console's identifier-first sign-in (apps/academorix/console/src/routes/sign-in.tsx) against the
 * real local API: email → method (the live lookup never discloses academies) → session.
 *
 * The dev seed's accounts sign in with the password the seed was loaded with
 * (`POST /dev/seed` with `demoPassword`, read from ACADEMORIX_DEMO_PASSWORD in your shell —
 * never written into the repo). Without one, against a LOCAL API only, `signIn` uses the
 * password-less dev session instead (src/__tests__/support/dev-session.ts); specs about the password form
 * itself skip (`hasDemoPassword`).
 */
export function hasDemoPassword(): boolean {
  return Boolean(process.env.ACADEMORIX_DEMO_PASSWORD);
}

/** Whether Mailpit answers at `base`; the specs that read an emailed link skip without it. */
export async function mailpitAnswers(base: string): Promise<boolean> {
  try {
    const res = await fetch(`${base}/api/v1/info`, { signal: AbortSignal.timeout(2_000) });
    return res.ok;
  } catch {
    return false;
  }
}

export function demoPassword(): string {
  const p = process.env.ACADEMORIX_DEMO_PASSWORD;
  if (!p)
    throw new Error(
      "ACADEMORIX_DEMO_PASSWORD is not set: export the password the local dev seed was loaded with.",
    );
  return p;
}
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

  /** Picks Elite Sports Academy when the lookup lists several academies (it may list none). */
  async pickAcademy(name = "Elite Sports Academy") {
    const picker = this.page.getByRole("list", { name: "Your academies" });
    await picker
      .or(this.page.getByLabel("Password", { exact: true }))
      .first()
      .waitFor();
    if (await picker.isVisible())
      await picker.getByRole("button", { name: new RegExp(name) }).click();
  }

  async withPassword(password = demoPassword()) {
    await this.page.getByLabel("Password", { exact: true }).fill(password);
    await this.page.getByRole("button", { name: "Sign in", exact: true }).click();
  }

  /**
   * The whole flow; resolves once the console shell is on screen — or the member's onboarding
   * journey, which a fresh account opens first (spec 045 1.1; callers put it off).
   */
  async signIn(email: string) {
    if (devSessionAllowed(API_URL, process.env.ACADEMORIX_DEMO_PASSWORD)) {
      await devConsoleSignIn(this.page, {
        apiUrl: API_URL,
        email,
        academy: "Elite Sports Academy",
      });
    } else {
      await this.open();
      await this.dismissConsent();
      await this.identify(email);
      await this.pickAcademy();
      await this.withPassword();
    }
    await expect(
      this.page
        .getByRole("complementary", { name: "Console navigation" })
        .or(this.page.getByRole("button", { name: "Finish later" })),
    ).toBeVisible({ timeout: 45_000 });
    // The dev path never passed the sign-in page, where the banner is usually declined.
    await this.dismissConsent();
  }
}
