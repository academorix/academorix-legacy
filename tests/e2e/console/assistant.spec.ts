import { mkdirSync } from "node:fs";

import { expect, openConsole, test } from "../support/fixtures";

/*
 * The Academorix Assistant: one panel (✨ header button or ⌘J), no AI pages. The engine
 * isn't built — a prompt is recorded and answered with a fixed "coming soon" note.
 */

const SHOTS = ".cache/screens";

test.describe("Academorix Assistant (owner)", () => {
  test("the ✨ button opens the panel; a prompt gets the coming-soon reply", async ({ page }) => {
    await openConsole(page, "/");
    await page.getByTestId("assistant-button").click();
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("heading", { name: "What I can do" })).toBeVisible();
    for (const a of ["Coach assistant", "Academy assistant", "Athlete insights", "Parent summary"])
      await expect(panel.getByRole("button", { name: new RegExp(a) })).toBeVisible();
    await panel.getByTestId("assistant-input").fill("Who's missing this week?");
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    await expect(panel.getByTestId("assistant-reply").last()).toContainText(
      "The Academorix Engine is coming soon",
    );
    await expect(panel.getByTestId("assistant-reply").last()).toContainText(
      "we saved your request",
    );
    await panel.getByRole("button", { name: "Notify me" }).click();
    await expect(panel.getByText("You're on the list")).toBeVisible();
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/assistant-1440.png` });
  });

  test("⌘J toggles it and the palette has no AI pages", async ({ page }) => {
    await openConsole(page, "/schedule");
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
    await openConsole(page, "/athletes/ath_adam");
    const drawer = page.getByRole("dialog").last();
    await drawer.getByTestId("summarise-chip").click();
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await expect(panel.getByTestId("assistant-context")).toContainText("Athlete · Adam");
    await expect(panel.getByTestId("assistant-reply").last()).toContainText("coming soon");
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
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/assistant-375.png` });
  });
});
