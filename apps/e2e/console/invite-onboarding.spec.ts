import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import { API_URL } from "../api/support/env";
import { signInAs } from "../api/support/personas";
import { mailpitAnswers } from "../support/console-auth";
import { expect, test } from "../support/console-test";
import { confirmOneTimeLink } from "../support/one-time-link";
import { personas } from "../support/personas";

/*
 * ACA-2143 (pilot blocker): a NEW member invited as staff goes through the personal onboarding
 * journey, against the REAL local backend (`encore run`, seeded with `POST /dev/seed`, Mailpit on
 * :8025):
 *
 *   owner invites a new address → the emailed link opens the invite landing → "Sign in to accept"
 *   → "Email me a link" → the sign-in link from Mailpit → back on the invite → Accept → the
 *   journey opens (/onboarding/personal) → language, appearance, notifications, preferences →
 *   security: a passkey is added (Chromium's virtual authenticator over CDP) → the tour step,
 *   which crashed with "Tenancy hooks must be used inside <TenantProvider>" → the finish page →
 *   the dashboard, inside the inviting academy (the session's active tenant).
 *
 * The account is new and random, so the steps' writes (language, notifications, the passkey)
 * touch no shared persona.
 */

const MAILPIT = (process.env.MAILPIT_URL ?? "http://localhost:8025").replace(/\/$/, "");

/** The first link in the newest email to `to` sent after `since` whose URL matches `pattern`. */
async function mailedLink(page: Page, to: string, since: number, pattern: RegExp): Promise<string> {
  let link = "";
  await expect(async () => {
    const found = await page.request.get(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}&limit=10`,
    );
    const { messages } = (await found.json()) as { messages: { ID: string; Created: string }[] };
    for (const m of messages.filter((x) => Date.parse(x.Created) >= since - 5_000)) {
      const body = (await (await page.request.get(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as {
        Text: string;
        HTML: string;
      };
      const hit = `${body.Text}\n${body.HTML}`
        .match(/https?:\/\/[^\s"<>]+/g)
        ?.map((u) => u.replace(/&amp;/g, "&"))
        .find((u) => pattern.test(u));
      if (hit) link = hit;
    }
    expect(link, `an email to ${to} with a ${pattern} link`).not.toBe("");
  }).toPass({ timeout: 30_000 });
  return link;
}

const pathOf = (url: string) => new URL(url).pathname + new URL(url).search;

/** The journey's own Continue (the step's footer), once the step titled `title` is showing. */
async function continueFrom(page: Page, title: string | RegExp) {
  await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
}

test.describe("staff invite: a new member's personal onboarding (real API)", () => {
  test.use({ persona: null });

  test("invite, accept, email-link sign-in, every onboarding step with a passkey, the academy", async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "the CDP virtual authenticator is Chromium-only");
    test.skip(
      !(await mailpitAnswers(MAILPIT)),
      `Mailpit does not answer on ${MAILPIT}: the invite and sign-in links cannot be read`,
    );
    // Two emails, an accept, six steps and two console loads.
    test.slow();

    // The steps save the member's language and digits: this account is new, so let them through
    // (the suite blocks those writes only to protect the shared personas).
    await page.unroute("**/settings/values");

    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    // 0. The owner invites a brand-new address.
    const owner = await signInAs(personas.owner.email);
    const email = `e2e-onb-${randomUUID().slice(0, 8)}@example.com`;
    const since = Date.now();
    const created = await owner.client.post("/iam/invites", {
      email,
      name: "Onboarding E2E",
      role: "front_desk",
      teamIds: [],
    });
    test.skip(
      created.status === 412 || /plan/i.test(created.message ?? ""),
      `plan limit reached: ${created.message}`,
    );
    expect(created.ok, `invite created: ${created.status} ${created.code}`).toBe(true);

    // 1. The invite link opens the landing; signed out, it offers a sign-in that comes back here.
    const invite = pathOf(await mailedLink(page, email, since, /\/invite\/accept\?token=/));
    await page.goto(invite);
    await expect(page.getByTestId("invite-accept")).toBeVisible();
    await page.getByRole("button", { name: "Sign in to accept" }).click();
    await expect(page).toHaveURL(/\/sign-in\?next=/);
    // ACA-2145: sign-in keeps the inviting academy's brand (its logo and name, "Powered by").
    await expect(page.locator('[data-auth-frame="academy"]')).toBeVisible();
    await expect(page.getByTestId("auth-powered-by")).toBeVisible();
    const necessary = page
      .locator("[data-consent-banner]")
      .getByRole("button", { name: /^(Necessary only|الضروري فقط)$/ });
    if (await necessary.isVisible().catch(() => false)) await necessary.click();

    // 2. Email-link sign-in (a new address: the link creates the account, already verified).
    const field = page.getByLabel("Work email");
    await expect(async () => {
      await field.fill(email);
      await expect(field).toHaveValue(email, { timeout: 1_000 });
    }).toPass();
    await page.getByRole("button", { name: "Continue" }).click();
    const linkSince = Date.now();
    await page.getByRole("button", { name: "Email me a link" }).click();
    await expect(page.getByTestId("magic-sent")).toContainText(email);
    const signInLink = await mailedLink(page, email, linkSince, /^(?!.*\/invite\/accept).*token=/);
    await page.goto(signInLink);
    await confirmOneTimeLink(page, "magic-link"); // ACA-2199: the page's button signs in, never the GET

    // 3. Back on the invite (the link's way back), signed in: accept.
    await page.waitForURL((u) => !/token=/.test(u.search) || /\/invite\/accept/.test(u.pathname), {
      timeout: 30_000,
    });
    if (!/\/invite\/accept/.test(new URL(page.url()).pathname)) await page.goto(invite);
    // ACA-2145: the accept screen names the inviting academy, in its brand.
    await expect(page.locator('[data-auth-frame="academy"]')).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByTestId("invite-accept").getByRole("heading", { level: 1 }),
    ).not.toHaveText(/an academy/);
    await page.getByRole("button", { name: "Accept invitation" }).click({ timeout: 30_000 });

    // 4. Accepting starts the personal journey, and the console opens it first.
    await expect(page).toHaveURL(/\/onboarding\/personal/, { timeout: 30_000 });
    await continueFrom(page, "Choose your language");
    await continueFrom(page, "Make it yours");
    await continueFrom(page, "What should we tell you about?");
    await continueFrom(page, "A few preferences");

    // 5. Security: add a passkey in place (the virtual authenticator answers the prompt).
    await expect(page.getByRole("heading", { name: "Protect your account" })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole("button", { name: "Add a passkey" }).click();
    const passkeyForm = page.locator("form", { has: page.getByLabel("Name this passkey") });
    await passkeyForm.getByLabel("Name this passkey").fill("E2E laptop");
    await passkeyForm.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Passkey added").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Your account is protected.")).toBeVisible();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // 6. The tour step: where ACA-2143 crashed ("Something went wrong").
    await expect(page.getByRole("heading", { name: "Find your way around" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // 7. The finish page, then the dashboard inside the inviting academy.
    await expect(page.getByTestId("onboarding-celebration")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/You're all set/)).toBeVisible();
    await page.getByRole("button", { name: "Go to the dashboard" }).click();
    await expect(page).toHaveURL((u) => u.pathname === "/", { timeout: 30_000 });
    await expect(
      page.getByRole("heading", { level: 1, name: /Front desk today|Overview/ }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Something went wrong")).toHaveCount(0);

    // The academy is the session's (set by the accept), never one the page picked.
    const me = await page.request.get(`${API_URL}/identity/me`, {
      headers: { origin: new URL(page.url()).origin },
    });
    expect(me.ok(), `GET /identity/me: ${me.status()}`).toBe(true);
    expect(((await me.json()) as { activeTenantId?: string }).activeTenantId).toBe(owner.tenantId);
  });
});
