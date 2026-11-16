import { expect, test, type Page } from "@playwright/test";

import { devConsoleSignIn } from "../support/dev-session";
import { API_URL } from "../support/live/env";
import { declineConsent } from "../support/live/ui";
import { solidPng } from "../support/sites-revamp/editor-png";
import {
  ELITE,
  OWNER,
  canDevSignIn,
  closeOverlays,
  eliteDraft,
  expectDraft,
  expectSaved,
  openElite,
  resetElite,
  sectionRow,
  sectionsOf,
} from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 13: the rest of the editor's content surfaces on Elite's draft. The
 * Brand tab (logo, icon and colours, staged until Publish, then discarded), the offers a Fees
 * section shows, the PDF a Download section serves, the Form section (what the form does and its
 * words) and, outside the editor, the Forms builder page and the Teams "Website" page with its
 * switches. Each change is read back from the draft or the service and put back at the end.
 */

const json = (v: unknown): string => JSON.stringify(v);

/** A page of the editor's pages list by its path-less name, then the section of it. */
async function openPageSection(page: Page, pageName: string, sectionName: string) {
  const editor = page.getByTestId("website-editor");
  await editor.getByRole("tab", { name: "Pages" }).click();
  await editor
    .getByRole("button", { name: new RegExp(`^${pageName} /`) })
    .first()
    .click();
  await sectionRow(editor, sectionName).click();
  return page.locator('[data-panel="end"]');
}

test.describe("editor matrix: brand, offers, download, form, forms, teams", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.beforeEach(async () => {
    await resetElite();
  });

  test("Brand: colour, logo and icon are staged and saved; discarding puts the live brand back", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const editor = await openElite(page);
    await editor.getByRole("tab", { name: "Brand" }).click();
    const panel = editor.getByRole("tabpanel", { name: "Brand" });
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(/Brand changes here go live when you publish/);
    // Colours.
    const primary = panel.getByRole("textbox", { name: "Brand colour" });
    await primary.fill("#1E7A5A");
    await expect(panel.getByText(/Brand changes saved/)).toBeVisible({ timeout: 60_000 });
    const second = panel.getByRole("textbox", { name: "Second colour" });
    await second.fill("#F2B600");
    await expect(panel.getByText(/Brand changes saved/)).toBeVisible({ timeout: 60_000 });
    // Logo (light) and the tab icon: small PNGs made in memory.
    const logoZone = panel.getByRole("region", { name: "Logo" }).last();
    await logoZone
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: "matrix-logo.png",
        mimeType: "image/png",
        buffer: solidPng(240, 80, [30, 120, 90]),
      });
    await expect(panel.getByText(/matrix-logo\.png|Replace|Remove/).first()).toBeVisible({
      timeout: 60_000,
    });
    const iconZone = panel.getByRole("region", { name: "Icon" });
    await iconZone
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: "matrix-icon.png",
        mimeType: "image/png",
        buffer: solidPng(96, 96, [30, 120, 90]),
      });
    await expect(panel.getByText(/Brand changes saved/)).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: test.info().outputPath("brand-staged.png") });
    // Discard: the editor goes back to the live brand, nothing live changes.
    await panel.getByRole("button", { name: "Discard brand changes" }).click();
    const sure = page
      .getByRole("alertdialog", { name: "Discard the brand changes?" })
      .or(page.getByRole("dialog", { name: "Discard the brand changes?" }));
    await expect(sure.first()).toBeVisible();
    await sure.first().getByRole("button", { name: "Discard brand changes" }).click();
    await expect(primary).toHaveValue("", { timeout: 60_000 });
    await expect(second).toHaveValue("", { timeout: 60_000 });
  });

  test("Offers: choose one more offer for the Fees section, then remove it", async ({ page }) => {
    test.setTimeout(300_000);
    const editor = await openElite(page);
    const aside = await openPageSection(page, "Programmes", "Fees and offers");
    const offers = aside.getByRole("region", { name: "Offers shown" });
    await expect(
      offers.getByRole("list", { name: "Offers shown" }).getByRole("listitem"),
    ).toHaveCount(3);
    await aside.getByRole("button", { name: "Choose offers" }).click();
    const drawer = page.getByRole("dialog", { name: "Choose offers" });
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: /^Welcome 10%/ }).click();
    await drawer.getByRole("button", { name: "Use 4 offers" }).click();
    await expect(
      offers.getByRole("list", { name: "Offers shown" }).getByRole("listitem"),
    ).toHaveCount(4, { timeout: 30_000 });
    await expect(offers).toContainText("Welcome 10%");
    await expectSaved(editor);
    await expectDraft(
      (v) => json(sectionsOf(v, "programmes").filter((s) => s.kind === "fees")),
      (s) => s.includes("Welcome") || (JSON.parse(s)[0]?.offers?.length ?? 0) === 4,
      "the fourth offer is in the draft's Fees section",
    );
    // The name a visitor reads is the academy's own words; then remove the offer again.
    await offers.getByRole("button", { name: "Remove Welcome 10%" }).click();
    await expect(
      offers.getByRole("list", { name: "Offers shown" }).getByRole("listitem"),
    ).toHaveCount(3, { timeout: 30_000 });
    await expectSaved(editor);
  });

  test("Download: a PDF is uploaded into the section and can be removed", async ({ page }) => {
    test.setTimeout(300_000);
    const editor = await openElite(page);
    const aside = await openPageSection(page, "Camps", "Download");
    await expect(aside.getByRole("textbox", { name: "Title" })).toHaveValue(
      "Winter camp timetable",
    );
    const pdf = Buffer.from(
      "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n" +
        "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF\n",
    );
    await aside
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name: "matrix timetable.pdf", mimeType: "application/pdf", buffer: pdf });
    await expect(
      aside.getByText(/matrix-timetable\.pdf|matrix timetable\.pdf/i).first(),
    ).toBeVisible({ timeout: 90_000 });
    await expectSaved(editor);
    await expectDraft(
      (v) => json(sectionsOf(v, "camps").find((s) => s.kind === "download")),
      (s) => /matrix.timetable\.pdf/i.test(s),
      "the new file is named in the draft's Download section",
    );
    await page.screenshot({ path: test.info().outputPath("download-uploaded.png") });
    await aside.getByRole("button", { name: "Remove file" }).click();
    await expectSaved(editor);
  });

  test("Form section: what the form does and its words reach the draft", async ({ page }) => {
    test.setTimeout(300_000);
    const editor = await openElite(page);
    const aside = await openPageSection(page, "Programmes", "Form");
    await aside
      .getByRole("radiogroup", { name: "What the form does" })
      .getByRole("radio", { name: "Enquiry" })
      .click({ force: true });
    await expectDraft(
      (v) => json(sectionsOf(v, "programmes").find((s) => s.kind === "form")),
      (s) => /enquiry/.test(s),
      "the form is an enquiry in the draft",
    );
    const above = aside.getByRole("textbox", { name: "Words above the form" });
    await above.fill("Ask us anything about the groups.");
    await expectSaved(editor);
    await expectDraft(
      (v) => json(sectionsOf(v, "programmes").find((s) => s.kind === "form")),
      (s) => s.includes("Ask us anything about the groups."),
      "the words above the form are in the draft",
    );
    // A programme ticked or cleared is one more change.
    const box = aside
      .getByRole("list", { name: "Programmes" })
      .getByRole("checkbox", { name: "Swim squad" });
    const was = await box.isChecked();
    await box.click({ force: true });
    if (was) await expect(box).not.toBeChecked();
    else await expect(box).toBeChecked();
    await expectSaved(editor);
  });

  test("Forms builder (Settings, Forms): the page, its list and New form open", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    page.setDefaultTimeout(20_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await devConsoleSignIn(page, {
      apiUrl: API_URL,
      email: OWNER,
      academy: ELITE,
      next: "/settings/forms",
    });
    await declineConsent(page);
    await expect(
      page
        .getByRole("heading", { name: "Forms", level: 1 })
        .or(page.getByRole("heading", { name: "Forms" }).first()),
    ).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText("Families only ever see a published version.")).toBeVisible();
    await expect(page.getByText("Forms in use")).toBeVisible();
    await page.getByRole("button", { name: "New form" }).click();
    await expect(
      page
        .getByRole("dialog")
        .first()
        .or(page.getByRole("textbox", { name: /name|title/i }).first()),
    ).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: test.info().outputPath("forms-new.png") });
    await closeOverlays(page);
  });

  test("Teams, Website: one team is shown on the site and hidden again, and the switch is remembered", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    page.setDefaultTimeout(20_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await devConsoleSignIn(page, { apiUrl: API_URL, email: OWNER, academy: ELITE, next: "/teams" });
    await declineConsent(page);
    await page.getByRole("button", { name: "Website", exact: true }).click();
    await expect(page.getByText(/Choose which teams the website shows/i)).toBeVisible({
      timeout: 60_000,
    });
    const rowOf = () =>
      page
        .getByRole("row")
        .filter({ hasText: "Riyadh Performance Squad" })
        .or(
          page
            .locator("div,li")
            .filter({ hasText: /^Riyadh Performance Squad/ })
            .first(),
        );
    const first = () => rowOf().first().getByRole("switch").first();
    await expect(first()).toBeVisible({ timeout: 30_000 });
    const was = await first().isChecked();
    await first().click({ force: true });
    if (was) await expect(first()).not.toBeChecked();
    else await expect(first()).toBeChecked();
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(first()).toBeVisible({ timeout: 60_000 });
    if (was) await expect(first()).not.toBeChecked();
    else await expect(first()).toBeChecked();
    await page.screenshot({ path: test.info().outputPath("teams-website.png") });
    // Put it back.
    await first().click({ force: true });
    if (was) await expect(first()).toBeChecked();
    else await expect(first()).not.toBeChecked();
    await page.waitForTimeout(1500);
  });
});
