/*
 * A coarse, version-free browser / OS label for a user agent ("Chrome", "macOS") — what the
 * sign-in email and the signed-in devices list show (CON-029). Never the raw user agent.
 */

const BROWSERS: [RegExp, string][] = [
  [/Expo|okhttp|CFNetwork|Academorix\//i, "Academorix app"],
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad|iPod|iOS|CFNetwork/, "iOS"],
  [/Android/, "Android"],
  [/CrOS/, "ChromeOS"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh|Darwin/, "macOS"],
  [/Linux/, "Linux"],
];

export interface DeviceLabel {
  browser: string | null;
  os: string | null;
}

export function deviceLabel(userAgent: string | null | undefined): DeviceLabel {
  const ua = userAgent ?? "";
  return {
    browser: BROWSERS.find(([re]) => re.test(ua))?.[1] ?? null,
    os: SYSTEMS.find(([re]) => re.test(ua))?.[1] ?? null,
  };
}

/** "Chrome · macOS" (product names, the same in every language); null when unrecognised. */
export function deviceText(userAgent: string | null | undefined): string | null {
  const d = deviceLabel(userAgent);
  return [d.browser, d.os].filter(Boolean).join(" · ") || null;
}
