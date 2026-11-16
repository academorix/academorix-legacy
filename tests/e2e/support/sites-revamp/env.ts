import type { Page } from "@playwright/test";

/*
 * Where the revamp journeys look (local stack only; nothing here is a secret).
 *
 *   E2E_SITES_ELITE   Elite's public site     default http://elite.localhost:3160
 *   E2E_SITES_DUNES   Dunes' public site      default http://dunes.localhost:3160
 *   E2E_SITES_ACE     Ace's public site       default http://ace.localhost:3160
 *   E2E_EDIT_ACADEMY  the academy the editor journeys publish to
 *                     default "Ace Tennis Club" (Elite's published site is the stand-in's sample
 *                     until the dev seed has published one; publishing from a test would shadow it)
 */
const trimSlash = (s: string): string => s.replace(/\/+$/, "");

export const ELITE_SITE = trimSlash(process.env.E2E_SITES_ELITE ?? "http://elite.localhost:3160");
export const DUNES_SITE = trimSlash(process.env.E2E_SITES_DUNES ?? "http://dunes.localhost:3160");
export const ACE_SITE = trimSlash(process.env.E2E_SITES_ACE ?? "http://ace.localhost:3160");

export const EDIT_ACADEMY = process.env.E2E_EDIT_ACADEMY ?? "Ace Tennis Club";
export const EDIT_SITE = EDIT_ACADEMY === "Elite Sports Academy" ? ELITE_SITE : ACE_SITE;

/**
 * The academy the editor's preview journey uses. The local console frames its preview from
 * VITE_SITES_PREVIEW_ORIGIN (elite.localhost:3160), and a preview handle only answers on its own
 * academy's host, so another academy's preview is a 404 locally: this one stays Elite. Its draft
 * languages are put back as the test found them; nothing is published.
 */
export const PREVIEW_ACADEMY = process.env.E2E_PREVIEW_ACADEMY ?? "Elite Sports Academy";

/** Horizontal page scroll in px (0 means none). */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/** Keep a journey on the site: any request to another origin is refused, never followed. */
export async function refuseOutside(page: Page, ...origins: string[]): Promise<string[]> {
  const refused: string[] = [];
  await page.route("**/*", (route) => {
    const origin = new URL(route.request().url()).origin;
    if (origins.includes(origin) || origin.startsWith("data:")) return route.fallback();
    refused.push(route.request().url());
    return route.abort();
  });
  return refused;
}
