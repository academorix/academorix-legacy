import { expect, test } from "@playwright/test";

import { smokeEnv } from "./support/env";

// The setup project reports missing variables; here an unset URL just makes the test fail.
const WEB = process.env.SMOKE_WEB_URL?.replace(/\/+$/, "") ?? "";

test.describe("web", () => {
  test.beforeEach(() => {
    smokeEnv();
  });

  for (const locale of ["en", "ar"]) {
    test(`/${locale} renders`, async ({ page }) => {
      const res = await page.goto(`${WEB}/${locale}`);
      expect(res?.status()).toBe(200);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    });
  }

  test("/en/pricing answers 200", async ({ request }) => {
    expect((await request.get(`${WEB}/en/pricing`)).status()).toBe(200);
  });

  test("an unknown locale is a 404", async ({ request }) => {
    expect((await request.get(`${WEB}/xx`)).status()).toBe(404);
  });

  test("the OG image answers 200 as an image", async ({ request }) => {
    const res = await request.get(`${WEB}/en/opengraph-image`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toMatch(/^image\//);
  });
});
