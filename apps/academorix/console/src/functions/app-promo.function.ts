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
 * (services/id/identity/src/modules/sign_in/services/sign-in-alert.service.ts). A desktop-app sign-in goes through the system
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

// --- "Open in the app": a computer's browser, for someone who uses the desktop app -------------

/**
 * The label the server gives a sign-in from the desktop app (its own user-agent token;
 * services/id/identity/src/modules/sign_in/services/sign-in-alert.service.ts). It is how the console knows the person uses
 * that app: from the server's sign-in history, never from this browser.
 */
export const DESKTOP_APP_SIGN_IN = "Academorix desktop app";

/** Whether any of the member's recent sign-ins came from the desktop app. */
export function usesDesktopApp(items: readonly { browser: string | null }[]): boolean {
  return items.some((i) => i.browser === DESKTOP_APP_SIGN_IN);
}

/** The computer this browser runs on, when the desktop app exists for it; null otherwise. */
export function desktopOs(nav: { userAgent: string } = navigator): "Mac" | "Windows" | null {
  const ua = nav.userAgent;
  if (/iPhone|iPad|iPod|Android/.test(ua)) return null;
  if (/Macintosh|Mac OS X/.test(ua)) return "Mac";
  return /Windows/.test(ua) ? "Windows" : null;
}

/**
 * The desktop app's URL scheme for a build's environment. The staging app has its own
 * (`academorix-staging`, `src-tauri/tauri.staging.conf.json`), so with both apps installed a
 * link from the staging console opens the staging app and never the production one, and each
 * app ignores the other's links (`src-tauri/src/links.rs`).
 */
export function appScheme(
  env: string = (import.meta.env?.VITE_APP_ENV as string | undefined) ?? "development",
): "academorix" | "academorix-staging" {
  return env === "staging" ? "academorix-staging" : "academorix";
}

/** The link that opens `path` (a console route with its query) in this environment's desktop app. */
export function appDeepLink(path: string, scheme: string = appScheme()): string {
  const safe = path.startsWith("/") && !path.startsWith("//") ? path : "/";
  return `${scheme}://${safe}`;
}

/** Marks a page the desktop app sent the person to in the browser (a payment, a provider). */
export const FROM_DESKTOP = ["from", "desktop"] as const;

/** `search` without the from-the-desktop mark (what the app is asked to open). */
export function withoutFromDesktop(search: string): string {
  const params = new URLSearchParams(search);
  if (params.get(FROM_DESKTOP[0]) === FROM_DESKTOP[1]) params.delete(FROM_DESKTOP[0]);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

export const cameFromDesktop = (search: string): boolean =>
  new URLSearchParams(search).get(FROM_DESKTOP[0]) === FROM_DESKTOP[1];

/*
 * "Always open links in the app" is the person's choice, kept with them (`ui.dismissals`, the
 * per-member list every device shares). That list only grows, so the choice is a pair of
 * counters: each "on" adds `open-in-app.on.<n>`, each "off" adds `open-in-app.off.<n>`, and it
 * is on while there are more ons than offs.
 */
export const OPEN_IN_APP_BAR = "open-in-app.bar";
const TOGGLES = 9;
const count = (has: (id: string) => boolean, kind: "on" | "off"): number => {
  let n = 0;
  while (n < TOGGLES && has(`open-in-app.${kind}.${n + 1}`)) n++;
  return n;
};

export function alwaysOpenInApp(has: (id: string) => boolean): boolean {
  return count(has, "on") > count(has, "off");
}

/** The id to add to turn the choice on or off; null when it is already so (or used up). */
export function alwaysOpenInAppToggle(has: (id: string) => boolean, on: boolean): string | null {
  if (alwaysOpenInApp(has) === on) return null;
  const n = count(has, on ? "on" : "off") + 1;
  return n > TOGGLES ? null : `open-in-app.${on ? "on" : "off"}.${n}`;
}

/**
 * The handoff page shows once per tab, for a link that arrived from outside the console (an
 * email, a chat), to someone who uses the desktop app and asked for links to open there.
 */
export function handoffDue(o: {
  always: boolean;
  usesApp: boolean;
  os: "Mac" | "Windows" | null;
  /** The page was opened by a link from somewhere else, not by moving around the console. */
  arrived: boolean;
  shownThisTab: boolean;
  fromDesktop: boolean;
}): boolean {
  return o.always && o.usesApp && o.os !== null && o.arrived && !o.shownThisTab && !o.fromDesktop;
}

/**
 * The "On your computer" row (ACA-2627): only where a production installer is public and the
 * person is not already in the desktop app. Before the first release it would only lead to a page
 * that says "Coming soon".
 */
export function desktopRowShown(o: {
  inDesktopApp: boolean;
  installerPublished: boolean;
}): boolean {
  return o.installerPublished && !o.inDesktopApp;
}
