import { expect, type Page } from "@playwright/test";

import { words, type JourneyLocale } from "./catalogue";

/*
 * Oversight on the mock server (ACA-819, REMAINING-TASKS row 21.5): the app built with
 * `VITE_OVERSIGHT_DATA=http VITE_OVERSIGHT_MOCK=1` calls every route through the HTTP adapter, and the page
 * answers its own calls from the package's mock server (`@academorix/oversight-api/http/mock-server`: the
 * fixture behind the wire protocol, its cookies, Idempotency-Key, If-Match and error bodies). No backend,
 * no Worker, no identity service. The app hands the developer a handle on it, `window.__oversightMock`
 * (`apps/oversight/oversight/src/functions/backend.function.ts`); the journeys use the same handle and nothing else of the app.
 *
 * Signing in. On the HTTP adapter the sign-in page sends the browser to the Worker's `/auth/start`, which a
 * preview server does not have, and the mock keeps its session cookies in memory, so a reload signs out.
 * So a journey signs in the way the hybrid build does (`backend.ts`, `VITE_OVERSIGHT_MOCK_SERVICES`):
 *   1. an init script catches the handle the moment the app sets it, before the first call, and opens an
 *      official's session at the HTTP layer (`server.issueSession`, the cookie in the mock's jar);
 *   2. the official is chosen on the mock server's own fixture (`server.api.demo.signInAs`), which keeps it
 *      in the page's storage (`academorix.oversight.demo.v1`);
 *   3. a reload: the fixture reads who is signed in back from storage and the init script opens the HTTP
 *      session again, so every page load after that is signed in.
 * Nothing of this is in the app: a build without `VITE_OVERSIGHT_MOCK` has no handle and no fixture
 * (`scripts/check-no-fixtures.mjs --dist`).
 */

/** The part of the mock server's handle the journeys use (`createMockFetch`'s answer, `MockFetch`). */
interface OversightMockHandle {
  readonly server: {
    /** Opens a session at the HTTP layer and answers the cookie that carries it (`name=value`). */
    issueSession(kind: "official" | "portal"): string;
    readonly api: {
      readonly demo: {
        listDemoOfficials(): Promise<readonly { readonly id: string; readonly role: string }[]>;
        signInAs(input: { officialId: string; idempotencyKey: string }): Promise<void>;
      } | null;
    };
  };
  /** The mock's cookie jar: `clear()` ends the session as a cookie that expired would. */
  readonly cookies: { set(name: string, value: string): void; clear(): void };
}

declare global {
  interface Window {
    __oversightMock?: OversightMockHandle;
  }
}

/** A role of the sample world's officials (the fixture's `OfficialRole`) the journeys sign in as. */
export type JourneyRole = "head_of_licensing" | "chairman" | "call_centre" | "inspector";

/**
 * Runs in the page before the app: when the app sets `window.__oversightMock`, opens an official's session
 * on it at once, so the app's first `getSession` carries the cookie.
 */
function openSessionOnHandle(): void {
  let handle: OversightMockHandle | undefined;
  Object.defineProperty(window, "__oversightMock", {
    configurable: true,
    get: () => handle,
    set: (value: OversightMockHandle) => {
      handle = value;
      const [name = "", cookie = ""] = value.server.issueSession("official").split("=");
      value.cookies.set(name, cookie);
    },
  });
}

/**
 * Opens Oversight in a language before the app starts (`academorix.oversight.locale`, the key the app's
 * i18n reads on boot).
 *
 * @param page - a page that has not loaded the app yet.
 * @param locale - the language to open in.
 */
export async function openIn(page: Page, locale: JourneyLocale): Promise<void> {
  await page.addInitScript((value) => {
    try {
      window.localStorage.setItem("academorix.oversight.locale", value);
    } catch {
      /* storage blocked: the app opens in English */
    }
  }, locale);
}

/**
 * Signs a sample official in on the mock server and waits for the signed-in shell.
 *
 * @param page - a fresh page (its own context: the fixture's state lives in that context's storage).
 * @param role - which sample official; the head of licensing (the demo's default official) unless given.
 */
export async function signInOnMock(
  page: Page,
  role: JourneyRole = "head_of_licensing",
): Promise<void> {
  await page.addInitScript(openSessionOnHandle);
  await page.goto("/");
  await page.waitForFunction(() => window.__oversightMock !== undefined);
  const signedIn = await page.evaluate(async (wanted) => {
    const demo = window.__oversightMock?.server.api.demo;
    if (!demo) return "the mock server's fixture has no demo api";
    const official = (await demo.listDemoOfficials()).find((o) => o.role === wanted);
    if (!official) return `no sample official with the role ${wanted}`;
    await demo.signInAs({
      officialId: official.id,
      idempotencyKey: `e2e-sign-in-${wanted}-${Date.now()}`,
    });
    return "signed in";
  }, role);
  expect(signedIn).toBe("signed in");
  await page.reload();
  await expect(page.getByTestId("account-menu").first()).toBeVisible({ timeout: 20_000 });
}

/**
 * Ends the session the way an expired cookie would (the mock forgets it), without a reload.
 *
 * @param page - a signed-in page.
 */
export async function endSessionOnMock(page: Page): Promise<void> {
  await page.evaluate(() => window.__oversightMock?.cookies.clear());
}

/**
 * Moves the app to another address in place, through the router (no reload, so the in-memory session
 * state of the page is what the next screen meets).
 *
 * @param page - a page with the app loaded.
 * @param address - the path and query to go to.
 */
export async function goInApp(page: Page, address: string): Promise<void> {
  await page.evaluate((to) => {
    window.history.pushState({}, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, address);
}

/**
 * Asserts a signed-in screen finished loading: its page title is shown and it is neither the failed read
 * ("This didn't load") nor "Not available".
 *
 * @param page - the page on the screen.
 * @param locale - the language the screen is in.
 */
export async function expectScreenReady(page: Page, locale: JourneyLocale = "en"): Promise<void> {
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
  await expect(main.getByText(words("oversight.state.error.title", locale))).toHaveCount(0);
  await expect(main.getByText(words("oversight.notAvailable.title", locale))).toHaveCount(0);
}

/**
 * Collects the page's uncaught errors (a screen that throws while it renders): a journey asserts the list
 * is empty at its end.
 *
 * @param page - the page to watch, before it loads.
 * @returns the list the errors are added to.
 */
export function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}
