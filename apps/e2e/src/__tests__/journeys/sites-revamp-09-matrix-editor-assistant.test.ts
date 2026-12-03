import { expect, test } from "@playwright/test";

import {
  canDevSignIn,
  eliteOwner,
  openElite,
  resetElite,
  sectionRow,
} from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 11: the Assistant panel of the editor (the aside's "Assistant" tab).
 *
 * Driven: the panel says plainly that Academorix AI is off for the academy; an owner turns it on
 * (the same call Settings, AI makes); the panel then shows the composer and "Draft this section"
 * for the selected section, with the promise that nothing is published by itself.
 *
 * NOT driven: asking for a change and accepting or rejecting the draft. A local `encore run` talks
 * to the live AI provider (services/platform/service-kit/provider-mode.ts: the deterministic fake engine is selected
 * only under `encore test` and in preview environments, never locally), and this matrix never calls
 * a real provider. The draft, approve and discard rules are pinned by the marketing and ai
 * services' own tests (`encore test` with the fake engine).
 */

// The notice version the server asks the academy to accept before AI runs (domain: AI_NOTICE_VERSION).
const NOTICE = "2026-12-03.1";

test.describe("editor matrix: the Assistant panel", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.beforeEach(async () => {
    await resetElite();
    const s = await eliteOwner();
    try {
      await s.send("PUT", "/ai/settings", { enabled: false, provider: null, monthlyCap: null });
    } finally {
      await s.dispose();
    }
  });
  test.afterAll(async () => {
    const s = await eliteOwner();
    try {
      await s.send("PUT", "/ai/settings", { enabled: false, provider: null, monthlyCap: null });
    } finally {
      await s.dispose();
    }
  });

  test("AI off: the panel says so in a sentence and offers nothing to send", async ({ page }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    await editor.getByRole("tab", { name: "Assistant" }).click();
    const panel = editor.getByRole("region", { name: "Assistant" });
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("Drafts only · nothing is published by itself");
    await expect(panel).toContainText(/Academorix AI is off for this academy/);
    await expect(panel.getByRole("textbox", { name: "Ask the Assistant" })).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("assistant-off.png") });
  });

  test("AI on: the composer and the section draft button show, and nothing is sent", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const s = await eliteOwner();
    try {
      const on = await s.send("PUT", "/ai/settings", {
        enabled: true,
        acceptedNotice: NOTICE,
        provider: null,
        monthlyCap: null,
      });
      expect(on.status, JSON.stringify(on.body)).toBeLessThan(300);
    } finally {
      await s.dispose();
    }
    const editor = await openElite(page);
    await sectionRow(editor, "Hero").click();
    await editor.getByRole("tab", { name: "Assistant" }).click();
    const panel = editor.getByRole("region", { name: "Assistant" });
    await expect(panel).toBeVisible();
    await expect(panel).not.toContainText(/Academorix AI is off/);
    await expect(panel.getByRole("textbox", { name: "Ask the Assistant" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(panel.getByRole("button", { name: /^Draft this section/ }).first()).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("assistant-on.png") });
  });
});
