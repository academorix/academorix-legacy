import { isPhoneBrowser } from "./app-promo.function";

/*
 * The Apps page (backlog X19): which desktop installer to put first, the card order and what the
 * desktop and front-desk cards offer. Pure rules, free of React and the build environment, so they
 * can be tested; the page (`components/dashboard/apps/apps-page.tsx`) reads the browser and the
 * desktop bridge and passes the answers in. Links come from `./landing` only: the console never
 * knows an installer or store URL.
 */

/** What the visitor's device is, for the desktop card. A tablet counts as a phone: no installer. */
export type DesktopPlatform = "mac" | "windows" | "linux" | "phone" | "unknown";

/** The installers the landing's download page offers (Linux comes later). */
export const DESKTOP_INSTALLERS = ["mac", "windows"] as const;
export type DesktopInstaller = (typeof DESKTOP_INSTALLERS)[number];

/** The parts of `navigator` the platform choice reads (`userAgentData` is Chromium only). */
export interface PlatformHints {
  userAgent: string;
  platform?: string;
  userAgentData?: { platform?: string; mobile?: boolean } | null;
  maxTouchPoints?: number;
}

function byName(name: string): DesktopPlatform | null {
  if (/Android|iPhone|iPad|iPod|^iOS$/i.test(name)) return "phone";
  if (/Mac/i.test(name)) return "mac";
  if (/Win/i.test(name)) return "windows";
  if (/CrOS|Chrome OS|ChromeOS/i.test(name)) return "unknown";
  if (/Linux|X11|Ubuntu|Fedora/i.test(name)) return "linux";
  return null;
}

/** A tablet's browser: an iPad (also iPadOS asking for the desktop site) or an Android tablet. */
function isTablet(nav: PlatformHints): boolean {
  const ua = nav.userAgent;
  if (/iPad/.test(ua) || nav.platform === "iPad") return true;
  if (/Android/.test(ua)) return true;
  // iPadOS 13+ sends a Mac user agent; only the touch points give it away.
  return /Mac/.test(nav.platform ?? ua) && (nav.maxTouchPoints ?? 0) > 1;
}

/**
 * The visitor's platform, from the most to the least reliable hint: User-Agent Client Hints
 * (`userAgentData`), then `navigator.platform`, then the user agent string.
 */
export function desktopPlatform(nav: PlatformHints): DesktopPlatform {
  if (nav.userAgentData?.mobile === true || isPhoneBrowser(nav) || isTablet(nav)) return "phone";
  for (const hint of [nav.userAgentData?.platform, nav.platform, nav.userAgent]) {
    const found = hint ? byName(hint) : null;
    if (found) return found;
  }
  return "unknown";
}

/** The download buttons: one primary for the visitor's own computer, the rest as links. */
export interface DesktopOffer {
  primary: DesktopInstaller | null;
  secondary: DesktopInstaller[];
}

export function desktopOffer(platform: DesktopPlatform): DesktopOffer {
  if (platform === "mac") return { primary: "mac", secondary: ["windows"] };
  if (platform === "windows") return { primary: "windows", secondary: ["mac"] };
  return { primary: null, secondary: [...DESKTOP_INSTALLERS] };
}

/** The desktop card: already in the app (say so, with the version), or the downloads. */
export type DesktopCardState =
  | { kind: "installed"; version: string }
  | { kind: "download"; offer: DesktopOffer; onPhone: boolean };

export function desktopCardState(input: {
  inDesktopApp: boolean;
  version: string;
  platform: DesktopPlatform;
}): DesktopCardState {
  if (input.inDesktopApp) return { kind: "installed", version: input.version };
  return {
    kind: "download",
    offer: desktopOffer(input.platform),
    onPhone: input.platform === "phone",
  };
}

export const APPS_CARDS = ["desktop", "mobile", "frontDesk", "everywhere"] as const;
export type AppsCard = (typeof APPS_CARDS)[number];

/** The bento's order. On a phone the phone app comes first: it is the one that device can get. */
export function appsCardOrder(platform: DesktopPlatform): AppsCard[] {
  if (platform !== "phone") return [...APPS_CARDS];
  return ["mobile", ...APPS_CARDS.filter((c) => c !== "mobile")];
}

/** The console pages the front-desk card links to. */
export const FRONT_DESK_PATHS = {
  checkIn: "/attendance/check-in",
  reception: "/front-desk",
  /** The check-in station (backlog 3D.7): a fullscreen window of its own in the desktop app. */
  station: "/front-desk/kiosk",
  schedule: "/schedule/calendar",
} as const;

/** The signed-in devices list lives on the sign-in and security page. */
export const SESSIONS_PATH = "/me/security";

export type FrontDeskAction =
  | "checkIn"
  | "reception"
  | "station"
  | "stationWindow"
  | "schedule"
  | "scheduleWindow";

/**
 * What the front-desk card offers: the pages that are on in this academy (`enabled`, the module
 * gate) and, inside a desktop app that opens windows of its own (`ownWindows`, the Tauri shell),
 * the schedule in a window of its own instead of the page. The Electron app has no second window,
 * so there the schedule is the page. The check-in station is a browser page for now: neither
 * desktop app offers it.
 */
export function frontDeskActions(input: {
  inDesktopApp: boolean;
  ownWindows: boolean;
  enabled: (path: string) => boolean;
}): FrontDeskAction[] {
  const out: FrontDeskAction[] = [];
  if (input.enabled(FRONT_DESK_PATHS.checkIn)) out.push("checkIn");
  if (input.enabled(FRONT_DESK_PATHS.reception)) out.push("reception");
  // The desktop app does not offer the station until its shell confines it (the station ships
  // browser-only for launch; DESKTOP-SHELL-REQUEST-STATION.md).
  if (input.enabled(FRONT_DESK_PATHS.station) && !input.inDesktopApp) out.push("station");
  if (input.enabled(FRONT_DESK_PATHS.schedule))
    out.push(input.inDesktopApp && input.ownWindows ? "scheduleWindow" : "schedule");
  return out;
}

/**
 * Click targets for the catalogued `click` event (`target` + `area: "apps_page"`): fixed ids,
 * never a person, an academy or a URL. Same `get_apps.*` family as the help panel's links.
 */
export const APPS_PAGE_CTA = {
  desktopMac: "get_apps.desktop_mac",
  desktopWindows: "get_apps.desktop_windows",
  ios: "get_apps.ios",
  android: "get_apps.android",
  checkIn: "get_apps.check_in",
  reception: "get_apps.reception",
  station: "get_apps.station",
  stationWindow: "get_apps.station_window",
  schedule: "get_apps.schedule",
  scheduleWindow: "get_apps.schedule_window",
  sessions: "get_apps.sessions",
} as const;
export type AppsPageCta = (typeof APPS_PAGE_CTA)[keyof typeof APPS_PAGE_CTA];
export const APPS_PAGE_AREA = "apps_page";
