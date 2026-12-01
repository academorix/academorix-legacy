import { mkdirSync } from "node:fs";

import { athleteId, expect, openConsole, test } from "../support/console-test";

/*
 * The Academorix Assistant: one panel (✨ header button or ⌘J), no AI pages, built from HeroUI
 * Pro's AI components, backed by services/academorix/insights/assistant + services/platform/ai (apps/academorix/help/src/internal/adr/0007-ai-engine.md).
 * The academy's AI is off until an owner turns it on, and e2e environments set no provider
 * secret — so these runs assert the honest states: the switch, the refusal and the "not set
 * up" message naming the secret. Answers themselves are covered by the services' encore tests
 * (deterministic test engine).
 */

const SHOTS = ".cache/screens";

test.describe("Academorix Assistant (owner)", () => {
  test("the ✨ button opens the panel with the academy's AI switch and quick drafts", async ({
    page,
  }) => {
    await openConsole(page, "/");
    await page.getByTestId("assistant-button").click();
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("AI drafts · review before use")).toBeVisible();
    // The academy's AI switch lives in Settings → AI since 4530caf7c: while AI is off (the seed's
    // default) the panel says so and an owner gets the way there.
    const off = panel.getByRole("region", { name: "Academorix AI is off for this academy" });
    await expect(off).toBeVisible();
    await expect(off.getByRole("button", { name: "Open AI settings" })).toBeVisible();
    await expect(panel.getByRole("heading", { name: "Quick drafts" })).toBeVisible();
    await expect(panel.getByRole("button", { name: /Coach brief/ })).toBeVisible();
    await expect(panel.getByText(/coming soon/i)).toHaveCount(0);
    await expect(panel.getByRole("button", { name: "Notify me" })).toHaveCount(0);
    // ⌘J / the button land in the composer.
    const input = panel.getByTestId("assistant-input");
    await expect(input).toBeFocused();
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/assistant-1440.png` });
    // …which opens the academy's AI switch.
    await off.getByRole("button", { name: "Open AI settings" }).click();
    await expect(page).toHaveURL(/\/settings\/ai$/);
    await expect(page.getByTestId("ai-settings")).toBeVisible();
  });

  test("a question gets a real answer or the reason there isn't one", async ({ page }) => {
    await openConsole(page, "/");
    await page.keyboard.press("ControlOrMeta+j");
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await panel.getByTestId("assistant-input").fill("Who's missing this week?");
    await panel.getByRole("button", { name: "Send", exact: true }).click();
    // In the conversation (the "Recent requests" list may hold the same question from an earlier run).
    await expect(
      panel
        .getByRole("list", { name: "Conversation" })
        .getByText("Who's missing this week?", { exact: true }),
    ).toBeVisible();
    const reply = panel.getByTestId("assistant-reply").last();
    // Off (default), the platform switch off (the default in staging / production), or on
    // without a provider secret in this environment, or a real draft.
    await expect(reply).toContainText(
      /turned off for this academy|not available right now|provider isn't set up yet|AI-generated draft/,
    );
    await expect(panel.getByRole("grid", { name: "Recent requests" })).toContainText(
      "Who's missing this week?",
    );
  });

  test("⌘J toggles it and the palette has no AI pages", async ({ page }) => {
    await openConsole(page, "/schedule/calendar");
    await page.keyboard.press("ControlOrMeta+j");
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await expect(panel).toBeVisible();
    // Only suggestions it can answer (a7bafc59e): on a page with no record, writing tasks.
    await expect(panel.getByRole("button", { name: "Draft a family update" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    const nav = page.getByRole("complementary", { name: "Console navigation" });
    await expect(nav.getByText("Coach assistant")).toHaveCount(0);
    await expect(nav.getByText("Academorix Intelligence")).toHaveCount(0);
  });

  test("✨ Summarise on an athlete carries the athlete as context", async ({ page }) => {
    await openConsole(page, `/people/athletes/${await athleteId(page, "Adam Al Mansoori")}`);
    const drawer = page.getByRole("dialog").last();
    await drawer.getByTestId("summarise-chip").click();
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await expect(panel.getByTestId("assistant-context")).toContainText("Athlete · Adam");
    await expect(panel.getByRole("button", { name: /Player at a glance/ })).toBeVisible();
    await expect(panel.getByTestId("assistant-reply").last()).toBeVisible();
  });

  test("the conversation persists when the panel closes and reopens", async ({ page }) => {
    await openConsole(page, "/");
    await page.keyboard.press("ControlOrMeta+j");
    const panel = page.getByRole("dialog", { name: "Academorix Assistant" });
    await panel.getByTestId("assistant-input").fill("Draft a family update");
    // The composer ignores Enter while the panel is still busy; Send turns on once it would send.
    await expect(panel.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
    await panel.getByTestId("assistant-input").press("Enter");
    // The reply has to exist before "not writing" means it finished (a missing element passes it).
    const reply = panel.getByTestId("assistant-reply").last();
    await expect(reply).toBeVisible();
    await expect(reply).not.toContainText("Writing…");
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await page.keyboard.press("ControlOrMeta+j");
    await expect(
      panel.getByRole("list", { name: "Conversation" }).getByText("Draft a family update", {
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
    await expect(panel.getByRole("heading", { name: "مسودات سريعة" })).toBeVisible();
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/assistant-ar.png` });
  });
});
