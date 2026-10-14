import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { declineConsent, fillDate, openConsole, pick, toastWith } from "../support/live/ui";
import { smokeEnv, statePath, writesAllowed } from "./support/env";

/*
 * @mutating — creates data. Runs only with SMOKE_ALLOW_WRITES=1, and only ever against the
 * dedicated smoke tenant on STAGING (the prod script excludes this tag).
 */
test.describe("@mutating", () => {
  test.skip(!writesAllowed(), "SMOKE_ALLOW_WRITES=1 is not set");
  test.use({ storageState: statePath("user"), viewport: { width: 1440, height: 900 } });

  test("sign-up reaches the verification step", async ({ browser }) => {
    const env = smokeEnv();
    // Signed out: the file's storageState would hand it the smoke user's session, and sign-up
    // signs out any session it finds — which kills that session for the tests running beside it.
    const context = await browser.newContext({
      baseURL: env.SMOKE_CONSOLE_URL,
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    const run = Date.now().toString(36);
    await page.goto("/sign-up");
    await page.getByLabel("First name").fill("Smoke");
    await page.getByLabel("Last name").fill("Run");
    await page.getByLabel("Work email").fill(`smoke+${run}@${new URL(env.SMOKE_WEB_URL).hostname}`);
    await page.getByLabel("Password", { exact: true }).fill(`pw-${randomUUID()}`);
    // A fresh browser gets the privacy banner over the button; by now it has rendered.
    await declineConsent(page);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
    await context.close();
  });

  test("issue an invoice in the smoke tenant", async ({ page }) => {
    const description = `Smoke invoice ${Date.now().toString(36)}`;
    await openConsole(page, "/finance/invoices");
    await page.getByRole("button", { name: "New invoice" }).click();
    const flow = page.getByRole("dialog", { name: "New invoice" });
    // An Autocomplete: its inner button is zero-width, the field group is what opens the list.
    const athlete = flow
      .getByRole("group")
      .filter({ has: page.getByRole("button", { name: /Athlete\*/ }) });
    await pick(page, athlete.first(), /./);
    await flow.getByRole("textbox", { name: /Line description/ }).fill(description);
    await flow.getByRole("textbox", { name: /Amount/ }).fill("1");
    await fillDate(
      flow.getByRole("group", { name: /Due on/ }),
      new Date(Date.now() + 30 * 86_400_000),
    );
    await flow.getByRole("button", { name: "Continue" }).click();
    await flow.getByRole("button", { name: /Issue|Confirm|Create/ }).click();
    await expect(toastWith(page, /issued/)).toBeVisible();
  });

  // Not automated yet: the Stripe test-card payment and the SMS/email test sends need UI
  // selectors that have not been exercised against staging. Keep them visible in the report.
  test.fixme("Stripe test payment settles the invoice", () => {});
  test.fixme("test SMS (Twilio) is delivered and logged", () => {});
  test.fixme("test email (Resend) is delivered and logged", () => {});
});
