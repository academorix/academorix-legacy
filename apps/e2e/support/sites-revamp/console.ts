import { expect, type Page } from "@playwright/test";

import { devConsoleSignIn } from "../dev-session";
import { devSessionAllowed } from "../dev-session-guard";
import { API_URL } from "../live/env";
import { staff } from "../live/personas";
import { declineConsent } from "../live/ui";

/** True when the password-less local sign-in may run (a local API, no demo password in the shell). */
export const canDevSignIn = (): boolean =>
  devSessionAllowed(API_URL, process.env.ACADEMORIX_DEMO_PASSWORD);

/** Sign the demo owner (reem@elite.academy) into `academy` and open the Website editor. */
export async function openWebsiteEditor(page: Page, academy: string): Promise<void> {
  await devConsoleSignIn(page, {
    apiUrl: API_URL,
    email: staff.owner.email,
    academy,
    next: "/website",
  });
  await declineConsent(page);
  const editor = page.getByTestId("website-editor");
  const crashed = page.getByText("Something went wrong");
  // A cold dev server compiles the route on first load.
  await expect(editor.or(crashed)).toBeVisible({ timeout: 120_000 });
  if (await crashed.isVisible()) {
    const detail = await page
      .locator("main")
      .innerText()
      .catch(() => "");
    throw new Error(
      "the Website route crashed on load (a stale Vite dependency cache or the tiptap version " +
        `mismatch: see the w4-e2e report). ${detail.slice(-300)}`,
    );
  }
  await expect(editor.getByRole("button", { name: "Add section" })).toBeVisible({
    timeout: 60_000,
  });
}

/**
 * A site goes live only with a published privacy policy ("publish a privacy policy before the
 * website goes live"). Publish the platform template's version through the editor's own Policies
 * drawer when the academy has none yet; leaves the editor as it found it.
 */
export async function ensurePrivacyPolicy(page: Page): Promise<"already" | "published"> {
  const editor = page.getByTestId("website-editor");
  await editor.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByText("Words and policies", { exact: true }).first().click();
  await page.getByRole("button", { name: "Open" }).last().click();
  const policies = page.getByRole("dialog").filter({ hasText: /Pages your website links to/ });
  // The drawer shows its loading rows until the policies come back: slow on a busy laptop.
  await expect(policies).toBeVisible({ timeout: 45_000 });
  const card = policies.getByRole("region", { name: "Privacy policy" });
  let outcome: "already" | "published" = "already";
  if (await card.getByText("Draft, not published").isVisible()) {
    await card.getByRole("button", { name: "Read and edit" }).click();
    // The text opens in its own drawer over the list.
    await page.getByRole("button", { name: /^Publish version/ }).click();
    // A confirmation may ask once; take it when it does.
    const confirm = page.getByRole("alertdialog").getByRole("button", { name: /^Publish/ });
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click();
    await expect(page.getByRole("button", { name: /^Publish version/ })).toBeHidden({
      timeout: 30_000,
    });
    outcome = "published";
  }
  // Close the drawers (Escape closes the top one each time) and wait for the scrim to go.
  const scrim = page.locator('[data-slot="sheet-backdrop"]');
  for (let i = 0; i < 4 && (await scrim.count()) > 0; i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  }
  await expect(scrim).toHaveCount(0, { timeout: 10_000 });
  return outcome;
}

/**
 * Turn the site's Arabic and Russian on (`on`) or off in Settings, Languages (saved as you go);
 * idempotent. Returns the languages it actually changed, so a test can put them back.
 */
export async function setSiteLanguages(
  page: Page,
  names: readonly ("Arabic" | "Russian")[],
  on: boolean,
): Promise<string[]> {
  const editor = page.getByTestId("website-editor");
  await editor.getByRole("button", { name: "Settings", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: /Website settings/ });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button", { name: "Languages", exact: true }).click();
  const changed: string[] = [];
  for (const name of names) {
    const toggle = drawer.getByRole("switch", { name: new RegExp(name) });
    await toggle.scrollIntoViewIfNeeded();
    if ((await toggle.isChecked()) !== on) {
      await toggle.click({ force: true });
      changed.push(name);
    }
    if (on) await expect(toggle).toBeChecked();
    else await expect(toggle).not.toBeChecked();
  }
  const scrim = page.locator('[data-slot="sheet-backdrop"]');
  for (let i = 0; i < 4 && (await scrim.count()) > 0; i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  }
  await expect(scrim).toHaveCount(0, { timeout: 10_000 });
  return changed;
}
