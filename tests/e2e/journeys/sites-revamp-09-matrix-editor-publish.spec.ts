import { expect, test } from "@playwright/test";

import { publishDocument } from "../support/sites-revamp/editor-api";
import {
  canDevSignIn,
  eliteDraft,
  eliteOwner,
  expectDraft,
  expectSaved,
  openElite,
  publishNow,
  resetElite,
  sectionRow,
  setHeroTitle,
} from "../support/sites-revamp/editor-matrix";
import { ELITE_SITE } from "../support/sites-revamp/env";

/*
 * Sites revamp, matrix, part 3: publishing on Elite. Publish now and see the live site change,
 * history (list the versions, open a diff, restore an older one into the draft), schedule a publish
 * for later (Dubai time) and cancel it. What went live is put back when the file ends.
 */

let liveAtStart: unknown = null;
const heroOf = (
  v: Awaited<ReturnType<typeof eliteDraft>>,
  which: "draft" | "published" = "draft",
) => {
  const doc = (which === "draft" ? v.draft : v.published) as {
    pages: { id: string; sections: { id: string; title?: Record<string, string> }[] }[];
  };
  return doc.pages[0]!.sections.find((s) => s.id === "hero")?.title?.en ?? "";
};

test.describe("editor matrix: publish, history, schedule", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.beforeAll(async () => {
    await resetElite();
    liveAtStart = (await eliteDraft()).published;
  });
  test.afterAll(async () => {
    if (!liveAtStart) return;
    const s = await eliteOwner();
    try {
      // A schedule a failed test left waiting would publish later: take it away first.
      await s.send("DELETE", "/marketing/site/v2/schedule").catch(() => undefined);
      await publishDocument(s, liveAtStart);
    } finally {
      await s.dispose();
    }
    await resetElite();
  });
  test.beforeEach(async () => {
    await resetElite();
  });

  test("publish now: the live site shows the new words", async ({ page }) => {
    test.setTimeout(240_000);
    const stamp = `Open court ${Date.now().toString(36)}`;
    const editor = await openElite(page);
    await setHeroTitle(editor, stamp);
    await publishNow(page, editor);
    // The backend's published copy has it...
    await expectDraft(
      (v) => heroOf(v, "published"),
      (t) => t === stamp,
      "the published copy holds the new title",
    );
    // ...and the public site shows it.
    await expect
      .poll(
        async () => {
          const res = await fetch(`${ELITE_SITE}/`, { headers: { "cache-control": "no-cache" } });
          return res.ok ? (await res.text()).includes(stamp) : `HTTP ${res.status}`;
        },
        {
          timeout: 90_000,
          intervals: [1_000, 2_000, 3_000],
          message: "the public Elite site shows the new Hero title",
        },
      )
      .toBe(true);
  });

  test("history: list the versions, open a diff, restore an older one", async ({ page }) => {
    test.setTimeout(300_000);
    const s = await eliteOwner();
    const stampA = `Version A ${Date.now().toString(36)}`;
    const stampB = `Version B ${Date.now().toString(36)}`;
    try {
      for (const stamp of [stampA, stampB]) {
        const v = await eliteDraft();
        const doc = JSON.parse(JSON.stringify(v.published ?? v.draft));
        doc.pages[0].sections.find((x: { id: string }) => x.id === "hero").title = {
          ...doc.pages[0].sections.find((x: { id: string }) => x.id === "hero").title,
          en: stamp,
        };
        await publishDocument(s, doc);
      }
    } finally {
      await s.dispose();
    }
    const editor = await openElite(page);
    await editor.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Version history" }).click();
    const history = editor.getByTestId("website-history");
    await expect(history).toBeVisible();
    const versions = history.getByRole("navigation", { name: "Versions" });
    await expect(versions.getByRole("button", { name: /^Version \d+/ }).first()).toBeVisible();
    const rows = versions.getByRole("button", { name: /^Version \d+/ });
    expect(await rows.count()).toBeGreaterThanOrEqual(3);
    // Row 0 is the live version (stamp B), row 1 the one before (stamp A): open it, read its diff.
    await expect(rows.first()).toContainText("Live");
    await rows.nth(1).click();
    await expect(history).toContainText(stampA, { timeout: 30_000 });
    await page.screenshot({ path: test.info().outputPath("history-diff.png") });
    // Restore it into the draft.
    await history.getByRole("button", { name: /^Restore version \d+ as draft/ }).click();
    const replace = page.getByRole("dialog", { name: "Replace your draft?" });
    if (await replace.isVisible({ timeout: 2_000 }).catch(() => false))
      await replace.getByRole("button", { name: /Restore/ }).click();
    await expect(page.getByText(/Version \d+ restored as your draft/).first()).toBeVisible({
      timeout: 30_000,
    });
    await expectDraft(
      (v) => heroOf(v),
      (t) => t === stampA,
      "the restored version is the draft in the backend",
    );
    // The editor shows the restored words too.
    await editor.getByRole("tab", { name: "Details" }).click();
    await sectionRow(editor, "Hero").click();
    await expect(editor.getByRole("textbox", { name: /^Title/ })).toHaveValue(stampA);
    const view = await eliteDraft();
    expect(view.unpublishedChanges).toBe(true);
    expect(heroOf(view, "published")).toBe(stampB);
  });

  test("schedule a publish for later (Dubai time) and cancel it", async ({ page }) => {
    test.setTimeout(240_000);
    const editor = await openElite(page);
    await setHeroTitle(editor, `Scheduled ${Date.now().toString(36)}`);
    await editor.getByRole("button", { name: "More publish actions" }).click();
    await page
      .getByRole("menuitem", { name: /^Publish/ })
      .first()
      .click();
    const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("radio", { name: "At a set time" }).click({ force: true });
    await expect(dialog.getByText(/Dubai time/)).toBeVisible();
    await dialog.getByRole("button", { name: "Schedule publish" }).click();
    await expect(page.getByText(/Publish scheduled for .*Dubai time/).first()).toBeVisible({
      timeout: 30_000,
    });
    // The top bar says when, and the backend holds the schedule.
    const chip = page.getByTestId("schedule-top-bar");
    await expect(chip).toContainText(/Scheduled ·/);
    const s = await eliteOwner();
    try {
      const view = await s.get<{ schedule: { status: string; runAt: string } | null }>(
        "/marketing/site/v2/schedule",
      );
      expect(view.schedule?.status).toBe("scheduled");
      expect(Date.parse(view.schedule!.runAt)).toBeGreaterThan(Date.now());
      await page.screenshot({ path: test.info().outputPath("scheduled.png") });
      // Cancel it from the top bar.
      await chip.getByRole("button", { name: "Cancel schedule" }).click();
      await expect(page.getByText("Scheduled publish cancelled").first()).toBeVisible({
        timeout: 30_000,
      });
      await expect(chip).toHaveCount(0);
      const after = await s.get<{ schedule: { status: string } | null }>(
        "/marketing/site/v2/schedule",
      );
      expect(after.schedule?.status === "scheduled").toBe(false);
    } finally {
      await s.dispose();
    }
  });
  test("refusal: an unfinished section says what to write and where", async ({ page }) => {
    test.setTimeout(240_000);
    const liveBefore = (await eliteDraft()).published;
    const editor = await openElite(page);
    // Clear the Hero's title: a half-typed site saves, but cannot go live.
    await sectionRow(editor, "Hero").click();
    const title = editor.getByRole("textbox", { name: /^Title/ });
    await title.fill("");
    await expectSaved(editor);
    await editor.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /^Publish/ }).click();
    await page.waitForTimeout(1_500);
    await page.screenshot({ path: test.info().outputPath("refusal-after-click.png") });
    test.info().annotations.push({
      type: "visible-texts",
      description: (
        await page
          .locator('[role="alert"], [role="status"], [role="alertdialog"], [role="dialog"]')
          .allInnerTexts()
      )
        .join(" | ")
        .slice(0, 900),
    });
    // A plain sentence that names the field and the place, and the way to it; no raw server text.
    const sentence = page.getByText(/Write the .* for .*Hero/);
    await expect(sentence.first()).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: test.info().outputPath("refusal-write-it.png") });
    await expect(
      page.getByText(/Detail from the server|marketing_site_not_allowed_now|failed_precondition/),
    ).toHaveCount(0);
    expect((await eliteDraft()).published).toEqual(liveBefore);
  });

  test("refusal: a missing privacy policy says so and points to Policies (the server's answer is replayed)", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    // Elite has a published privacy policy and no endpoint takes one away, so the server's refusal
    // is replayed for the editor: the same status and stable code the server sends.
    await page.route("**/marketing/site/v2/publish", (route) =>
      route.fulfill({
        status: 400,
        contentType: "application/json",
        // Exactly the shape the server answers with (read from a real refusal): the stable code
        // rides in details.fields as a pseudo field named "code".
        body: JSON.stringify({
          code: "failed_precondition",
          message: "publish a privacy policy before the website goes live",
          details: { fields: [{ field: "code", message: "marketing_privacy_policy_required" }] },
          internal_message: null,
        }),
      }),
    );
    const editor = await openElite(page);
    await setHeroTitle(editor, `Policy refusal ${Date.now().toString(36)}`);
    await editor.getByRole("button", { name: "Publish", exact: true }).click();
    const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
    await dialog.getByRole("button", { name: /^Publish/ }).click();
    await expect(
      page.getByText("Publish a privacy policy before the website goes live.").first(),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("button", { name: /Open the privacy policy/ }).first(),
    ).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("refusal-privacy.png") });
  });
});
