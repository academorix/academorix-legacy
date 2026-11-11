/*
 * "Get the apps" (owner decision 2026-11-11): the console keeps inviting people to the phone
 * app (the stores) and the desktop app (a direct download from our own site). The links are in
 * `./landing` (`phoneAppUrl`, `desktopDownloadUrl`); this file is the rules, free of the build
 * environment so they can be tested.
 */

export const PHONE_PLATFORMS = ["ios", "android"] as const;
export type PhonePlatform = (typeof PHONE_PLATFORMS)[number];

/**
 * The coarse label the server gives a sign-in from the native app
 * (services/platform/identity/sign-in-alert.ts). A desktop-app sign-in goes through the system
 * browser, so it reads as that browser and cannot be told apart here.
 */
export const APP_SIGN_IN = "Academorix app";

/** Whether any of the member's recent sign-ins came from the native app. */
export function signedInOnApp(items: readonly { browser: string | null }[]): boolean {
  return items.some((i) => i.browser === APP_SIGN_IN);
}

/** A phone's browser (not a tablet, not a computer): the place the native app does better. */
export function isPhoneBrowser(nav: { userAgent: string } = navigator): boolean {
  const ua = nav.userAgent;
  return /iPhone|iPod/.test(ua) || (/Android/.test(ua) && /Mobile/.test(ua));
}

/** The store a phone goes to. */
export function phonePlatform(nav: { userAgent: string } = navigator): PhonePlatform {
  return /Android/.test(nav.userAgent) ? "android" : "ios";
}

// --- the phone banner: dismissed, it stays away for 30 days on this browser -------------------

export const APP_BANNER_SNOOZE_MS = 30 * 86_400_000;
const BANNER_KEY = "academorix.console.appBanner.dismissedAt";

export function appBannerDue(dismissedAt: number | null, now: number): boolean {
  return dismissedAt === null || now - dismissedAt >= APP_BANNER_SNOOZE_MS;
}

/** When this browser last dismissed the banner; `undefined` when storage is blocked (never show). */
export function readAppBannerDismissal(): number | null | undefined {
  try {
    const raw = localStorage.getItem(BANNER_KEY);
    const at = raw === null ? null : Number(raw);
    return at !== null && Number.isFinite(at) ? at : null;
  } catch {
    return undefined;
  }
}

export function dismissAppBanner(now = Date.now()): void {
  try {
    localStorage.setItem(BANNER_KEY, String(now));
  } catch {
    /* storage blocked: the banner was never shown */
  }
}
