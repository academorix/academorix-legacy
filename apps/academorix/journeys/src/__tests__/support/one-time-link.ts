import { expect, type Page } from "@playwright/test";

/*
 * ACA-2199: an emailed one-time link (magic link, email verification) never signs in on a GET. Opening it shows
 * a small page with one button (services/platform/identity/accounts/src/modules/identity/functions/one-time-links.function.ts); pressing it is what consumes the
 * link, and Better Auth's redirect then lands on the link's callbackURL. A test opens the link, then calls this.
 */

/** The page's heading and button, per link kind (English; the page follows Accept-Language). */
export const ONE_TIME_LINK_PAGE = {
  "magic-link": { heading: "Sign in to Academorix", button: "Sign in" },
  "email-verification": { heading: "Confirm your email address", button: "Confirm and sign in" },
} as const;

export type OneTimeLinkKind = keyof typeof ONE_TIME_LINK_PAGE;

/** The link kind from its URL: `/magic-link/verify` or `/verify-email`. */
export function linkKindOf(url: string): OneTimeLinkKind {
  return new URL(url).pathname.endsWith("/verify-email") ? "email-verification" : "magic-link";
}

/** On the link's page: check it is the confirmation page, then press its one button. */
export async function confirmOneTimeLink(page: Page, kind?: OneTimeLinkKind): Promise<void> {
  const k = kind ?? linkKindOf(page.url());
  const words = ONE_TIME_LINK_PAGE[k];
  await expect(page.getByRole("heading", { name: words.heading, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: words.button, exact: true }).click();
}

/** The body the app (or an API test) posts to `/auth/links/confirm` for an emailed link. */
export function confirmBody(url: string): {
  kind: OneTimeLinkKind;
  token: string;
  callbackURL: string;
} {
  const u = new URL(url);
  return {
    kind: linkKindOf(url),
    token: u.searchParams.get("token") ?? "",
    callbackURL: u.searchParams.get("callbackURL") ?? "",
  };
}
