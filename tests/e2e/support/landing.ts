import type { Page, Route } from "@playwright/test";

export interface CapturedPost {
  kind: string;
  body: Record<string, unknown>;
}

/**
 * Intercepts the landing's form endpoints (/api/forms/<kind>) so no test run reaches the route
 * handler — and therefore never Resend. Returns the captured request bodies.
 */
export async function mockForms(
  page: Page,
  reply: (
    kind: string,
    body: Record<string, unknown>,
  ) => { status: number; json: unknown } = () => ({
    status: 200,
    json: { ok: true },
  }),
): Promise<CapturedPost[]> {
  const posts: CapturedPost[] = [];
  await page.route("**/api/forms/*", async (route: Route) => {
    const kind = new URL(route.request().url()).pathname.split("/").pop()!;
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    posts.push({ kind, body });
    const r = reply(kind, body);
    await route.fulfill({
      status: r.status,
      contentType: "application/json",
      body: JSON.stringify(r.json),
    });
  });
  return posts;
}

/** Dismiss the consent banner with the privacy-preserving choice, if it is shown. */
export async function declineConsent(page: Page) {
  const btn = page.getByRole("button", { name: /Necessary only|Reject/i }).first();
  if (await btn.isVisible().catch(() => false)) await btn.click();
}

/**
 * Open a landing page and wait until the client bundle has hydrated. The pages are
 * prerendered HTML, so a click that lands before React attaches its handlers does nothing.
 */
export async function openLanding(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}
