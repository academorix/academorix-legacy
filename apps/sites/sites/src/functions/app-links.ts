import type { PublicSiteApp } from "@academorix/domain";
import type { Metadata } from "next";

/*
 * Where the site's app pieces point (canvas SiteGetApp, SiteAppBanner, SiteAppDone, EditorApp).
 * The app is `PublicSiteDocument.app` (marketing's `sitePromotedApp`): the academy's own store app
 * once it is live in both stores, else the Academorix app with the academy chosen.
 *
 *   store badges  the app's own listing: `apps.apple.com/app/id<id>`, Google Play by package (the
 *                 Academorix app's Play link carries `academy=<slug>` as its install referrer)
 *   smart link    own app: the site's own `/app` page; the Academorix app:
 *                 `academorix.com/app?academy=<slug>` (the landing's `/app` picks the store by
 *                 device and the app opens with the academy chosen); staging uses academorix.online
 *
 * Pure and dependency-free (type-only imports): scripts/__tests__/site-v2.test.mjs loads this file directly.
 */

/** The landing's origin for this deployment (staging lives on academorix.online). */
export const landingOrigin = (appEnv: string | null | undefined): string =>
  String(appEnv ?? "")
    .trim()
    .toLowerCase() === "staging"
    ? "https://academorix.online"
    : "https://academorix.com";

/**
 * "How academies are verified": the landing's explainer behind the Verified academy panel on the
 * Coaches page (board VerifiedMarksPublic). The landing build owns the page; this is the one place
 * its path is written, on the landing host of this deployment (`landingOrigin`).
 */
export const HOW_VERIFIED_PATH = "/how-academies-are-verified";
export const howVerifiedLink = (landing: string): string => `${landing}${HOW_VERIFIED_PATH}`;

/** The App Store listing of an app by its numeric id, or null for an id that isn't one. */
export const appStoreUrl = (id: string): string | null =>
  /^\d{6,12}$/.test(id) ? `https://apps.apple.com/app/id${id}` : null;

/** The Google Play listing of a package; `academy` rides as the install referrer. */
export function playUrl(pkg: string, academy: string | null): string | null {
  if (!/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/i.test(pkg)) return null;
  const q = new URLSearchParams({ id: pkg });
  if (academy) q.set("referrer", `academy=${academy}`);
  return `https://play.google.com/store/apps/details?${q}`;
}

/**
 * The one link a family opens or scans: the site's own `/app` page for the academy's own app, the
 * landing's `/app?academy=<slug>` for the Academorix app. `site` is the site's origin.
 */
export function appLink(app: PublicSiteApp, site: string | null | undefined, landing: string) {
  if (app.which === "academorix" && app.academy)
    return `${landing}/app?academy=${encodeURIComponent(app.academy)}`;
  return site ? `${site}/app` : `${landing}/app`;
}

/** A link as the boards print it under a QR code: no scheme ("academorix.com/app?academy=dunes"). */
export const printedLink = (href: string): string => href.replace(/^https?:\/\//, "");

/** `apple-itunes-app` for the academy's own store app while the phones banner is on. */
export function appleBanner(
  app: PublicSiteApp | null | undefined,
  url: string,
): Pick<Metadata, "itunes"> {
  if (!app || app.which !== "own" || app.phones === false || !/^\d{6,12}$/.test(app.appStoreId))
    return {};
  return { itunes: { appId: app.appStoreId, appArgument: url } };
}
