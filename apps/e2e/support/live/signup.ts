import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";

import { confirmOneTimeLink } from "../one-time-link";
import { markWhatsNewSeen, setToursAutoplay } from "../tours";
import { API_URL } from "./env";
import { declineConsent, pick, shell } from "./ui";

/*
 * Self-serve sign-up through the real UI (apps/academorix/console/src/routes/sign-up.tsx). Needs a LOCAL
 * backend: the verification "email" is read from its dev outbox (`GET /dev/signup-outbox`, the
 * one the console's "Open the verification link (demo)" shortcut reads) and opened in a tab of
 * its own. Each call creates a throw-away academy with a
 * unique address, so journeys never collide and never touch the demo world.
 */

export interface NewAcademy {
  email: string;
  password: string;
  academy: string;
  slug: string;
  run: string;
}

/**
 * Which sign-up path the new academy takes (ACA-2135): `founding` (a founding place, 12 months free
 * on Pro) or `trial` (the standard 15-day trial, as when the places are used up). Set through the
 * local-only `POST /dev/tenancy/founding-choice` for this run's address only, used once by its
 * sign-up and forgotten after; no Ops setting is written, so parallel journeys never see it.
 * Omitted, the backend's own rule applies (founding while places remain).
 */
export type SignupPath = "founding" | "trial";

export async function signUpAcademy(
  page: Page,
  prefix = "Falcon Swim",
  path?: SignupPath,
): Promise<NewAcademy> {
  const run = `${Date.now().toString(36)}${randomUUID().slice(0, 4)}`;
  const created: NewAcademy = {
    email: `owner.${run}@falcon.example`,
    password: `pw-${randomUUID()}`, // generated per run; the account is throw-away
    academy: `${prefix} ${run}`,
    slug: `falcon-${run}`,
    run,
  };
  if (!path) return signUpSteps(page, created);
  await setFoundingChoice(page, created.email, path === "founding");
  try {
    return await signUpSteps(page, created);
  } finally {
    // Used by the sign-up already; forgotten here too when the sign-up stopped before it.
    await setFoundingChoice(page, created.email, null);
  }
}

async function setFoundingChoice(page: Page, email: string, founding: boolean | null) {
  const r = await page.request.post(`${API_URL}/dev/tenancy/founding-choice`, {
    data: { email, founding },
  });
  expect(r.ok(), `POST /dev/tenancy/founding-choice: ${r.status()}`).toBe(true);
}

async function signUpSteps(page: Page, created: NewAcademy): Promise<NewAcademy> {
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
    // The link is opened the way a person opens it from their mail: in a tab of its own. The
    // tab that started sees the address verified and continues by itself (verify-step.tsx).
    // Opening it in place would need the link's API host (Encore's 127.0.0.1) to be the one
    // the console calls (localhost): its session cookie would land on the other host.
    const outbox = await page.request.get(`${API_URL}/dev/signup-outbox`, {
      params: { email: created.email },
    });
    expect(outbox.ok(), `GET /dev/signup-outbox: ${outbox.status()}`).toBe(true);
    const link = ((await outbox.json()) as { entry: { url: string } | null }).entry?.url;
    expect(link, "the outbox holds the verification link").toMatch(/^https?:\/\//);
    const mail = await page.context().newPage();
    await mail.goto(link!);
    await confirmOneTimeLink(mail, "email-verification"); // ACA-2199: the button verifies, never the GET
    await expect(page.getByRole("heading", { name: "Tell us about your academy" })).toBeVisible({
      timeout: 30_000,
    });
    await mail.close();
  });

  await test.step("sign up · academy details", async () => {
    await page.getByLabel("Academy name").fill(created.academy);
    await page.getByRole("textbox", { name: /Workspace address/ }).fill(created.slug);
    await expect(page.getByTestId("slug-status")).toContainText("Available");
    await page.getByRole("button", { name: "Swimming", exact: true }).click();
    await pick(page, page.getByRole("button", { name: /Country/ }), "United Arab Emirates");
    await page.getByRole("button", { name: "Create academy" }).click();
    // The founder lands in the academy journey (sign-up's Done step); "Finish later" puts it off
    // server-side and opens the console. `/?welcome=1` is the fallback when starting it fails.
    await page.waitForURL(/\/onboarding\/academy$|\/\?welcome=1$/, { timeout: 30_000 });
    if (new URL(page.url()).pathname.startsWith("/onboarding")) {
      await page.getByRole("button", { name: "Finish later" }).click();
      await page.waitForURL((u) => !u.pathname.startsWith("/onboarding"));
    }
    await expect(shell(page)).toBeVisible();
    await declineConsent(page);
  });

  await test.step("sign up · put off the tours, as the console suite does for its personas", async () => {
    // A new founder's console opens "What's new" and the section's walkthrough over the page;
    // both hide it from role locators. Recorded through the founder's own settings, then a fresh
    // load reads them. The walkthrough opens 900 ms after a page settles, so the check waits past
    // that; a write the page raced (it records what it showed) is simply made again.
    await expect(async () => {
      await setToursAutoplay(page.context().request, false);
      await markWhatsNewSeen(page.context().request);
      const read = page.waitForResponse((r) => r.url().includes("/settings/effective?scope=user"));
      await page.reload();
      await read;
      await expect(shell(page)).toBeVisible();
      await page.waitForTimeout(1_500);
      await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 500 });
    }).toPass({ timeout: 45_000 });
  });

  return created;
}
