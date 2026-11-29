import { expect, test, type Page } from "@playwright/test";

import { canDevSignIn, openWebsiteEditor, setSiteLanguages } from "../support/sites-revamp/console";
import { ELITE_SITE, PREVIEW_ACADEMY } from "../support/sites-revamp/env";

/*
 * Sites revamp, journey 5: en -> ar -> ru, on the public site and in the editor's preview.
 * The frame says every word in the language (Arabic and Russian are never English); Arabic is
 * right to left all the way through; the page address carries the language.
 */

const ARABIC = /[؀-ۿ]/;
const CYRILLIC = /[Ѐ-ӿ]/;

/**
 * The header's language switch is a menu from three languages (a <details>, opened by its button
 * named "Language: <visited language>"), each choice a plain link to the same page.
 */
async function chooseSiteLanguage(page: Page, name: string): Promise<void> {
  const menu = page.locator(".st-headtools details.st-langpop");
  await menu.locator("summary").click();
  await menu.getByRole("link", { name, exact: true }).click();
}

/**
 * The language being edited: a segmented control up to four languages, a searchable menu beyond
 * (the seeded Elite draft has more). Picks `name` by its English name either way.
 */
async function chooseEditingLanguage(page: Page, name: string): Promise<void> {
  const editor = page.getByTestId("website-editor");
  const segments = editor.getByRole("radiogroup", { name: /Language you are editing/ });
  if (await segments.isVisible()) {
    await segments.getByRole("radio", { name }).click();
    await expect(segments.getByRole("radio", { name })).toBeChecked();
    return;
  }
  // The menu is a group named "Language you are editing: <language>" (its chevron button has no
  // width of its own); pressing the group opens the list.
  const trigger = editor.getByRole("group", { name: /Language you are editing/ });
  await trigger.click();
  await page
    .getByRole("option", { name: new RegExp(`\\b${name}\\b`) })
    .first()
    .click();
  await expect(trigger).toContainText(new RegExp(`^${NATIVE[name]}`));
}

const NATIVE: Record<string, string> = {
  English: "English",
  Arabic: "العربية",
  Russian: "Русский",
};

test.describe("switch language on the site", () => {
  test("en, ar, ru: lang, direction, address and words follow", async ({ page }) => {
    await page.goto(`${ELITE_SITE}/`);
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", "en");
    await expect(html).toHaveAttribute("dir", "ltr");
    const english = (await page.getByRole("heading", { level: 1 }).innerText()).trim();

    await chooseSiteLanguage(page, "العربية");
    // The first visit to a language compiles its pages: give it time on a busy laptop.
    await expect(page).toHaveURL(/\/ar\/?$/, { timeout: 30_000 });
    await expect(html).toHaveAttribute("lang", "ar");
    await expect(html).toHaveAttribute("dir", "rtl");
    const arabic = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
    expect(arabic).toMatch(ARABIC);
    expect(arabic).not.toBe(english);
    // The frame's own words are Arabic too: the main menu and the trial button.
    const nav = page.getByRole("navigation").first();
    await expect(nav).toContainText(ARABIC);
    await expect(
      page.locator("main a[href='/ar/trial'], header a[href='/ar/trial']").first(),
    ).toContainText(ARABIC);

    // Arabic's menu reaches Russian through the same menu.
    await chooseSiteLanguage(page, "Русский");
    await expect(page).toHaveURL(/\/ru\/?$/, { timeout: 30_000 });
    await expect(html).toHaveAttribute("lang", "ru");
    await expect(html).toHaveAttribute("dir", "ltr");
    const russian = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
    expect(russian).toMatch(CYRILLIC);
    await expect(page.getByRole("navigation").first()).toContainText(CYRILLIC);

    // Inner pages keep the language prefix, and back to English drops it.
    await page.goto(`${ELITE_SITE}/ru/timetable`);
    await expect(html).toHaveAttribute("lang", "ru");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(CYRILLIC);
    await chooseSiteLanguage(page, "English");
    await expect(html).toHaveAttribute("lang", "en");
    await expect(page).not.toHaveURL(/\/(ar|ru)(\/|$)/);
  });
});

test.describe("switch language in the editor preview", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the preview follows the language being edited", async ({ page, context }) => {
    test.setTimeout(240_000);
    const previews: string[] = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (/~preview\//.test(u.pathname)) previews.push(`${u.origin}${u.pathname}`);
    });
    await openWebsiteEditor(page, PREVIEW_ACADEMY);
    const turnedOn = await setSiteLanguages(page, ["Arabic", "Russian"], true);
    try {
      const editor = page.getByTestId("website-editor");
      await expect(
        editor
          .getByRole("radiogroup", { name: /Language you are editing/ })
          .or(editor.getByRole("group", { name: /Language you are editing/ })),
      ).toBeVisible();

      for (const [name, prefix] of [
        ["Arabic", "/ar/~preview/"],
        ["Russian", "/ru/~preview/"],
        ["English", "/~preview/"],
      ] as const) {
        const before = previews.length;
        await chooseEditingLanguage(page, name);
        await expect
          .poll(() => previews.slice(before).some((p) => new URL(p).pathname.startsWith(prefix)), {
            message: `the preview frame asked for ${prefix}`,
            timeout: 30_000,
          })
          .toBe(true);
      }

      // Opened on its own (a top-level page, no framing), the draft reads in that language.
      // The editor's own 60 s view handle is the only credential in the address: ask for a fresh
      // one just before opening it (a slow run would let an earlier one lapse).
      const fresh = previews.length;
      await chooseEditingLanguage(page, "Arabic");
      await expect
        .poll(() => previews.slice(fresh).some((p) => new URL(p).pathname.startsWith("/ar/")), {
          timeout: 30_000,
        })
        .toBe(true);
      const arabicHandle = [...previews]
        .reverse()
        .find((p) => new URL(p).pathname.startsWith("/ar/"));
      expect(arabicHandle, "an Arabic preview address was asked for").toBeTruthy();
      const viewer = await context.newPage();
      const res = await viewer.goto(arabicHandle ?? "");
      expect(res?.status()).toBe(200);
      await expect(viewer.locator("html")).toHaveAttribute("lang", "ar");
      await expect(viewer.locator("html")).toHaveAttribute("dir", "rtl");
      await viewer.close();
    } finally {
      // Put the draft's languages back as they were (Settings, Languages; saved as you go).
      if (turnedOn.length)
        await setSiteLanguages(page, turnedOn as ("Arabic" | "Russian")[], false).catch(() => {});
    }
  });
});
