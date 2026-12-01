/*
 * A readable device for a signed-in session (backlog D7). The sessions endpoint returns the
 * browser's user agent string and nothing else about where it is: the server stores IPs only as
 * salted hashes and the endpoint returns no place, so this only names the browser and system.
 */

export type DeviceKind = "desktop" | "mobile" | "tablet" | "unknown";

export interface ParsedDevice {
  /** "Chrome", "Safari" … or null when the string says nothing recognisable. */
  browser: string | null;
  /** "macOS", "Windows", "iOS" … */
  os: string | null;
  kind: DeviceKind;
}

const BROWSERS: readonly [RegExp, string][] = [
  // The desktop app's own session (its webview's user agent ends in `AcademorixDesktop/<version>`,
  // `src-tauri/src/shell.rs`): before every browser, because its webview is not one. The same
  // words as the server's sign-in history (`services/platform/identity/accounts/src/modules/sign_in/services/sign-in-alert.service.ts`).
  [/\bAcademorixDesktop\//, "Academorix desktop app"],
  [/\b(Edg|EdgA|EdgiOS)\//, "Edge"],
  [/\b(OPR|Opera)\//, "Opera"],
  [/\b(SamsungBrowser)\//, "Samsung Internet"],
  [/\b(Firefox|FxiOS)\//, "Firefox"],
  [/\b(Chrome|CriOS|Chromium)\//, "Chrome"],
  [/\bSafari\//, "Safari"],
];

const SYSTEMS: readonly [RegExp, string][] = [
  [/\b(iPhone|iPad|iPod)\b/, "iOS"],
  [/\bAndroid\b/, "Android"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bWindows\b/, "Windows"],
  [/\b(Macintosh|Mac OS X)\b/, "macOS"],
  [/\bLinux\b/, "Linux"],
];

export function parseUserAgent(ua: string | null | undefined): ParsedDevice {
  const s = (ua ?? "").trim();
  if (!s) return { browser: null, os: null, kind: "unknown" };
  const browser = BROWSERS.find(([re]) => re.test(s))?.[1] ?? null;
  const os = SYSTEMS.find(([re]) => re.test(s))?.[1] ?? null;
  const tablet = /\biPad\b/.test(s) || (/\bAndroid\b/.test(s) && !/\bMobile\b/.test(s));
  const mobile = /\b(iPhone|iPod)\b/.test(s) || (/\bAndroid\b/.test(s) && /\bMobile\b/.test(s));
  const kind: DeviceKind = tablet
    ? "tablet"
    : mobile
      ? "mobile"
      : os
        ? "desktop"
        : browser
          ? "desktop"
          : "unknown";
  return { browser, os, kind };
}

/** "Chrome on macOS", or whichever half is known; null when neither is. */
export function deviceName(
  d: ParsedDevice,
  join: (browser: string, os: string) => string,
): string | null {
  if (d.browser && d.os) return join(d.browser, d.os);
  return d.browser ?? d.os;
}

const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86_400_000],
  ["month", 30 * 86_400_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "5 minutes ago", "yesterday" … in the given locale; "now" under a minute. */
export function relativeTime(iso: string, locale: string, now = Date.now()): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const diff = at - now;
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return fmt.format(Math.round(diff / ms), unit);
  }
  return fmt.format(0, "minute");
}
