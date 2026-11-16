import { expect, request, type Locator, type Page } from "@playwright/test";

import { API_URL } from "../live/env";

import {
  apiSession,
  resetDraftToLive,
  siteView,
  type ApiSession,
  type SiteView,
} from "./editor-api";
import { canDevSignIn, openWebsiteEditor } from "./console";

/*
 * Shared steps of the editor matrix journeys (sites-revamp-09-*). The matrix runs on Elite's draft
 * (Dunes and Ace belong to the other two builders of the test wave). Between tests the draft is put
 * back to what is live through the API (a global reseed would overwrite the other builders' drafts).
 */

export const ELITE = "Elite Sports Academy";
export const OWNER = "reem@elite.academy";
export const ADMIN = "farah@elite.academy";

export { canDevSignIn };

/** A session as the Elite owner; the caller disposes it. */
export const eliteOwner = (): Promise<ApiSession> => apiSession(OWNER, ELITE);

/** Put Elite's draft back to the live document (no browser open on it). */
export async function resetElite(): Promise<SiteView> {
  const s = await eliteOwner();
  try {
    return await resetDraftToLive(s);
  } finally {
    await s.dispose();
  }
}

/** The draft as the backend holds it now. */
export async function eliteDraft(): Promise<SiteView> {
  const s = await eliteOwner();
  try {
    return await siteView(s);
  } finally {
    await s.dispose();
  }
}

/** A session as the Elite owner with a fresh second factor (local only). */
export const eliteOwnerStrong = (): Promise<ApiSession> =>
  apiSession(OWNER, ELITE, { secondFactor: true });

export interface Section {
  id: string;
  kind: string;
  [k: string]: unknown;
}

/** The sections of the page whose id is `pageId` in the backend's draft. */
export const sectionsOf = (view: SiteView, pageId = "home"): Section[] =>
  (view.draft.pages.find((p) => p.id === pageId)?.sections ?? []) as Section[];

/** Wait until the backend's draft satisfies `ok` (the editor saves as you type). */
export async function expectDraft<T>(
  pick: (v: SiteView) => T,
  ok: (value: T) => boolean,
  message: string,
  timeout = 30_000,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const v = await eliteDraft();
        return ok(pick(v));
      },
      { message, timeout, intervals: [500, 1_000, 2_000] },
    )
    .toBe(true);
}

export const editorOf = (page: Page): Locator => page.getByTestId("website-editor");

/** Open Elite's Website editor as the owner at desktop width. */
export async function openElite(page: Page, width = 1440, height = 900): Promise<Locator> {
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width, height });
  // The one-time hand-off can outlast its 30 s wait while the laptop is busy: try again once.
  for (let attempt = 1; ; attempt++) {
    try {
      await openWebsiteEditor(page, ELITE);
      break;
    } catch (e) {
      if (attempt >= 3 || !/waitForURL|Timeout/.test(String(e))) throw e;
    }
  }
  // The shared draft says "Connecting…" first and the panels are inert until it is connected.
  await expect(editorOf(page).locator("[inert].opacity-50")).toHaveCount(0, { timeout: 90_000 });
  return editorOf(page);
}

/** The editor's autosave says it is done. */
export async function expectSaved(editor: Locator): Promise<void> {
  await expect(editor.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible({
    timeout: 30_000,
  });
}

/** Close every drawer, dialog and menu above the editor (Escape closes the top one each time). */
export async function closeOverlays(page: Page): Promise<void> {
  const scrim = page.locator('[data-slot="sheet-backdrop"], [data-slot="modal-backdrop"]');
  for (let i = 0; i < 5 && (await scrim.count()) > 0; i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
  }
}

/** The section rows' names of the open page, in order (the rows with a Move handle). */
export async function sectionNames(editor: Locator): Promise<string[]> {
  const handles = editor
    .getByRole("list", { name: /^Sections of/ })
    .getByRole("button", { name: /^Move / });
  const all = await handles.evaluateAll((els) =>
    els.map((e) => e.getAttribute("aria-label") ?? ""),
  );
  return all.map((n) => n.replace(/^Move /, ""));
}

/** One section's row button in the sections list. */
export const sectionRow = (editor: Locator, name: string): Locator =>
  editor
    .getByRole("list", { name: /^Sections of/ })
    .getByRole("button", {
      name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`),
    })
    .first();

/** A row's ••• button (rows of one kind get "Numbers: Coach to player ratio" once duplicated). */
export const actionsButton = (editor: Locator, name: string): Locator =>
  editor.getByRole("button", {
    name: new RegExp(`^Actions for ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |:|$)`),
  });

/** Open a row's Actions menu and press an item. */
export async function sectionAction(
  editor: Locator,
  page: Page,
  name: string,
  item: string,
): Promise<void> {
  await actionsButton(editor, name).first().click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

/**
 * Answer a modal "Remove?" question when one opens. Removing a section or a page asks nothing: it
 * shows a toast with Undo (a toast is also an alertdialog, so only a real dialog is answered).
 */
export async function confirmIfAsked(
  page: Page,
  name: RegExp = /^(Remove|Delete|Yes)/,
): Promise<void> {
  const button = page
    .locator('[role="dialog"]:not([data-testid="website-editor"])')
    .getByRole("button", { name })
    .last();
  if (await button.isVisible({ timeout: 1_000 }).catch(() => false)) await button.click();
}

/** Edit the Hero's Title in the editor and wait for the autosave. Returns the title it replaced. */
export async function setHeroTitle(editor: Locator, title: string): Promise<string> {
  await sectionRow(editor, "Hero").click();
  const field = editor.getByRole("textbox", { name: /^Title/ });
  await expect(field).toBeVisible();
  const before = await field.inputValue();
  await field.fill(title);
  await expectSaved(editor);
  return before;
}

/**
 * Publish from the editor's Publish button: the dialog, then Publish, then the Beta question when
 * the server asks it (answered yes). Resolves once "Website published" is on screen.
 */
export async function publishNow(page: Page, editor: Locator): Promise<void> {
  await editor.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /^Publish/ }).click();
  const beta = page.getByRole("dialog", { name: /^Turn on / });
  const published = page.getByText("Website published").first();
  await expect(beta.or(published)).toBeVisible({ timeout: 60_000 });
  if (await beta.isVisible()) await beta.getByRole("button", { name: /^Turn on / }).click();
  await expect(dialog).toBeHidden({ timeout: 60_000 });
  await expect(published).toBeVisible({ timeout: 60_000 });
}

/**
 * Sign the Elite owner into the console with a session that counts as signed in with a second
 * factor (the local dev sign-in's `secondFactor` flag), then go to `next`. The console hand-off is
 * the same product path `devConsoleSignIn` takes.
 */
export async function signInStrong(page: Page, next = "/website"): Promise<void> {
  const ctx = await request.newContext({ baseURL: API_URL });
  try {
    const minted = await ctx.post("/dev/sign-in", { data: { email: OWNER, secondFactor: true } });
    const token = minted.ok() ? ((await minted.json()) as { token?: string }).token : undefined;
    if (!token) throw new Error(`strong dev sign-in failed (${minted.status()})`);
    const auth = { Authorization: `Bearer ${token}` };
    const me = (await (await ctx.get("/identity/me", { headers: auth })).json()) as {
      activeTenantId?: string | null;
      memberships?: { tenant?: { id?: string; name?: string } }[];
    };
    const wanted = (me.memberships ?? []).find((m) => m.tenant?.name === ELITE)?.tenant?.id;
    if (wanted && wanted !== me.activeTenantId)
      await ctx.post("/identity/switch-tenant", {
        headers: { ...auth, "Idempotency-Key": crypto.randomUUID() },
        data: { tenantId: wanted },
      });
    const handoff = await ctx.post("/identity/console-handoff", { headers: auth, data: {} });
    const once = handoff.ok() ? ((await handoff.json()) as { token?: string }).token : undefined;
    if (!once) throw new Error(`console hand-off failed (${handoff.status()})`);
    await page.goto(`/handoff#token=${encodeURIComponent(once)}&to=${encodeURIComponent(next)}`);
    await page.waitForURL((u) => u.pathname !== "/handoff", { timeout: 30_000 });
  } finally {
    await ctx.dispose();
  }
}
