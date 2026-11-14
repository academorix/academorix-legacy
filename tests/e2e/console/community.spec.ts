import type { Page } from "@playwright/test";

import { API_URL } from "../api/support/env";
import {
  MODERATION_CONTACT,
  decide,
  publishPost,
  postFor,
  queueFor,
  report,
  sentinel,
  setModerationContact,
  stage,
  type CommunityRole,
  type Staged,
} from "../support/community";
import { ConsoleSignIn } from "../support/console-auth";
import { expect, test } from "../support/console-test";
import { markWhatsNewSeen, setToursAutoplay } from "../support/tours";
import { toast } from "../support/ui";

/*
 * The academy community (spec 055), console side, against the REAL local backend with the fake
 * video provider:
 *
 *   - the settings gate: /settings/privacy "Before the community opens" lists the moderation
 *     contact and the safeguarding lead rota as Missing / Done, each Missing row linking to the
 *     page that fixes it;
 *   - the moderation queue: a reported post appears, a moderator removes it, and a child-safety
 *     item offers only the actions the SERVER put on the queue item (`actions`) — the moderator
 *     sees Remove only, the safeguarding lead sees Approve (and, once removed, Close review).
 *
 * The specs share one academy and one setting (the moderation contact), so they run serially in
 * one worker. Posts carry a `sentinel-community-<hex>-never-printed` body so each test finds its
 * own row. Staging goes through the community HTTP endpoints (support/community.ts); the UI is
 * what is under test.
 */

test.describe.configure({ mode: "serial" });
// The settings-gate tests clear and set the academy's moderation contact, which every other test
// in the file needs to be set: run the file's tests one after the other, never beside each other.
test.describe.configure({ mode: "serial" });
// The local backend is a dev server: under load a page's first reads take a while.
test.setTimeout(120_000);
const SLOW = { timeout: 45_000 };

let staged: Staged;

test.beforeAll(async () => {
  staged = await stage();
});

const UI = {
  en: {
    readinessTitle: "Before the community opens",
    contactRow: "A moderation contact members can reach",
    contactFix: "Set the moderation contact",
    leadRow: "Someone on the safeguarding lead rota",
    leadFix: "Open the safeguarding rota",
    missing: "Missing",
    done: "Done",
    ready: "The academy has both. Members can post, comment and go live.",
    notReady: "The community stays closed (or read-only) until the academy names both.",
    tab: "Moderation",
    sheet: "Moderate",
    remove: "Remove",
    approve: "Approve",
    close: "Close review",
    escalate: "Send to safeguarding lead",
    removed: "Removed",
    removeTitle: "Remove this item?",
  },
  ar: {
    readinessTitle: "قبل فتح المجتمع",
    contactRow: "جهة اتصال للإشراف يمكن للأعضاء التواصل معها",
    contactFix: "تعيين جهة اتصال الإشراف",
    leadRow: "شخص في مناوبة مسؤول حماية الطفل",
    leadFix: "فتح مناوبة حماية الطفل",
    missing: "ناقص",
    done: "تم",
    ready: "لدى الأكاديمية الاثنان. يمكن للأعضاء النشر والتعليق والبث المباشر.",
    notReady: "يبقى المجتمع مغلقًا (أو للقراءة فقط) حتى تحدد الأكاديمية الاثنين.",
    tab: "الإشراف",
    sheet: "إشراف",
    remove: "حذف",
    approve: "موافقة",
    close: "إغلاق المراجعة",
    escalate: "إرسال إلى مسؤول الحماية",
    removed: "تم الحذف",
    removeTitle: "حذف هذا العنصر؟",
  },
} as const;
type Words = (typeof UI)[keyof typeof UI];

/** `openConsole`, waiting on the shell in the page's language. */
async function open(page: Page, path: string, lang: "en" | "ar") {
  await page.goto(path);
  await expect(
    page.getByRole("complementary", {
      name: lang === "ar" ? "التنقل في لوحة التحكم" : "Console navigation",
    }),
  ).toBeVisible();
}

async function arabic(page: Page) {
  await page.addInitScript(() => window.localStorage.setItem("academorix.console.locale", "ar"));
}

// --- the settings gate ----------------------------------------------------------------------------------------

for (const lang of ["en", "ar"] as const) {
  const w: Words = UI[lang];
  test.describe(`settings gate (${lang})`, () => {
    test.use({ persona: "owner" });
    test.beforeEach(async ({ page }) => {
      if (lang === "ar") await arabic(page);
    });

    const card = (page: Page) => page.getByRole("list", { name: w.readinessTitle });
    const row = (page: Page, name: string) =>
      card(page).getByRole("listitem").filter({ hasText: name });

    test("no moderation contact: the row says Missing and links to the setting", async ({
      page,
    }) => {
      await setModerationContact(staged.sessions, "");
      await open(page, "/settings/privacy", lang);
      if (lang === "ar") await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

      await expect(card(page)).toBeVisible();
      const contact = row(page, w.contactRow);
      await expect(contact).toContainText(w.missing);
      await expect(contact.getByRole("link", { name: w.contactFix })).toHaveAttribute(
        "href",
        "/settings/privacy#setting-community.moderationContact",
      );
      // Following it lands on the field itself (scrolled to and focused).
      await contact.getByRole("link", { name: w.contactFix }).click();
      await expect(page.locator('[id="setting-community.moderationContact"]')).toBeFocused();
      await expect(page.locator('[id="setting-community.moderationContact"]')).toBeInViewport();
      // The seed puts the owner on the safeguarding lead rota: that row is done, with no link.
      const lead = row(page, w.leadRow);
      await expect(lead).toContainText(w.done);
      await expect(lead.getByRole("link")).toHaveCount(0);
      await expect(page.getByText(w.notReady)).toBeVisible();
      await expect(page.getByText(w.ready)).toHaveCount(0);

      // The server's answer, not a client guess: the readiness endpoint agrees.
      const api = await staged.sessions.lead.client.get("/community/readiness");
      expect(api.json).toEqual({ ready: false, missing: ["moderationContact"] });
    });

    test("nobody on the rota: both rows are Missing, each with its link", async ({ page }) => {
      // The rota is the safeguarding service's; the page shows whatever the server answers.
      await page.route(`${API_URL}/community/readiness`, (route) =>
        route.fulfill({
          json: { ready: false, missing: ["moderationContact", "safeguardingLead"] },
        }),
      );
      await open(page, "/settings/privacy", lang);
      await expect(card(page)).toBeVisible(SLOW);
      await expect(row(page, w.contactRow)).toContainText(w.missing);
      await expect(row(page, w.leadRow)).toContainText(w.missing);
      await expect(row(page, w.leadRow).getByRole("link", { name: w.leadFix })).toHaveAttribute(
        "href",
        "/settings/safeguarding",
      );
      await expect(
        row(page, w.contactRow).getByRole("link", { name: w.contactFix }),
      ).toHaveAttribute("href", "/settings/privacy#setting-community.moderationContact");
    });

    test("both named: both rows are Done and the community is open", async ({ page }) => {
      await setModerationContact(staged.sessions, MODERATION_CONTACT);
      await open(page, "/settings/privacy", lang);
      await expect(card(page)).toBeVisible(SLOW);
      await expect(row(page, w.contactRow)).toContainText(w.done);
      await expect(row(page, w.leadRow)).toContainText(w.done);
      await expect(page.getByText(w.ready)).toBeVisible();
      await expect(card(page).getByRole("link")).toHaveCount(0);
      const api = await staged.sessions.lead.client.get("/community/readiness");
      expect(api.json).toEqual({ ready: true, missing: [] });
    });
  });
}

// --- the moderation queue ----------------------------------------------------------------------------------------

const rowOf = (page: Page, body: string) =>
  page.getByRole("grid").getByRole("row").filter({ hasText: body });

async function openQueueItem(page: Page, w: Words, body: string, lang: "en" | "ar" = "en") {
  await open(page, "/communication/community", lang);
  await page.getByRole("tab", { name: new RegExp(w.tab) }).click();
  const row = rowOf(page, body);
  await expect(row).toBeVisible(SLOW);
  await row.getByText(body).first().click();
  const sheet = page.getByRole("dialog", { name: w.sheet });
  await expect(sheet.getByText(body)).toBeVisible();
  return sheet;
}

/** The decision buttons of the moderation sheet, by the words the server's actions map to. */
const decisionButtons = (sheet: ReturnType<Page["getByRole"]>, w: Words) => ({
  remove: sheet.getByRole("button", { name: w.remove, exact: true }),
  // The primary button carries its keyboard hint ("Approve Ctrl+Enter"): match the word it starts with.
  approve: sheet.getByRole("button", { name: new RegExp(`^${w.approve}`) }),
  close: sheet.getByRole("button", { name: new RegExp(`^${w.close}`) }),
  escalate: sheet.getByRole("button", { name: w.escalate, exact: true }),
});

/** What the server offered a role for one queue item. */
async function actionsFor(role: CommunityRole, id: string): Promise<string[]> {
  const item = (await queueFor(staged, role)).find((i) => i.targetId === id);
  expect(item, `${role} sees the item in the queue`).toBeTruthy();
  return item!.actions as string[];
}

test.describe("moderation queue (moderator: admin)", () => {
  // The admin has no stored session: sign in here, once per test, through the real UI.
  test.use({ persona: null });
  test.beforeEach(async ({ page }) => {
    await new ConsoleSignIn(page).signIn("farah@elite.academy");
    const later = page.getByRole("button", { name: "Finish later" });
    if (await later.isVisible().catch(() => false)) await later.click();
    await expect(page.getByRole("complementary", { name: "Console navigation" })).toBeVisible();
    // A fresh account autoplays the page tour and "what's new" over the page: turn both off.
    await setToursAutoplay(page.request, false);
    await markWhatsNewSeen(page.request);
  });

  test("a reported post appears in the queue and the moderator removes it", async ({ page }) => {
    const body = sentinel("community-report");
    const id = await publishPost(staged, body);
    await report(staged, "post", id, "inappropriate", "e2e: not for this audience");

    const sheet = await openQueueItem(page, UI.en, body);
    // The reason and count are shown; the reporter is never named.
    await expect(sheet.getByText("Inappropriate").first()).toBeVisible();
    await expect(sheet.getByText("Sara")).toHaveCount(0);

    const b = decisionButtons(sheet, UI.en);
    await expect(b.remove).toBeVisible();
    await b.remove.click();
    const ask = page
      .getByRole("alertdialog", { name: UI.en.removeTitle })
      .or(page.getByRole("dialog", { name: UI.en.removeTitle }));
    await ask.getByRole("textbox").fill("e2e: removed by the moderator");
    await ask.getByRole("button", { name: UI.en.remove, exact: true }).click();
    await expect(toast(page, UI.en.removed)).toBeVisible();

    // The server took it down: it left the queue, and members no longer see it in the feed.
    await expect
      .poll(async () => (await queueFor(staged, "moderator")).some((i) => i.targetId === id))
      .toBe(false);
    const feed = await staged.sessions.reporter.client.get("/community/feed", {
      query: { limit: 50 },
    });
    expect(feed.text).not.toContain(id);
    await expect(rowOf(page, body)).toHaveCount(0);
  });

  test("a child-safety item offers the moderator Remove only", async ({ page }) => {
    const body = sentinel("community-childsafety");
    const id = await publishPost(staged, body);
    const out = await report(staged, "post", id, "child_safety");
    expect(out.held, "a child-safety report holds the post at once").toBe(true);

    // What the server answered for each person.
    expect(await actionsFor("moderator", id)).toEqual(["remove"]);
    expect(await actionsFor("lead", id)).toContain("approve");

    const sheet = await openQueueItem(page, UI.en, body);
    const b = decisionButtons(sheet, UI.en);
    await expect(b.remove).toBeVisible();
    await expect(b.approve).toHaveCount(0);
    await expect(b.close).toHaveCount(0);
    await expect(b.escalate).toHaveCount(0); // already with the safeguarding lead
    await expect(sheet.getByText("A child may be at risk").first()).toBeVisible();
  });
});

for (const lang of ["en", "ar"] as const) {
  const w: Words = UI[lang];
  test.describe(`moderation queue (safeguarding lead: owner, ${lang})`, () => {
    test.use({ persona: "owner" });
    test.beforeEach(async ({ page }) => {
      if (lang === "ar") await arabic(page);
    });

    test("a child-safety item offers the lead Approve, and the lead approves it", async ({
      page,
    }) => {
      const body = sentinel("community-lead");
      const id = await publishPost(staged, body);
      await report(staged, "post", id, "child_safety");
      expect(await actionsFor("lead", id)).toEqual(expect.arrayContaining(["approve", "remove"]));

      const sheet = await openQueueItem(page, w, body, lang);
      if (lang === "ar") await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      const b = decisionButtons(sheet, w);
      await expect(b.approve).toBeVisible();
      await expect(b.remove).toBeVisible();
      await expect(b.close).toHaveCount(0);

      await b.approve.click();
      await expect
        .poll(async () => (await queueFor(staged, "lead")).some((i) => i.targetId === id))
        .toBe(false);
      const seen = await postFor(staged, "reporter", id);
      expect(seen.status, "the approved post is visible to members again").toBe(200);
    });

    test("a moderator's removal leaves the review open: the lead sees Close review only", async ({
      page,
    }) => {
      const body = sentinel("community-close");
      const id = await publishPost(staged, body);
      await report(staged, "post", id, "child_safety");
      // The moderator removes it (the server lets her); the review stays open for the lead.
      await decide(staged, "moderator", id, "remove", "e2e: removed by the moderator");
      await expect.poll(async () => (await actionsFor("lead", id)).includes("close")).toBe(true);
      const offered = await actionsFor("lead", id);
      expect(offered).not.toContain("approve");
      expect(offered).not.toContain("remove");

      const sheet = await openQueueItem(page, w, body, lang);
      const b = decisionButtons(sheet, w);
      await expect(b.close).toBeVisible();
      await expect(b.approve).toHaveCount(0);
      await expect(b.remove).toHaveCount(0);
      await b.close.click();
      await expect
        .poll(async () => (await queueFor(staged, "lead")).some((i) => i.targetId === id))
        .toBe(false);
    });
  });
}
