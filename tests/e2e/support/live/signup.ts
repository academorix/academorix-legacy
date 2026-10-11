import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import { declineConsent, pick } from "./ui";

/*
 * Self-serve sign-up through the real UI (apps/console/src/routes/sign-up.tsx). Needs a LOCAL
 * backend: the verification "email" is read from its dev outbox through the console's
 * "Open the verification link (demo)" shortcut. Each call creates a throw-away academy with a
 * unique address, so journeys never collide and never touch the demo world.
 */

export interface NewAcademy {
  email: string;
  password: string;
  academy: string;
  slug: string;
  run: string;
}

export async function signUpAcademy(page: Page, prefix = "Falcon Swim"): Promise<NewAcademy> {
  const run = `${Date.now().toString(36)}${randomUUID().slice(0, 4)}`;
  const created: NewAcademy = {
    email: `owner.${run}@falcon.example`,
    password: `pw-${randomUUID()}`, // generated per run; the account is throw-away
    academy: `${prefix} ${run}`,
    slug: `falcon-${run}`,
    run,
  };

  await test.step("sign up · account", async () => {
    await page.goto("/sign-up");
    await declineConsent(page);
    await expect(
      page.getByRole("heading", { name: "Create your academy", level: 1 }),
    ).toBeVisible();
    await page.getByLabel("First name").fill("Huda");
    await page.getByLabel("Last name").fill("Falcon");
    await page.getByLabel("Work email").fill(created.email);
    await page.getByLabel("Password", { exact: true }).fill(created.password);
    await page.getByRole("button", { name: "Create account" }).click();
  });

  await test.step("sign up · verify with the local outbox link", async () => {
    await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
    const open = page.getByRole("button", { name: "Open the verification link (demo)" });
    await expect(open).toBeEnabled(); // enabled once the backend's outbox holds the link
    await open.click();
    await expect(page.getByRole("heading", { name: "Tell us about your academy" })).toBeVisible();
  });

  await test.step("sign up · academy details", async () => {
    await page.getByLabel("Academy name").fill(created.academy);
    await page.getByRole("textbox", { name: /Workspace address/ }).fill(created.slug);
    await expect(page.getByTestId("slug-status")).toContainText("Available");
    await page.getByRole("button", { name: "Swimming", exact: true }).click();
    await pick(page, page.getByRole("button", { name: /Country/ }), "United Arab Emirates");
    await page.getByRole("button", { name: "Create academy" }).click();
    await page.waitForURL(/\/\?welcome=1$/);
    await declineConsent(page);
  });

  return created;
}
