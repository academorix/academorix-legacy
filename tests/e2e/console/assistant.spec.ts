import { mkdirSync } from "node:fs";

import { expect, openConsole, test } from "../support/console-test";

/*
 * The Academorix Assistant: one panel (✨ header button or ⌘J), no AI pages, built from HeroUI
 * Pro's AI components. The engine isn't built — a prompt is recorded and answered with a
 * fixed "coming soon" note, with a *preview* of the steps the Engine will take.
 */

const SHOTS = ".cache/screens";

test.describe("Academorix Assistant (owner)", () => {
  test("the ✨ button opens the panel; a prompt gets the coming-soon reply", async ({ page }) => {
    await openConsole(page, "/");
    await page.getByTestId("assistant-button").click();
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("heading", { name: "What I can do" })).toBeVisible();
    for (const a of [
      "Coach brief",
      "Academy insights",
      "Athlete progress",
      "Family weekly summary",
    ])
      await expect(panel.getByRole("button", { name: new RegExp(a) })).toBeVisible();
    await expect(panel.getByText("Parent summary")).toHaveCount(0);
    // ⌘J / the button land in the composer.
    const input = panel.getByTestId("assistant-input");
    await expect(input).toBeFocused();
    await input.fill("Who's missing this week?");
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    // The thread: the user's message, a brief saving state, then the honest reply.
    await expect(panel.getByText("Who's missing this week?", { exact: true })).toBeVisible();
    await expect(panel.getByText("Saving your request…").first()).toBeVisible();
    const reply = panel.getByTestId("assistant-reply").last();
    await expect(reply).toContainText("The Academorix Engine is coming soon");
    await expect(reply).toContainText("we saved your request");
    // The Engine preview is collapsed and labelled a preview.
    const preview = reply.getByRole("button", { name: /Preview — how the Engine will work/ });
    await expect(preview).toBeVisible();
    await preview.click();
    for (const step of [
      "Collect the signals",
      "Understand the context",
      "Weigh what matters",
      "Draft",
      "Check before it's shown",
    ])
      await expect(reply.getByText(step, { exact: true })).toBeVisible();
    await expect(reply.getByRole("button", { name: "Copy" })).toBeVisible();
    // Enter submits too; the saved request shows under Recent requests.
    await input.fill("Summarise this week");
    await input.press("Enter");
    await expect(panel.getByTestId("assistant-reply")).toHaveCount(2);
    await expect(panel.getByTestId("assistant-reply").last()).toContainText(
      "we saved your request",
    );
    await expect(panel.getByRole("grid", { name: "Recent requests" })).toContainText(
      "Summarise this week",
    );
    await panel.getByRole("button", { name: "Notify me" }).click();
    await expect(panel.getByText("You're on the list")).toBeVisible();
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/assistant-1440.png` });
  });

  test("⌘J toggles it and the palette has no AI pages", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    await page.keyboard.press("ControlOrMeta+j");
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("button", { name: /Who's missing this week\?/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    const nav = page.getByRole("complementary", { name: "Console navigation" });
    await expect(nav.getByText("Coach assistant")).toHaveCount(0);
    await expect(nav.getByText("Academorix Intelligence")).toHaveCount(0);
  });

  test("✨ Summarise on an athlete carries the athlete as context", async ({ page }) => {
    await openConsole(page, "/people/athletes/ath_adam");
    const drawer = page.getByRole("dialog").last();
    await drawer.getByTestId("summarise-chip").click();
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await expect(panel.getByTestId("assistant-context")).toContainText("Athlete · Adam");
    const reply = panel.getByTestId("assistant-reply").last();
    await expect(reply).toContainText("coming soon");
    // The request's source chip names the record it is about.
    await expect(reply).toContainText("Athlete · Adam");
  });

  test("the thread persists when the panel closes and reopens", async ({ page }) => {
    await openConsole(page, "/");
    await page.keyboard.press("ControlOrMeta+j");
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await panel.getByTestId("assistant-input").fill("Draft a family update");
    await panel.getByTestId("assistant-input").press("Enter");
    await expect(panel.getByTestId("assistant-reply").last()).toContainText("we saved");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await page.keyboard.press("ControlOrMeta+j");
    await expect(
      panel.getByRole("list", { name: "Your requests" }).getByText("Draft a family update", {
        exact: true,
      }),
    ).toBeVisible();
  });

  test("an old /ai link lands on a page with the assistant open", async ({ page }) => {
    await page.goto("/ai/coach");
    await expect(page.getByRole("dialog", { name: "Academorix Assistant" })).toBeVisible();
    await expect(page).not.toHaveURL(/\/ai/);
    await expect(page).not.toHaveURL(/assistant=/);
  });
});

test.describe("Academorix Assistant at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });
  test("opens as a bottom sheet from the header", async ({ page }) => {
    await page.goto("/");
    const button = page.getByTestId("assistant-button");
    await expect(button).toBeVisible();
    const box = (await button.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(43.5);
    await button.click();
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await expect(panel).toBeVisible();
    await page.waitForTimeout(700); // the sheet's rise
    const p = (await panel.boundingBox())!;
    expect(p.width).toBeGreaterThanOrEqual(370);
    await expect(panel.getByTestId("assistant-input")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Send", exact: true })).toBeVisible();
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/assistant-375.png` });
  });
});

test.describe("Academorix Assistant in Arabic", () => {
  test("the panel reads right to left", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("academorix.console.locale", "ar"));
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.getByTestId("assistant-button").click();
    const panel = page.getByRole("dialog", { name: "مساعد Academorix" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("heading", { name: "ما يمكنني فعله" })).toBeVisible();
    await panel.getByTestId("assistant-input").fill("لخّص هذا الأسبوع");
    await panel.getByRole("button", { name: "إرسال", exact: true }).click();
    await expect(panel.getByTestId("assistant-reply").last()).toContainText("حفظنا طلبك");
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/assistant-ar.png` });
  });
});
