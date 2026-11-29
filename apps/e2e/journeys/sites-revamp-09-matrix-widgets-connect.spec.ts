import { expect, request, test, type Page } from "@playwright/test";

import { devConsoleSignIn } from "../support/dev-session";
import { API_URL } from "../support/live/env";
import { declineConsent } from "../support/live/ui";
import { eliteOwner, ELITE, canDevSignIn } from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 9: the connect pages a WordPress plugin and a Shopify app send an
 * academy's admin to (/connect/wordpress and /connect/shopify, one-time code in the address).
 * A plugin's server asks for a request through the PUBLIC endpoint (what the plugin does); an admin
 * then opens its address in the console. States driven: ask then allowed (and the connection shows
 * under Keys, then is disconnected), refused, used (opened again after the answer), a non-admin
 * (front desk) who may not answer, and a code that does not exist. "Expired" is time driven
 * (10 minutes) and has its own row in the report.
 */

const PLATFORMS = ["wordpress", "shopify"] as const;
type Platform = (typeof PLATFORMS)[number];

async function askFor(
  platform: Platform,
  shop: string,
): Promise<{ code: string; approveUrl: string }> {
  const ctx = await request.newContext({ baseURL: API_URL });
  try {
    const res = await ctx.post("/sites/connect/requests", { data: { platform, shop } });
    expect(res.status(), await res.text()).toBeLessThan(300);
    return (await res.json()) as { code: string; approveUrl: string };
  } finally {
    await ctx.dispose();
  }
}

const pathOf = (approveUrl: string): string => {
  const u = new URL(approveUrl);
  return `${u.pathname}${u.search}`;
};

async function open(page: Page, email: string, path: string): Promise<void> {
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await devConsoleSignIn(page, { apiUrl: API_URL, email, academy: ELITE, next: path });
  await declineConsent(page);
}

test.describe("connect pages", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");

  for (const platform of PLATFORMS) {
    test(`${platform}: an admin allows it, the connection shows under Keys, then is disconnected`, async ({
      page,
    }) => {
      test.setTimeout(240_000);
      const shop = `https://${platform}-matrix.example.com`;
      const { approveUrl } = await askFor(platform, shop);
      await open(page, "reem@elite.academy", pathOf(approveUrl));
      await expect(page.getByText(/show your widgets\?/)).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText(/Reads nothing about your families/)).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`${platform}-ask.png`) });
      await page.getByRole("button", { name: "Allow", exact: true }).click();
      await expect(page.getByText(/is connected/).first()).toBeVisible({ timeout: 60_000 });
      await page.screenshot({ path: test.info().outputPath(`${platform}-done.png`) });
      // The key the connection made holds the shop's address (read from the service).
      const s = await eliteOwner();
      try {
        const keys = await s.get<{
          keys: { id: string; sites?: string[] }[];
          connections?: { keyId: string; shop: string; id?: string }[];
        }>("/marketing/site/widget-keys");
        expect(JSON.stringify(keys)).toContain(`${platform}-matrix.example.com`);
        // Used: the same address opened again says it was already answered.
        await page.goto(pathOf(approveUrl));
        await expect(
          page.getByText(/already answered|is connected|already connected/i).first(),
        ).toBeVisible({ timeout: 60_000 });
        await page.screenshot({ path: test.info().outputPath(`${platform}-used.png`) });
        // Disconnect it again from the Keys tab so the academy is left as it was.
        await page.goto("/website/widgets");
        await page.getByRole("tab", { name: /^Keys/ }).click();
        const disconnect = page
          .getByRole("button", { name: new RegExp(`^Disconnect .*${platform}-matrix`) })
          .first();
        await expect(disconnect).toBeVisible({ timeout: 60_000 });
        await disconnect.click();
        const confirm = page
          .getByRole("dialog")
          .getByRole("button", { name: "Disconnect", exact: true });
        await expect(confirm).toBeVisible();
        await confirm.click();
        await expect(page.getByText(/is disconnected/).first()).toBeVisible({ timeout: 30_000 });
      } finally {
        await s.dispose();
      }
    });

    test(`${platform}: Cancel says no, and the request stays refused`, async ({ page }) => {
      test.setTimeout(240_000);
      const { approveUrl } = await askFor(platform, `https://${platform}-refused.example.com`);
      await open(page, "reem@elite.academy", pathOf(approveUrl));
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.getByText("You said no")).toBeVisible({ timeout: 60_000 });
      await page.goto(pathOf(approveUrl));
      await expect(page.getByText("You said no")).toBeVisible({ timeout: 60_000 });
      await page.screenshot({ path: test.info().outputPath(`${platform}-declined.png`) });
    });

    test(`${platform}: a member who is not an admin may not answer`, async ({ page }) => {
      test.setTimeout(240_000);
      const { approveUrl } = await askFor(platform, `https://${platform}-denied.example.com`);
      await open(page, "hessa@elite.academy", pathOf(approveUrl));
      await expect(page.getByText("Only an admin can say yes")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole("button", { name: "Allow", exact: true })).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath(`${platform}-denied.png`) });
    });
  }

  test("a code that does not exist is a plain 'we can't find it'", async ({ page }) => {
    test.setTimeout(180_000);
    await open(page, "reem@elite.academy", "/connect/wordpress?code=" + "a".repeat(43));
    await expect(page.getByText("We can't find this request")).toBeVisible({ timeout: 60_000 });
    await page.goto("/connect/shopify");
    await expect(page.getByText("We can't find this request")).toBeVisible({ timeout: 60_000 });
  });
});
