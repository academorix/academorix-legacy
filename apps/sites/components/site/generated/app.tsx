import type { GeneratedPage } from "./types";

/*
 * The family app page (`/app`; canvas SiteGetApp, SiteAppBanner, SiteAppDone). Decided: one
 * Academorix app, found by the academy's name. Not built: the repo has no public App Store or
 * Google Play address as a constant (apps/web reads them from `NEXT_PUBLIC_APP_STORE_URL` /
 * `NEXT_PUBLIC_PLAY_STORE_URL`, unset until each listing is live), and a store address is never
 * guessed. Until the addresses exist as public constants, `/app` matches nothing (a 404).
 */
export const appPage: GeneratedPage = {
  kind: "app",
  matches: () => false,
  needsLive: false,
  render: () => null,
  metadata: () => null,
};
