import type { Page } from "@playwright/test";

import { API_URL } from "../api/support/env";
import { expect, test } from "../support/console-test";
import { confirmOneTimeLink } from "../support/one-time-link";
import { markWhatsNewSeen, setToursAutoplay } from "../support/tours";
import { choose } from "../support/ui";

/*
 * Self-serve sign-up (apps/academorix/console/src/routes/sign-up.tsx), owner decision 2026-10-03: no Free
 * plan — every new academy starts a 15-day trial with Pro features and no card.
 *   /sign-up → account → the demo verification link → academy (live slug check) → a full load
 *   of /?welcome=1 on the new, blank academy → the onboarding checklist and the trial banner
 *   ("ends in 15 days") → Settings → Plan lists Starter / Pro / Business with AED prices →
 *   choosing Pro makes the plan active and the banner goes.
 * The new academy survives the full load; everything after it stays inside the SPA.
 */

async function dismissConsent(page: Page) {
  const necessary = page
    .locator("[data-consent-banner]")
    .getByRole("button", { name: /^(Necessary only|الضروري فقط)$/ });
  if (await necessary.isVisible().catch(() => false)) await necessary.click();
}

/*
 * A brand-new owner gets the first-visit section story (opens at 900 ms) and "what's new"
 * (1500 ms) over the dashboard, and either modal hides the page from every role locator. The
 * settings writes stop them for later pages; one already on its way is closed here.
 */
async function closeFirstVisitModals(page: Page) {
  const whatsNew = page.getByTestId("whats-new-dialog");
  const story = page.getByTestId("story-dialog");
  for (let i = 0; i < 3; i++) {
    const open = await whatsNew
      .or(story)
      .first()
      .waitFor({ state: "visible", timeout: 3_000 })
      .then(() => true)
      .catch(() => false);
    if (!open) return;
    if (await story.isVisible().catch(() => false)) {
      await story.getByRole("button", { name: "Skip tour" }).click();
      await expect(story).toHaveCount(0);
    }
    if (await whatsNew.isVisible().catch(() => false)) {
      await whatsNew.getByRole("button", { name: "Got it" }).click();
      await expect(whatsNew).toHaveCount(0);
    }
  }
}

test.describe("self-serve sign-up (15-day trial)", () => {
  test.use({ persona: null });

  test("account → verify → academy → checklist + trial banner → choose a plan", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const email = `owner.${Date.now()}@falcon.example`;
    // A fresh academy per run: a retry (or a rerun on the same database) must not meet the
    // address the first attempt took.
    const academyName = `Falcon Swim Club ${Date.now() % 1e6}`;
    const academySlug = academyName.toLowerCase().replace(/\s+/g, "-");

    await test.step("1 · account", async () => {
      await page.goto("/sign-up");
      await dismissConsent(page);
      await expect(
        page.getByRole("heading", { name: "Create your academy", level: 1 }),
      ).toBeVisible();
      await expect(page.getByText("Step 1 of 4")).toBeVisible();
      await page.getByLabel("First name").fill("Huda");
      await page.getByLabel("Last name").fill("Falcon");
      await page.getByLabel("Work email").fill(email);
      await page.getByLabel("Password", { exact: true }).fill("short");
      await page.getByRole("button", { name: "Create account" }).click();
      // The Platform Minimum is 8 characters (owner decision 2026-10-04); an academy may only lengthen it.
      await expect(page.getByText("Use at least 8 characters")).toBeVisible();
      await page.getByLabel("Password", { exact: true }).fill("a-long-demo-password");
      await page.getByRole("button", { name: "Create account" }).click();
    });

    await test.step("2 · verify with the demo link", async () => {
      // The dev outbox's link names the API as 127.0.0.1:<port>, but the console talks to
      // localhost:<port> and a cookie set on one host is not sent to the other: verified there, the
      // browser would hold no session and the page would say "go back to the device where you
      // started". Send the link to the host the console uses, as a deployed academy's one origin is.
      // The port is the row's own API port (E2E_API_URL), 4000 by default.
      const apiPort = new URL(API_URL).port || "4000";
      await page.route(`http://127.0.0.1:${apiPort}/auth/verify-email*`, (route) =>
        route.fulfill({
          status: 302,
          headers: { location: route.request().url().replace("127.0.0.1", "localhost") },
        }),
      );
      await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
      await expect(page.getByText(email)).toBeVisible();
      await page.getByRole("button", { name: "Open the verification link (demo)" }).click();
      // ACA-2199: the link opens a page with one button; pressing it verifies and signs in.
      await confirmOneTimeLink(page, "email-verification");
    });

    await test.step("3 · academy details with the live slug check", async () => {
      // ACA-2135: this spec walks the standard 15-day trial (as once founding places are used up):
      // the local-only hook picks it for this address only, used once by its sign-up.
      const choice = await page.request.post(`${API_URL}/dev/tenancy/founding-choice`, {
        data: { email, founding: false },
      });
      expect(choice.ok(), `POST /dev/tenancy/founding-choice: ${choice.status()}`).toBe(true);
      await expect(page.getByRole("heading", { name: "Tell us about your academy" })).toBeVisible();
      await expect(page.getByText("Step 3 of 4")).toBeVisible();
      await page.getByLabel("Academy name").fill(academyName);
      const slug = page.getByRole("textbox", { name: /Workspace address/ });
      await expect(slug).toHaveValue(academySlug);
      const status = page.getByTestId("slug-status");
      await expect(status).toContainText("Available");

      // A taken address offers a free alternative.
      await slug.fill("elite");
      await expect(status).toContainText("That address is taken");
      await status.getByRole("button", { name: /^Use elite-/ }).click();
      await expect(slug).toHaveValue(/^elite-\d+$/);
      await expect(status).toContainText("Available");
      await slug.fill(academySlug);
      await expect(status).toContainText("Available");
      await expect(page.getByText(`${academySlug}.academorix.com`)).toBeVisible();

      await page.getByRole("button", { name: "Swimming", exact: true }).click();
      await expect(page.getByRole("button", { name: "Swimming", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await choose(page, page.getByRole("button", { name: /Country/ }), "United Arab Emirates");
      await page.getByRole("button", { name: "Create academy" }).click();
    });

    await test.step("4 · done, then a full load of the console", async () => {
      await expect(page.getByText(`${academyName} is ready`)).toBeVisible();
      // The founder's academy journey starts here (spec 045): a full load of its first-run wizard,
      // then "Finish later" saves the run and opens the dashboard. (`/?welcome=1` is only the
      // fallback when the journeys could not be started.)
      await page.waitForURL(/\/(onboarding\/academy|\?welcome=1)$/, { timeout: 15_000 });
      if (page.url().endsWith("/onboarding/academy")) {
        await page.getByRole("button", { name: "Finish later" }).click();
        await page.waitForURL(/\/(\?welcome=1)?$/, { timeout: 15_000 });
      }
      await dismissConsent(page);
      const checklist = page.getByTestId("onboarding-checklist");
      await expect(checklist).toBeVisible({ timeout: 20_000 });
      await expect(checklist.getByRole("link", { name: /Add your first team/ })).toHaveAttribute(
        "href",
        "/teams",
      );
      const cookies = await page.context().cookies();
      expect(cookies.find((c) => c.name === "amx_signed_in")?.value).toBe("1");
    });

    await test.step("the new owner's first-visit tours are off", async () => {
      // page.request carries the new owner's session cookie (the browser context's), as the
      // seeded personas' auth setup does.
      await markWhatsNewSeen(page.request);
      await setToursAutoplay(page.request, false);
      await closeFirstVisitModals(page);
    });

    await test.step("the trial banner counts down and leads to the plans", async () => {
      const banner = page.getByTestId("trial-banner");
      await expect(banner).toContainText("Your 15-day free trial ends in 15 days");
      await banner.getByRole("button", { name: "Choose plan" }).click();
      await expect(page).toHaveURL(/\/settings\/plan$/);
      await expect(page.getByText("15-day free trial · 15 days left")).toBeVisible();
      const choices = page.getByTestId("plan-choices");
      await expect(choices).toContainText(/AED\s?249/);
      await expect(choices).toContainText(/AED\s?449/);
      await expect(choices).toContainText(/AED\s?1,099/);
      await expect(choices).toContainText("Most popular");
      await expect(choices.getByRole("button", { name: "Contact sales" })).toBeVisible();
    });

    await test.step("choosing Pro makes the plan active and ends the trial banner", async () => {
      await page.getByTestId("plan-choices").getByRole("button", { name: "Choose Pro" }).click();
      await expect(page.getByText("You're on Pro now.")).toBeVisible();
      await expect(page.getByTestId("trial-banner")).toHaveCount(0);
      await expect(
        page.getByTestId("plan-choices").getByRole("button", { name: "Current plan" }),
      ).toBeDisabled();
    });
  });

  test("a plan from the pricing page starts the trial; Enterprise starts with a demo", async ({
    page,
  }) => {
    await page.goto("/sign-up?plan=pro");
    await dismissConsent(page);
    await expect(
      page.getByRole("heading", { name: "Create your academy", level: 1 }),
    ).toBeVisible();
    await expect(page.getByLabel("Work email")).toBeVisible();

    await page.goto("/sign-up?plan=enterprise");
    const panel = page.getByTestId("demo-plan");
    await expect(
      panel.getByRole("heading", { name: "This plan starts with a demo" }),
    ).toBeVisible();
    const book = panel.getByRole("link", { name: "Book a demo" });
    await expect(book).toHaveAttribute("href", /\/demo\?plan=enterprise$/);
    await expect(page.getByLabel("Work email")).toHaveCount(0);
    await panel.getByRole("link", { name: "Start the free trial instead" }).click();
    await expect(
      page.getByRole("heading", { name: "Create your academy", level: 1 }),
    ).toBeVisible();
  });
  test("renders right-to-left in Arabic", async ({ page }) => {
    await page.goto("/sign-up");
    await dismissConsent(page);
    // The sign-in frame's language control (LanguageMenu): a menu of radio items up to
    // LANGUAGE_MENU_MAX languages, past it a searchable dialog list of options. Pick Arabic in either.
    await page.getByTestId("language-menu").click();
    await page
      .getByRole("option", { name: /العربية/ })
      .or(page.getByRole("menuitemradio", { name: /العربية/ }))
      .first()
      .click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "أنشئ أكاديميتك", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "إنشاء الحساب" })).toBeVisible();
  });
});
