import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../support/fixtures";
import { spaGoto } from "../support/spa";
import { choose, fillDate } from "../support/ui";

/*
 * Self-serve sign-up on the fixture adapter (apps/console/src/routes/sign-up.tsx):
 *   /sign-up?plan=free → account → the demo verification link → academy (live slug check) →
 *   a full load of /?welcome=1 on the new, blank academy (Free plan) → the onboarding
 *   checklist → 5 athletes fit, the 6th gets the upgrade prompt.
 * The new academy survives the full load (its spec is in localStorage); its records don't, so
 * everything after the load stays inside the SPA.
 */

async function dismissConsent(page: Page) {
  const necessary = page
    .locator("[data-consent-banner]")
    .getByRole("button", { name: /^(Necessary only|الضروري فقط)$/ });
  if (await necessary.isVisible().catch(() => false)) await necessary.click();
}

/** Register one adult athlete (no guardian needed) through the stepped flow. */
async function registerAdult(page: Page, firstName: string): Promise<Locator> {
  await spaGoto(page, "/athletes/new");
  const flow = page.getByRole("dialog", { name: "Register athlete" });
  await flow.getByLabel("First name").fill(firstName);
  await flow.getByLabel("Last name").fill("Adult");
  await fillDate(flow.getByRole("group", { name: /Date of birth/ }), "1998-05-20");
  await choose(page, flow.getByRole("button", { name: /Gender/ }), "Female");
  const next = flow.getByRole("button", { name: "Continue" });
  await next.click(); // athlete
  await expect(flow.getByRole("heading", { name: "Guardians & consents", level: 2 })).toBeVisible();
  await next.click(); // guardians (an adult needs none)
  await expect(flow.getByRole("heading", { name: "Documents", level: 2 })).toBeVisible();
  await next.click(); // documents
  await expect(flow.getByRole("heading", { name: "Enrollment", level: 2 })).toBeVisible();
  await next.click(); // enrollment (no team yet)
  await expect(
    flow.getByRole("heading", { name: "Membership & first invoice", level: 2 }),
  ).toBeVisible();
  await next.click(); // membership
  await flow.getByRole("button", { name: "Register athlete" }).click();
  return flow;
}

test.describe("self-serve sign-up (Free plan)", () => {
  test.use({ persona: null });

  test("account → verify → academy → dashboard checklist → the 6th athlete needs an upgrade", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const email = `owner.${Date.now()}@falcon.example`;

    await test.step("1 · account", async () => {
      await page.goto("/sign-up?plan=free");
      await dismissConsent(page);
      await expect(
        page.getByRole("heading", { name: "Create your academy", level: 1 }),
      ).toBeVisible();
      await expect(page.getByText("Step 1 of 4")).toBeVisible();
      await page.getByLabel("First name").fill("Huda");
      await page.getByLabel("Last name").fill("Falcon");
      await page.getByLabel("Work email").fill(email);
      await page.getByLabel("Password").fill("short");
      await page.getByRole("button", { name: "Create account" }).click();
      await expect(page.getByText("Use at least 12 characters")).toBeVisible();
      await page.getByLabel("Password").fill("a-long-demo-password");
      await page.getByRole("button", { name: "Create account" }).click();
    });

    await test.step("2 · verify with the demo link", async () => {
      await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
      await expect(page.getByText(email)).toBeVisible();
      await page.getByRole("button", { name: "Open the verification link (demo)" }).click();
    });

    await test.step("3 · academy details with the live slug check", async () => {
      await expect(page.getByRole("heading", { name: "Tell us about your academy" })).toBeVisible();
      await expect(page.getByText("Step 3 of 4")).toBeVisible();
      await page.getByLabel("Academy name").fill("Falcon Swim Club");
      const slug = page.getByRole("textbox", { name: /Workspace address/ });
      await expect(slug).toHaveValue("falcon-swim-club");
      const status = page.getByTestId("slug-status");
      await expect(status).toContainText("Available");

      // A taken address offers a free alternative.
      await slug.fill("elite");
      await expect(status).toContainText("That address is taken");
      await status.getByRole("button", { name: /^Use elite-/ }).click();
      await expect(slug).toHaveValue(/^elite-\d+$/);
      await expect(status).toContainText("Available");
      await slug.fill("falcon-swim-club");
      await expect(status).toContainText("Available");
      await expect(page.getByText("falcon-swim-club.academorix.app")).toBeVisible();

      await page.getByRole("button", { name: "Swimming", exact: true }).click();
      await expect(page.getByRole("button", { name: "Swimming", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await choose(page, page.getByRole("button", { name: /Country/ }), "United Arab Emirates");
      await page.getByRole("button", { name: "Create academy" }).click();
    });

    await test.step("4 · done, then a full load of the console", async () => {
      await expect(page.getByText("Falcon Swim Club is ready")).toBeVisible();
      await page.waitForURL(/\/\?welcome=1$/, { timeout: 15_000 });
      await dismissConsent(page);
      const checklist = page.getByTestId("onboarding-checklist");
      await expect(checklist).toBeVisible({ timeout: 20_000 });
      await expect(checklist.getByRole("link", { name: /Add your first team/ })).toHaveAttribute(
        "href",
        "/teams",
      );
      await expect(checklist).toContainText("0 of 5 athletes on the Free plan");
      const cookies = await page.context().cookies();
      expect(cookies.find((c) => c.name === "amx_signed_in")?.value).toBe("1");
    });

    await test.step("5 athletes fit the Free plan", async () => {
      for (const name of ["Amal", "Bushra", "Dana", "Farah", "Lina"]) {
        const flow = await registerAdult(page, name);
        await expect(page).toHaveURL(/\/athletes\/ath_[a-z0-9_]+$/);
        await expect(flow).toBeHidden();
      }
    });

    await test.step("the 6th is blocked with the upgrade prompt", async () => {
      const flow = await registerAdult(page, "Maha");
      const prompt = flow.getByTestId("upgrade-prompt");
      await expect(prompt).toBeVisible();
      await expect(prompt).toContainText("You've reached your plan's limit");
      await expect(prompt).toContainText("The Free plan includes 5 athletes");
      await expect(prompt.getByRole("button", { name: "See plans" })).toBeVisible();
    });

    await test.step("the checklist counts them", async () => {
      await page.keyboard.press("Escape");
      await spaGoto(page, "/");
      await expect(page.getByTestId("onboarding-checklist")).toContainText(
        "5 of 5 athletes on the Free plan",
      );
    });
  });

  test("a paid plan starts with a demo", async ({ page }) => {
    await page.goto("/sign-up?plan=pro");
    await dismissConsent(page);
    const panel = page.getByTestId("demo-plan");
    await expect(
      panel.getByRole("heading", { name: "This plan starts with a demo" }),
    ).toBeVisible();
    const book = panel.getByRole("link", { name: "Book a demo" });
    await expect(book).toHaveAttribute("href", /\/demo\?plan=pro$/);
    await expect(page.getByLabel("Work email")).toHaveCount(0);
    await panel.getByRole("link", { name: "Start on Free instead" }).click();
    await expect(
      page.getByRole("heading", { name: "Create your academy", level: 1 }),
    ).toBeVisible();
  });

  test("renders right-to-left in Arabic", async ({ page }) => {
    await page.goto("/sign-up");
    await dismissConsent(page);
    await page.getByRole("button", { name: "العربية" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "أنشئ أكاديميتك", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "إنشاء الحساب" })).toBeVisible();
  });
});
