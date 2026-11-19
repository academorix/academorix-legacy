import { expect, test, type Page } from "@playwright/test";

import { devConsoleSignIn } from "../support/dev-session";
import { API_URL, CONSOLE_URL } from "../support/live/env";
import { declineConsent } from "../support/live/ui";
import {
  ELITE,
  OWNER,
  canDevSignIn,
  eliteOwner,
  eliteOwnerStrong,
} from "../support/sites-revamp/editor-matrix";

/*
 * Sites revamp, matrix, part 12: the widget set-up (Website widgets, "Add a widget") for EVERY
 * widget the domain lists (SAVED_WIDGET_KINDS: trial, timetable, open-day, branches, programmes,
 * register, enquiry, results). Per widget: the six steps, a key's allowed sites, the preview of the
 * widget, the snippet copied to the clipboard (it carries the key and the widget's element), and
 * the saved widget in the list. Then the key itself: made in the Keys tab, listed, and revoked.
 *
 * Revoking a key changes where the booking form may appear, so the console asks "Confirm it's you"
 * (a code by email or a passkey). The emailed code cannot be read back on a local stack, so the
 * dialog is checked and cancelled here, and the key is revoked through the API with a session that
 * counts as signed in with a second factor; the Keys tab is then read again.
 */

const KINDS: { kind: string; card: RegExp }[] = [
  { kind: "trial", card: /^Trial booking/ },
  { kind: "timetable", card: /^Timetable/ },
  { kind: "open-day", card: /^Next open day/ },
  { kind: "branches", card: /^Branches map/ },
  { kind: "programmes", card: /^Programmes/ },
  { kind: "register", card: /^Registration start/ },
  { kind: "enquiry", card: /^Enquiry form/ },
  { kind: "results", card: /^Fixtures and results/ },
];

const RUN = Date.now().toString(36);
const KEY_NAME = `Matrix key ${RUN}`;

interface KeyWire {
  id: string;
  name: string;
  publicKey?: string;
  key?: string;
  status?: string;
  sites?: string[];
}

let keyId = "";
let publicKey = "";
const savedBefore = new Set<string>();

async function openWidgets(page: Page): Promise<void> {
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  for (let attempt = 1; ; attempt++) {
    try {
      await devConsoleSignIn(page, {
        apiUrl: API_URL,
        email: OWNER,
        academy: ELITE,
        next: "/website/widgets",
      });
      break;
    } catch (e) {
      if (attempt >= 3 || !/waitForURL|Timeout/.test(String(e))) throw e;
    }
  }
  await declineConsent(page);
  await expect(page.getByRole("heading", { name: "Widgets", level: 1 })).toBeVisible({
    timeout: 120_000,
  });
  await expect(page.getByRole("button", { name: "Add a widget" }).first()).toBeEnabled({
    timeout: 60_000,
  });
}

test.describe("widgets set-up: every widget, and a key's life", () => {
  test.skip(!canDevSignIn(), "the password-less sign-in runs only against a local API");
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async () => {
    const s = await eliteOwner();
    try {
      const saved = await s.get<{ widgets: { id: string }[] }>("/marketing/site/widgets");
      for (const w of saved.widgets) savedBefore.add(w.id);
      // The key every widget test uses: made here so the run never edits the seeded keys.
      const made = await s.send<KeyWire & { key?: KeyWire }>(
        "POST",
        "/marketing/site/widget-keys",
        {
          name: KEY_NAME,
          kind: "live",
          sites: ["https://www.matrix-first.example"],
        },
      );
      expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
      const body = (made.body.key ?? made.body) as KeyWire;
      keyId = body.id;
      publicKey = body.publicKey ?? body.key ?? "";
    } finally {
      await s.dispose();
    }
  });

  test.afterAll(async () => {
    const s = await eliteOwnerStrong();
    try {
      const saved = await s.get<{ widgets: { id: string }[] }>("/marketing/site/widgets");
      for (const w of saved.widgets)
        if (!savedBefore.has(w.id)) await s.send("DELETE", `/marketing/site/widgets/${w.id}`);
      if (keyId) await s.send("POST", `/marketing/site/widget-keys/${keyId}/revoke`, {});
    } finally {
      await s.dispose();
    }
  });

  for (const { kind, card } of KINDS) {
    test(`${kind}: six steps, allowed site, preview, copied snippet, saved`, async ({
      page,
      context,
    }) => {
      test.setTimeout(300_000);
      await context
        .grantPermissions(["clipboard-read", "clipboard-write"], {
          origin: new URL(CONSOLE_URL).origin,
        })
        .catch(() => undefined);
      await openWidgets(page);
      await page.getByRole("button", { name: "Add a widget" }).first().click();
      const dialog = page.getByRole("dialog", { name: /^Add a widget to your site/ });
      await expect(dialog).toBeVisible();
      // 1. Widget
      await dialog
        .getByRole("radiogroup", { name: "Widget" })
        .getByRole("radio", { name: card })
        .click({ force: true });
      const preview = dialog.getByRole("region", { name: "Widget preview" });
      await expect(preview).toBeVisible();
      await dialog.getByRole("button", { name: "Continue to style" }).click();
      // 2. Style: the look, how it opens and the theme are choices; take the compact look.
      await dialog
        .getByRole("radiogroup", { name: "Look" })
        .getByRole("radio", { name: /^Compact/ })
        .click({ force: true });
      await expect(preview.getByRole("figure")).toBeVisible({ timeout: 60_000 });
      await dialog.getByRole("button", { name: "Continue to what it shows" }).click();
      // 3. What it shows: a branch choice and the same public names the website shows.
      await expect(dialog.getByRole("radiogroup", { name: "Branch" })).toBeVisible({
        timeout: 60_000,
      });
      await dialog.getByRole("button", { name: "Continue to allowed sites" }).click();
      // 4. Allowed sites: the key made for this run, and one more site on it.
      const keyGroup = dialog
        .getByRole("group")
        .filter({ hasText: /Live/ })
        .filter({ has: page.getByRole("button", { name: /Key$/ }) })
        .first();
      await keyGroup.getByRole("button", { name: /Key$/ }).click();
      await page.getByRole("option", { name: new RegExp(KEY_NAME) }).click();
      const site = `https://matrix-${kind}.elitesports.example`;
      await dialog.getByRole("textbox", { name: "Add a site" }).fill(site);
      await dialog.getByRole("button", { name: "Add site" }).click();
      await expect(
        dialog.getByRole("button", { name: `Remove matrix-${kind}.elitesports.example` }),
      ).toBeVisible({ timeout: 30_000 });
      const s = await eliteOwner();
      try {
        await expect
          .poll(
            async () =>
              JSON.stringify(await s.get("/marketing/site/widget-keys")).includes(
                `matrix-${kind}.elitesports.example`,
              ),
            { timeout: 30_000, message: "the key holds the new site" },
          )
          .toBe(true);
      } finally {
        await s.dispose();
      }
      await dialog.getByRole("button", { name: "Continue to code" }).click();
      // 5. Code: the key and the element, copied to the clipboard.
      await expect(dialog.getByRole("group", { name: "Your key" })).toContainText(
        publicKey || "pk_live_",
      );
      await dialog.getByRole("button", { name: "Copy code" }).click();
      const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
      if (copied) {
        expect(copied).toContain(`data-key="${publicKey || "pk_live_"}`.replace(/"$/, ""));
        expect(copied).toMatch(/<academorix-[a-z-]+/);
      } else {
        // A browser that refuses clipboard reads: the code on screen is the same text.
        await expect(dialog.getByRole("tabpanel", { name: "HTML" }).locator("code")).toContainText(
          /<script async src=.*data-key="pk_live_/,
        );
      }
      await expect(dialog.getByRole("tabpanel", { name: "HTML" }).locator("code")).toContainText(
        /<academorix-[a-z-]+/,
      );
      await dialog.getByRole("button", { name: "Continue to test" }).click();
      // 6. Test and save.
      await expect(dialog.getByRole("link", { name: /^Open a test page/ })).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(`${kind}-test-step.png`) });
      await dialog.getByRole("button", { name: "Save widget" }).click();
      await expect(dialog.getByText("Your widget is saved")).toBeVisible({ timeout: 60_000 });
      await dialog.getByRole("button", { name: "Done" }).click();
      const after = await eliteOwner();
      try {
        const list = await after.get<{ widgets: { id: string; widget: string }[] }>(
          "/marketing/site/widgets",
        );
        expect(list.widgets.some((w) => w.widget === kind && !savedBefore.has(w.id))).toBe(true);
      } finally {
        await after.dispose();
      }
    });
  }

  test("the saved widgets are listed, and one is deleted", async ({ page }) => {
    test.setTimeout(240_000);
    await openWidgets(page);
    const tab = page.getByRole("tab", { name: /^Widgets/ });
    await expect(tab).toBeVisible();
    const rows = page.getByRole("button", { name: /^Delete / });
    await expect(rows.first()).toBeVisible({ timeout: 60_000 });
    const before = await rows.count();
    expect(before).toBeGreaterThanOrEqual(KINDS.length);
    await rows.first().click();
    await page
      .getByRole("alertdialog")
      .or(page.getByRole("dialog"))
      .last()
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await expect(page.getByText(/ is deleted\./).first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => rows.count()).toBe(before - 1);
  });

  test("a key: made in the Keys tab, listed, and revoking asks to confirm it's you", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await openWidgets(page);
    await page.getByRole("tab", { name: /^Keys/ }).click();
    await expect(page.getByRole("grid", { name: "Keys" })).toBeVisible({ timeout: 60_000 });
    const name = `UI key ${RUN}`;
    await page.getByRole("button", { name: "New key", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New key" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("textbox", { name: /^Name/ }).fill(name);
    await dialog
      .getByRole("textbox", { name: /^First allowed site/ })
      .fill("https://www.ui-key.example");
    await dialog.getByRole("button", { name: "Make key" }).click();
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toBeVisible({ timeout: 60_000 });
    await expect(row).toContainText("www.ui-key.example");
    await expect(row).toContainText("Live");
    await page.screenshot({ path: test.info().outputPath("key-made.png") });
    // Revoking asks to confirm it's you; the emailed code cannot be read here, so cancel.
    await page.keyboard.press("Escape");
    await row.getByRole("button", { name: new RegExp(`^Revoke the ${name} key`) }).click();
    const confirm = page.getByRole("dialog", { name: "Confirm it's you" });
    const sure = page
      .getByRole("alertdialog")
      .or(page.getByRole("dialog"))
      .filter({ hasText: /Revoke/ })
      .last();
    await expect(confirm.or(sure)).toBeVisible({ timeout: 30_000 });
    if (await sure.isVisible().catch(() => false)) {
      const go = sure.getByRole("button", { name: /^Revoke/ });
      if (await go.isVisible().catch(() => false)) await go.click();
    }
    await expect(confirm).toBeVisible({ timeout: 30_000 });
    await expect(confirm).toContainText(/We check it's you before this/);
    await page.screenshot({ path: test.info().outputPath("revoke-asks.png") });
    await confirm.getByRole("button", { name: "Cancel" }).click();
    // Revoke it with a session that counts as signed in with a second factor; the tab shows it.
    const s = await eliteOwnerStrong();
    try {
      const keys = await s.get<{ keys: KeyWire[] }>("/marketing/site/widget-keys");
      const made = keys.keys.find((k) => k.name === name);
      expect(made, "the key made in the Keys tab is listed by the service").toBeTruthy();
      const gone = await s.send("POST", `/marketing/site/widget-keys/${made!.id}/revoke`, {});
      expect(gone.status, JSON.stringify(gone.body)).toBeLessThan(300);
    } finally {
      await s.dispose();
    }
    await page.reload();
    await page.getByRole("tab", { name: /^Keys/ }).click();
    const again = page.getByRole("row").filter({ hasText: name });
    await expect(again).toContainText(/Revoked|Stopped|Ended/i, { timeout: 60_000 });
  });
});
