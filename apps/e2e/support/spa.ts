import type { Page } from "@playwright/test";

/**
 * Navigate inside the console SPA without a document load.
 *
 * The console runs on the in-memory fixture adapter, so `page.goto` resets every write the
 * journey made. React Router's browser history listens to `popstate`, so pushing a URL and
 * dispatching one is a client-side navigation — the same thing a <Link> does.
 */
export async function spaGoto(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    window.history.pushState({}, "", to);
    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  }, path);
  await page.waitForURL((u) => u.pathname + u.search === path || u.pathname === path.split("?")[0]);
}
