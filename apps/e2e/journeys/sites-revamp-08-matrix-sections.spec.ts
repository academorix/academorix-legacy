import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";

import { KINDS, type KindRow } from "../support/sites-revamp/matrix";
import {
  addSection,
  badText,
  canRun,
  editingLanguage,
  frameDunesPreview,
  openDunesEditor,
  openPage,
  ownerApi,
  publicHtml,
  publicUrl,
  publish,
  readSite,
  resetDraft,
  restoreSite,
  sectionAction,
  waitPublic,
  waitSaved,
  watchPublicPage,
  type Owner,
} from "../support/sites-revamp/matrix-run";
import { PLANS, words, type Plan } from "../support/sites-revamp/matrix-plans";

/*
 * Sites revamp, matrix journey 8 (test wave 15, w15-sections): every section kind, end to end, as
 * Dunes' owner. One test per kind so a failure names its kind:
 *
 *   1. in the console editor: add the section to a page, edit one field through the real panel
 *      (and the fields the kind needs to be publishable), see the canvas preview show it;
 *   2. hide it, publish: the public site has no such section (English and Arabic);
 *   3. show it, publish: the public site shows it in English and Arabic (RTL), with the changed
 *      text, its landmark, nothing thrown, no raw translation key, no "undefined" or "NaN";
 *   4. data driven kinds: change the owner's own record through the backend API and see the public
 *      site follow (without a republish when the kind is live data); the empty state is the section
 *      with no records;
 *   5. screenshots of the public section at 1440 and 390 wide.
 *
 * Everything runs against Dunes (the seed's second academy); the draft and the live site are put
 * back to what they were after each kind. Run a group: `--grep "kind: (hero|text|features)"`.
 * Screenshots go to E2E_SHOTS_DIR (default: this run's test-results).
 */

const PAGE_PATH = "/about";
const SHOTS =
  process.env.E2E_SHOTS_DIR ?? join(process.cwd(), "test-results", "sites-matrix-shots");

const stampOf = () => Date.now().toString(36).slice(-6);

/** A public page of Dunes in one language at a viewport: watched, read, and photographed. */
async function lookAtPublic(
  browser: Browser,
  row: KindRow,
  sectionId: string,
  lang: "ar" | "en",
  viewport: { width: number; height: number },
  expectText: string,
  shot: boolean,
): Promise<void> {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const watch = watchPublicPage(page);
  try {
    const res = await page.goto(publicUrl(PAGE_PATH, lang), { waitUntil: "load" });
    expect(res?.status(), `${lang} ${PAGE_PATH}`).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    const section = page.locator(`[data-section="${sectionId}"]`);
    await expect(section, `${row.kind} in ${lang}: the section is on the page`).toBeVisible();
    await expect(section).toContainText(expectText);
    const body = await page.locator("body").innerText();
    expect(badText(body), `${row.kind} ${lang}: text that should not show`).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(1);
    if (shot) {
      mkdirSync(SHOTS, { recursive: true });
      await section.scrollIntoViewIfNeeded();
      await section.screenshot({ path: join(SHOTS, `${row.kind}-${lang}-${viewport.width}.png`) });
    }
    expect(watch.problems, `${row.kind} ${lang} ${viewport.width}: console, requests`).toEqual([]);
  } finally {
    watch.stop();
    await context.close();
  }
}

/** The new section's id: the one the page's draft has now that it did not before. */
async function newSectionId(
  owner: Owner,
  before: Set<string>,
): Promise<{ id: string; at: number }> {
  let id = "";
  let at = -1;
  await expect
    .poll(
      async () => {
        const v = await readSite(owner);
        const page = v.draft.pages.find((p) => p.path === PAGE_PATH)!;
        at = page.sections.findIndex((s) => !before.has(s.id));
        id = at < 0 ? "" : page.sections[at].id;
        return id;
      },
      { timeout: 30_000 },
    )
    .not.toBe("");
  return { id, at };
}

/** Wait until the draft holds `needle` in the section (the editor saves as you type). */
async function draftHas(owner: Owner, id: string, needle: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const v = await readSite(owner);
        const s = v.draft.pages.flatMap((p) => p.sections).find((x) => x.id === id);
        return JSON.stringify(s ?? {}).includes(needle);
      },
      { timeout: 30_000, intervals: [500, 1_000, 2_000], message: `the draft holds ${needle}` },
    )
    .toBe(true);
}

/** Wait until the draft holds the section hidden (or shown): the editor saves a moment after the click. */
async function draftHidden(owner: Owner, id: string, hidden: boolean): Promise<void> {
  await expect
    .poll(
      async () => {
        const v = await readSite(owner);
        const s = v.draft.pages.flatMap((p) => p.sections).find((x) => x.id === id);
        return !!s?.hidden;
      },
      {
        timeout: 30_000,
        intervals: [500, 1_000, 2_000],
        message: `the draft holds the section ${hidden ? "hidden" : "shown"}`,
      },
    )
    .toBe(hidden);
}

/**
 * The canvas shows the draft: the framed page holds the text (it reloads after each save). The
 * frame is the dev site behind the Worker's address; a cold dev compile can miss the editor's 8 s
 * "ready" window, in which case the editor offers "Reload preview", which is pressed (as a person
 * would) up to three times.
 */
async function canvasShows(page: Page, editor: Locator, text: string): Promise<void> {
  const frame = editor.frameLocator("iframe").first();
  const reload = page.getByRole("button", { name: "Reload preview" });
  for (let i = 0; i < 4; i++) {
    const seen = await frame
      .locator("body")
      .getByText(text)
      .first()
      .waitFor({ timeout: 30_000 })
      .then(() => true)
      .catch(() => false);
    if (seen) return;
    if (await reload.isVisible().catch(() => false)) await reload.click();
  }
  await expect(frame.locator("body")).toContainText(text, { timeout: 5_000 });
}

test.describe("matrix: section kinds, Dunes", () => {
  test.skip(!canRun(), "the password-less sign-in runs only against a local API");
  test.use({ viewport: { width: 1440, height: 900 } });
  test.describe.configure({ mode: "default" });

  for (const row of KINDS) {
    const plan: Plan = PLANS[row.kind]!;
    const { fill: fillSection } = plan;
    test(`kind: ${row.kind}`, async ({ page, browser }) => {
      test.setTimeout(plan.timeout ?? 420_000);
      page.setDefaultTimeout(20_000);
      const owner = await ownerApi();
      const tag = stampOf();
      const text = words(row.kind, tag);
      const before = await readSite(owner);
      const baseIds = new Set(
        before.draft.pages.find((p) => p.path === PAGE_PATH)!.sections.map((s) => s.id),
      );
      const baseline = before.published!;
      await resetDraft(owner);
      let undo: (() => Promise<void>) | undefined;
      try {
        if (plan.prepare) undo = await plan.prepare({ owner, tag, text });
        await frameDunesPreview(page);
        const editor = await openDunesEditor(page);
        await openPage(editor, PAGE_PATH);

        // 1. add, edit through the panel, the canvas shows it
        await addSection(page, editor, plan.card);
        // The place in the section list is the place in the draft (the locked header and footer have no menu).
        const { id, at } = await newSectionId(owner, baseIds);
        await editingLanguage(page, editor, "Arabic");
        await fillSection({ page, editor, lang: "ar", text: text.ar, tag, owner, id });
        await waitSaved(editor);
        await draftHas(owner, id, text.ar);
        await editingLanguage(page, editor, "English");
        await fillSection({ page, editor, lang: "en", text: text.en, tag, owner, id });
        await draftHas(owner, id, text.en);
        if (!plan.noCanvas)
          await canvasShows(page, editor, plan.canvasText?.("en", text.en) ?? text.en);

        if (plan.public === "refused") {
          // Nothing the owner can type makes this publishable (it needs a guardian's yes, an upload
          // or records): Publish says so in words, nothing goes live, the live document is untouched.
          await waitSaved(editor);
          await editor.getByRole("button", { name: "Publish", exact: true }).click();
          const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
          await expect(dialog).toBeVisible();
          await dialog.getByRole("button", { name: /^Publish/ }).click();
          await expect(page.getByText("Website published")).toHaveCount(0, { timeout: 15_000 });
          const api = await owner.send("PUT", "/marketing/site/v2/publish", {
            version: (await readSite(owner)).version,
          });
          expect(
            api.status,
            `the server refuses to publish an empty ${row.kind}`,
          ).toBeGreaterThanOrEqual(400);
          expect(JSON.stringify((await readSite(owner)).published)).toBe(JSON.stringify(baseline));
          const res = await publicHtml(PAGE_PATH, "en");
          expect(res.html.includes(`data-section="${id}"`)).toBe(false);
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({ path: join(SHOTS, `${row.kind}-publish-refused-editor.png`) });
          return;
        }

        // 2. hidden: published, the public site has no such section
        await sectionAction(page, editor, at, "Hide");
        await draftHidden(owner, id, true);
        await waitSaved(editor);
        await publish(page, editor);
        for (const lang of ["ar", "en"] as const) {
          await waitPublic(PAGE_PATH, lang, `data-section="${id}"`, false);
          const res = await publicHtml(PAGE_PATH, lang);
          expect(res.status, `${lang} ${PAGE_PATH}`).toBe(200);
        }

        // 3. shown again: published, the public site shows it in both languages
        await sectionAction(page, editor, at, "Show");
        await draftHidden(owner, id, false);
        await waitSaved(editor);
        await publish(page, editor);
        if (plan.public === "leaves-out") {
          for (const lang of ["ar", "en"] as const)
            await waitPublic(PAGE_PATH, lang, `data-section="${id}"`, false);
          return;
        }
        await waitPublic(PAGE_PATH, "ar", `data-section="${id}"`);
        await waitPublic(PAGE_PATH, "en", `data-section="${id}"`);
        const shown = plan.publicText ?? ((_lang: "ar" | "en", t: string) => t);
        await lookAtPublic(
          browser,
          row,
          id,
          "ar",
          { width: 1440, height: 900 },
          shown("ar", text.ar),
          true,
        );
        await lookAtPublic(
          browser,
          row,
          id,
          "en",
          { width: 1440, height: 900 },
          shown("en", text.en),
          true,
        );
        await lookAtPublic(
          browser,
          row,
          id,
          "ar",
          { width: 390, height: 844 },
          shown("ar", text.ar),
          true,
        );
        await lookAtPublic(
          browser,
          row,
          id,
          "en",
          { width: 390, height: 844 },
          shown("en", text.en),
          true,
        );

        // 4. the backend's own record, the empty state
        if (plan.records) await plan.records({ page, owner, id, tag, text, browser, row });
      } finally {
        await undo?.().catch(() => {});
        await restoreSite(owner, baseline);
        await owner.dispose();
      }
    });
  }
});

export type { Locator };
