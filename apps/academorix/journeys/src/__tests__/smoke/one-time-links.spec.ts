import { randomUUID } from "node:crypto";

import { expect, test, type BrowserContext } from "@playwright/test";

import { inboxDomain, inboxMissing, mailedLink } from "../support/inbox";
import { declineConsent } from "../support/live/ui";
import { confirmOneTimeLink } from "../support/one-time-link";
import { smokeAcademy, smokeEnv, statePath, writesAllowed } from "./support/env";

/*
 * ACA-2199 on a deployed environment (staging): the two emailed one-time links, end to end in a real browser.
 * Open the emailed link: a page with one button, and nobody is signed in yet. Press it: Better Auth's redirect
 * lands on the console, signed in as the link's address. This is the proof the CTO asked for (the page's CSP
 * must let the form's redirect through to the console host).
 *
 * Run (staging, after the change is deployed there; never against production):
 *   cd apps/academorix/journeys
 *   SMOKE_WEB_URL=… SMOKE_CONSOLE_URL=https://staging.console.academorix.com SMOKE_API_URL=… \
 *   SMOKE_USER_EMAIL=… SMOKE_USER_PASSWORD=… SMOKE_COACH_EMAIL=… SMOKE_COACH_PASSWORD=… \
 *   SMOKE_ALLOW_WRITES=1 E2E_INBOX_RESEND_KEY=… E2E_INBOX_DOMAIN=<a domain that receives through Resend> \
 *   LINKS_MAGIC_EMAIL=<an existing staging account at that domain> \
 *   E2E_ONLY=smoke pnpm exec playwright test src/__tests__/smoke/one-time-links.spec.ts --project=smoke
 *
 * Skips (with the reason) when the inbox, the magic-link account or SMOKE_ALLOW_WRITES is missing, so the
 * regular smoke runs are unchanged. @mutating: the verification test creates an athlete with a new guardian in
 * the smoke academy (the guardian's address is a fresh one on the inbox domain), so `smoke:prod` never runs it.
 */

test.describe("@mutating one-time links on a deployed environment (ACA-2199)", () => {
  test.skip(!!inboxMissing(), inboxMissing() ?? "");

  test("magic link: open the email's link, press Sign in, land signed in on the console", async ({
    browser,
  }) => {
    const env = smokeEnv();
    const email = process.env.LINKS_MAGIC_EMAIL ?? "";
    test.skip(!email, "set LINKS_MAGIC_EMAIL (an existing staging account on E2E_INBOX_DOMAIN)");
    const context = await browser.newContext({
      baseURL: env.SMOKE_CONSOLE_URL,
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();

    await page.goto("/sign-in");
    await declineConsent(page);
    await page.getByLabel("Work email").fill(email);
    await page.getByRole("button", { name: "Continue" }).click();
    const picker = page.getByRole("list", { name: "Your academies" });
    const ask = page.getByRole("button", { name: "Email me a link" });
    await picker.or(ask).first().waitFor();
    if (await picker.isVisible())
      await picker.getByRole("button", { name: new RegExp(smokeAcademy()) }).click();
    const since = Date.now();
    await ask.click();
    await expect(page.getByTestId("magic-sent")).toContainText(email);

    const link = await mailedLink(context.request, email, since, /\/magic-link\/verify\?/);
    await page.goto(link);
    // The GET answered the page: nobody is signed in yet.
    await expect(page).toHaveURL(/\/auth\/magic-link\/verify\?/);
    expect(await signedInAs(context, env.SMOKE_API_URL)).toBe(null);

    await confirmOneTimeLink(page, "magic-link");
    await page.waitForURL((u) => u.origin === new URL(env.SMOKE_CONSOLE_URL).origin, {
      timeout: 30_000,
    });
    expect(await signedInAs(context, env.SMOKE_API_URL)).toBe(email.toLowerCase());
    await context.close();
  });

  test("email verification: open the email's link, press Confirm, land signed in on the console", async ({
    browser,
  }) => {
    test.skip(!writesAllowed(), "SMOKE_ALLOW_WRITES=1 is not set");
    const env = smokeEnv();
    const run = `${Date.now().toString(36)}${randomUUID().slice(0, 4)}`;
    const email = `links-${run}@${inboxDomain()}`;

    // The smoke user adds an athlete with a NEW guardian: identity mails that guardian a verification link.
    const staff = await browser.newContext({ storageState: statePath("user") });
    const since = Date.now();
    const created = await staff.request.post(`${env.SMOKE_API_URL}/people/athletes`, {
      headers: { origin: env.SMOKE_CONSOLE_URL, "idempotency-key": randomUUID() },
      data: {
        athlete: {
          firstName: "Link",
          lastName: `Check ${run}`,
          dateOfBirth: "2016-03-01",
          gender: "male",
        },
        guardians: [
          {
            firstName: "Links",
            lastName: `Guardian ${run}`,
            email,
            relationship: "parent",
            isPrimary: true,
          },
        ],
        documents: [],
        enrollment: null,
        membership: null,
      },
    });
    expect(created.ok(), `create the athlete: ${created.status()} ${await created.text()}`).toBe(
      true,
    );
    await staff.close();

    const context = await browser.newContext({
      baseURL: env.SMOKE_CONSOLE_URL,
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    const link = await mailedLink(context.request, email, since, /\/verify-email\?/);
    await page.goto(link);
    await expect(page).toHaveURL(/\/auth\/verify-email\?/);
    expect(await signedInAs(context, env.SMOKE_API_URL)).toBe(null);

    await confirmOneTimeLink(page, "email-verification");
    await page.waitForURL((u) => u.origin === new URL(env.SMOKE_CONSOLE_URL).origin, {
      timeout: 30_000,
    });
    expect(await signedInAs(context, env.SMOKE_API_URL)).toBe(email);
    await context.close();
  });
});

/** The signed-in address of this browser on the API (Better Auth's get-session), or null. */
async function signedInAs(context: BrowserContext, api: string): Promise<string | null> {
  const r = await context.request.get(`${api}/auth/get-session`);
  if (!r.ok()) return null;
  const body = (await r.json().catch(() => null)) as { user?: { email?: string } } | null;
  return body?.user?.email?.toLowerCase() ?? null;
}
