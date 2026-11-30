import { randomUUID } from "node:crypto";

import { expect, request, type APIRequestContext, type Locator, type Page } from "@playwright/test";

import { devConsoleSignIn } from "../dev-session";
import { devSessionAllowed } from "../dev-session-guard";
import { API_URL } from "../live/env";
import { declineConsent } from "../live/ui";
import { markWhatsNewSeen, setToursAutoplay } from "../tours";
import { DUNES_SITE } from "./env";

/*
 * What the sections matrix (journey 8) needs, in one place: Dunes' owner, the editor driven through
 * its real controls, the public site read in English and Arabic, and the owner's own API for the
 * records a data driven section follows. Local stack only (the password-less dev session).
 */

export const DUNES = {
  academy: "Dunes Swim and Tennis",
  /** Dunes' demo owner (services/platform/service-kit/seed/demo-world.ts). The shared helpers sign in Elite's owner. */
  owner: "mariam@dunes-swim.example",
  site: DUNES_SITE,
} as const;

export const canRun = (): boolean =>
  devSessionAllowed(API_URL, process.env.ACADEMORIX_DEMO_PASSWORD);

/** Where the editor frames its preview locally (VITE_SITES_PREVIEW_ORIGIN) and where Dunes lives. */
const PREVIEW_ORIGIN = process.env.E2E_PREVIEW_ORIGIN ?? "http://elite.localhost:3165";
const DUNES_DEV = process.env.E2E_DUNES_DEV ?? DUNES.site;

/**
 * The console frames the draft from ONE preview origin (Elite's Worker preview), and a preview
 * handle only answers on its own academy's host. For Dunes the frame's requests are sent to Dunes'
 * dev site instead (same token, same paths), and the frame-blocking headers of the Worker are not
 * there to remove: the page and its bridge are the sites app's own.
 */
export async function frameDunesPreview(page: Page): Promise<string[]> {
  const log: string[] = [];
  await page.route(`${PREVIEW_ORIGIN}/**`, async (route) => {
    const u = new URL(route.request().url());
    try {
      const res = await route.fetch({ url: `${DUNES_DEV}${u.pathname}${u.search}` });
      const headers = { ...res.headers() };
      for (const h of [
        "content-security-policy",
        "content-security-policy-report-only",
        "x-frame-options",
      ])
        delete headers[h];
      log.push(`${res.status()} ${u.pathname.slice(0, 30)}`);
      await route.fulfill({ response: res, headers });
    } catch (e) {
      log.push(`ERR ${String(e).slice(0, 80)}`);
      await route.abort();
    }
  });
  return log;
}

/** Sign Dunes' owner in and open the Website editor on Home. */
export async function openDunesEditor(page: Page): Promise<Locator> {
  await devConsoleSignIn(page, {
    apiUrl: API_URL,
    email: DUNES.owner,
    academy: DUNES.academy,
    next: "/website",
  });
  // What's new and the walkthrough open over the page and hide it from every role locator.
  await markWhatsNewSeen(page.request);
  await setToursAutoplay(page.request, false);
  await page.goto("/website");
  await declineConsent(page);
  const editor = page.getByTestId("website-editor");
  const crashed = page.getByText("Something went wrong");
  await expect(editor.or(crashed)).toBeVisible({ timeout: 120_000 });
  if (await crashed.isVisible()) throw new Error("the Website route crashed on load");
  await expect(editor.getByRole("button", { name: "Add section" })).toBeVisible({
    timeout: 90_000,
  });
  return editor;
}

// --- the owner's API -----------------------------------------------------------------------------

export interface Owner {
  ctx: APIRequestContext;
  get: <T = any>(path: string) => Promise<T>;
  send: <T = any>(
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    data?: unknown,
  ) => Promise<{ status: number; body: T }>;
  dispose: () => Promise<void>;
}

/** Dunes' owner over HTTP (a bearer from the local dev sign-in, tenant switched by hint). */
export async function ownerApi(): Promise<Owner> {
  const ctx = await request.newContext({ baseURL: API_URL });
  const minted = await ctx.post("/dev/sign-in", { data: { email: DUNES.owner } });
  const token = minted.ok() ? ((await minted.json()) as { token?: string }).token : undefined;
  if (!token) throw new Error(`dev sign-in as ${DUNES.owner} failed (${minted.status()})`);
  const auth = { Authorization: `Bearer ${token}` };
  const me = (await (await ctx.get("/identity/me", { headers: auth })).json()) as {
    activeTenantId?: string | null;
    memberships?: { tenant?: { id?: string; name?: string } }[];
  };
  const tenant = (me.memberships ?? []).find((m) => m.tenant?.name === DUNES.academy)?.tenant?.id;
  if (!tenant) throw new Error(`${DUNES.owner} is not a member of ${DUNES.academy}`);
  if (tenant !== me.activeTenantId) {
    const sw = await ctx.post("/identity/switch-tenant", {
      headers: { ...auth, "Idempotency-Key": randomUUID() },
      data: { tenantId: tenant },
    });
    if (!sw.ok()) throw new Error(`switch-tenant failed (${sw.status()})`);
  }
  const send: Owner["send"] = async (method, path, data) => {
    const res = await ctx.fetch(path, {
      method,
      headers: { ...auth, "Idempotency-Key": randomUUID() },
      data: data ?? {},
    });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* a plain body */
    }
    return { status: res.status(), body: body as never };
  };
  return {
    ctx,
    send,
    get: async (path) => {
      const res = await ctx.get(path, { headers: auth });
      if (!res.ok())
        throw new Error(`GET ${path}: ${res.status()} ${(await res.text()).slice(0, 200)}`);
      return (await res.json()) as never;
    },
    dispose: () => ctx.dispose(),
  };
}

interface DraftWire {
  version: number;
  draft: { pages: { id: string; path: string; sections: any[] }[]; [k: string]: any };
  published: { pages: { id: string; path: string; sections: any[] }[]; [k: string]: any } | null;
  unpublishedChanges: boolean;
}

export const readSite = (owner: Owner) => owner.get<DraftWire>("/marketing/site/v2");

/** Put the draft back to what is published (a run starts and ends here). */
export async function resetDraft(owner: Owner): Promise<void> {
  const cur = await readSite(owner);
  if (!cur.published || !cur.unpublishedChanges) return;
  const r = await owner.send("PUT", "/marketing/site/v2", {
    version: cur.version,
    draft: cur.published,
  });
  if (r.status >= 300)
    throw new Error(
      `could not reset the draft: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`,
    );
}

// --- the editor, through its controls ------------------------------------------------------------

/** Open a page of the site in the pages list (by its path, shown beside its name). */
export async function openPage(editor: Locator, path: string): Promise<void> {
  const row = editor
    .getByRole("button", { name: new RegExp(`${path === "/" ? "/$" : `${path}$`}`) })
    .first();
  await row.click();
  await expect(editor.getByRole("list", { name: /^Sections of/ })).toBeVisible();
}

const LIST = (editor: Locator) => editor.getByRole("list", { name: /^Sections of/ });

/** The section list's row names (the kind's name; its words follow). */
export async function sectionNames(editor: Locator): Promise<string[]> {
  return LIST(editor)
    .getByRole("button", { name: /^Actions for / })
    .evaluateAll((els) =>
      els.map((e) => (e.getAttribute("aria-label") ?? "").replace(/^Actions for /, "")),
    );
}

/**
 * Add a section from the library by its card name (it lands after the selected one and is
 * selected); returns its place in the page's section list (the first row that is new).
 */
export async function addSection(page: Page, editor: Locator, card: string): Promise<number> {
  const before = await sectionNames(editor);
  await editor.getByRole("button", { name: "Add section" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a section" });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: new RegExp(`^${card}\\b`) })
    .first()
    .click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await sectionNames(editor)).length).toBe(before.length + 1);
  const after = await sectionNames(editor);
  const at = after.findIndex((name, i) => name !== before[i]);
  return at < 0 ? after.length - 1 : at;
}

/** A section row's actions menu (Move up / Move down / Duplicate / Hide / Show / Remove), by place. */
export async function sectionAction(
  page: Page,
  editor: Locator,
  index: number,
  action: "Hide" | "Show" | "Remove" | "Duplicate",
): Promise<void> {
  await LIST(editor)
    .getByRole("button", { name: /^Actions for / })
    .nth(index)
    .click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

/** Select the section at `index` (the row's own button opens its fields). */
export async function selectSection(editor: Locator, index: number): Promise<void> {
  await LIST(editor)
    .getByRole("listitem")
    .nth(index)
    .getByRole("button", { name: /^(?!Move |Actions for )/ })
    .first()
    .click();
}

/** Switch the language the fields are edited in (the toolbar's language menu, by English name). */
export async function editingLanguage(
  page: Page,
  editor: Locator,
  name: "Arabic" | "English",
): Promise<void> {
  const trigger = editor.getByRole("group", { name: /Language you are editing/ });
  await trigger.click();
  await page
    .getByRole("option", { name: new RegExp(`\\b${name}\\b`) })
    .first()
    .click();
  await expect(trigger).toContainText(name === "Arabic" ? "العربية" : "English");
}

export async function waitSaved(editor: Locator): Promise<void> {
  await expect(editor.getByText("Saved", { exact: true })).toBeVisible({ timeout: 30_000 });
}

/** Publish through the editor's own dialog; answers the Beta question when one is asked. */
export async function publish(page: Page, editor: Locator): Promise<void> {
  await editor.getByRole("button", { name: "Publish", exact: true }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: /Publish the website\?/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /^Publish/ }).click();
  const beta = page.getByRole("dialog", { name: /^Turn on / });
  const published = page.getByText("Website published").first();
  await expect(beta.or(published)).toBeVisible({ timeout: 60_000 });
  if (await beta.isVisible()) await beta.getByRole("button", { name: /^Turn on / }).click();
  await expect(dialog).toBeHidden({ timeout: 60_000 });
  // The toast may be gone by now: the top bar's status chip is what stays.
  await expect(editor.getByText("Published", { exact: true }).first()).toBeVisible({
    timeout: 60_000,
  });
}

// --- the public site ------------------------------------------------------------------------------

/** What a page of the public site must never show or do. */
export interface Watch {
  problems: string[];
  stop: () => void;
}

const RAW_KEY = /\b(?:site|frame|common|console|labels)\.[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+\b/;

export function watchPublicPage(page: Page): Watch {
  const problems: string[] = [];
  const onConsole = (m: { type: () => string; text: () => string }) => {
    // `next dev` (the local public site) runs React's development build, which asks for eval(); the
    // site's production CSP (security-headers.mjs) has no 'unsafe-eval' on purpose, so the browser
    // refuses it and logs this one line. It cannot happen in the Worker build. Nothing else is skipped.
    if (m.text().startsWith("eval() is not supported in this environment")) return;
    if (m.type() === "error") problems.push(`console error: ${m.text().slice(0, 200)}`);
  };
  const onPageError = (e: Error) => problems.push(`page error: ${e.message.slice(0, 200)}`);
  const onFailed = (r: { url: () => string; failure: () => { errorText: string } | null }) => {
    const text = r.failure()?.errorText ?? "";
    if (!/ERR_ABORTED/.test(text))
      problems.push(`failed request: ${r.url().slice(0, 120)} ${text}`);
  };
  const onResponse = (r: { url: () => string; status: () => number }) => {
    if (r.status() >= 400 && new URL(r.url()).origin.includes(".localhost"))
      problems.push(`HTTP ${r.status()}: ${r.url().slice(0, 120)}`);
  };
  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  page.on("requestfailed", onFailed);
  page.on("response", onResponse);
  return {
    problems,
    stop: () => {
      page.off("console", onConsole);
      page.off("pageerror", onPageError);
      page.off("requestfailed", onFailed);
      page.off("response", onResponse);
    },
  };
}

/** Visible text that is a bug: a raw translation key, "undefined", "NaN", "[object Object]". */
export function badText(text: string): string[] {
  const found: string[] = [];
  const key = RAW_KEY.exec(text);
  if (key) found.push(`raw key ${key[0]}`);
  if (/\bundefined\b/.test(text)) found.push("the word undefined");
  if (/\bNaN\b/.test(text)) found.push("NaN");
  if (/\[object Object\]/.test(text)) found.push("[object Object]");
  return found;
}

export const publicUrl = (path: string, lang: "ar" | "en"): string =>
  `${DUNES.site}${lang === "ar" ? "" : "/en"}${path === "/" ? (lang === "ar" ? "/" : "") : path}`;

/** Fetch a public page as a visitor would and return its HTML (no cache). */
export async function publicHtml(
  path: string,
  lang: "ar" | "en",
): Promise<{ status: number; html: string }> {
  const res = await fetch(publicUrl(path, lang), { headers: { "cache-control": "no-cache" } });
  return { status: res.status, html: await res.text() };
}

/** Poll until a public page's HTML has (or no longer has) `needle`. */
export async function waitPublic(
  path: string,
  lang: "ar" | "en",
  needle: string,
  present = true,
  timeout = 60_000,
): Promise<void> {
  await expect
    .poll(async () => (await publicHtml(path, lang)).html.includes(needle), {
      timeout,
      intervals: [1_000, 2_000, 3_000],
      message: `${publicUrl(path, lang)} ${present ? "shows" : "no longer shows"} ${needle}`,
    })
    .toBe(present);
}

/**
 * Put Dunes' site back to `baseline` (the live document a test found): the draft first, then the
 * live copy through the publish endpoint (the UI path was proven in the test itself).
 */
export async function restoreSite(owner: Owner, baseline: unknown): Promise<void> {
  const cur = await readSite(owner);
  const saved = await owner.send<DraftWire>("PUT", "/marketing/site/v2", {
    version: cur.version,
    draft: baseline,
  });
  if (saved.status >= 300)
    throw new Error(
      `could not restore the draft: ${saved.status} ${JSON.stringify(saved.body).slice(0, 200)}`,
    );
  const live = (await readSite(owner)).published;
  if (JSON.stringify(live) === JSON.stringify(baseline)) return;
  const done = await owner.send("PUT", "/marketing/site/v2/publish", {
    version: saved.body.version,
  });
  if (done.status >= 300)
    throw new Error(
      `could not restore the live site: ${done.status} ${JSON.stringify(done.body).slice(0, 200)}`,
    );
}
