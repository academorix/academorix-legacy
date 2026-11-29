import { randomBytes, randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import { signInAs } from "../api/support/personas";
import { mailpitAnswers } from "../support/console-auth";
import { expect, test } from "../support/console-test";
import { confirmOneTimeLink } from "../support/one-time-link";
import { personas } from "../support/personas";

/*
 * A brand-new invitee accepts a staff invite end to end, against the REAL local backend
 * (`encore run`, seeded with `POST /dev/seed`, Mailpit on :8025):
 *
 *   owner invites a new address → the emailed link opens the invite landing → "Create an
 *   account" → sign-up (password) → the verification link from Mailpit → back on the invite
 *   (not academy sign-up) → Accept → the console, inside the inviting academy.
 *
 * Also: the landing shows a per-field error (never the server's text) for a spent invite.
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

test.describe("staff invite: a brand-new invitee (real API)", () => {
  test.use({ persona: null });

  test("signs up from the invite, verifies, accepts and lands in the academy", async ({ page }) => {
    test.skip(
      !(await mailpitAnswers(MAILPIT)),
      `Mailpit does not answer on ${MAILPIT}: the invite and verification links cannot be read`,
    );
    const owner = await signInAs(personas.owner.email);
    const email = `e2e-invite-${randomUUID().slice(0, 8)}@example.com`;
    const since = Date.now();
    const created = await owner.client.post("/iam/invites", {
      email,
      name: "Invite E2E",
      role: "front_desk",
      teamIds: [],
    });
    test.skip(
      created.status === 412 || /plan/i.test(created.message ?? ""),
      `plan limit reached: ${created.message}`,
    );
    expect(created.ok, `invite created: ${created.status} ${created.code}`).toBe(true);

    // 1. The invite link opens the landing, branded for the academy.
    const invite = await mailedLink(page, email, since, /\/invite\/accept\?token=/);
    await page.goto(new URL(invite).pathname + new URL(invite).search);
    await expect(page.getByTestId("invite-accept")).toBeVisible();

    // 2. Create the account (password) — sign-up carries the invite.
    await page.getByRole("button", { name: "Create an account" }).click();
    await expect(page).toHaveURL(/\/sign-up\?invite=/);
    await page.getByLabel("First name").fill("Invite");
    await page.getByLabel("Last name").fill("Tester");
    await page.getByLabel("Work email").fill(email);
    await page
      .getByLabel("Password", { exact: true })
      .fill(`Inv-${randomBytes(9).toString("base64url")}`);
    const verifySince = Date.now();
    await page.getByRole("button", { name: "Create account" }).click();

    // 3. The verification link (carries the invite, so it works on any device).
    const verify = await mailedLink(page, email, verifySince, /verify-email|token=/);
    await page.goto(verify);
    await confirmOneTimeLink(page); // ACA-2199: the page's button verifies, never the GET

    // 4. Back on the invite — not on "create your academy".
    await expect(page).toHaveURL(/\/invite\/accept\?token=/, { timeout: 30_000 });
    await page.getByRole("button", { name: "Accept invitation" }).click();

    // 5. Inside the inviting academy's console.
    await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible({
      timeout: 30_000,
    });

    // The spent link now shows the invite field's message, not the server's text.
    await page.goto(new URL(invite).pathname + new URL(invite).search);
    await page.getByRole("button", { name: "Accept invitation" }).click();
    await expect(page.getByTestId("invite-error")).toContainText("can't be accepted");
    await expect(page.getByTestId("invite-error")).not.toContainText("invite not found");
  });
});
