/*
 * A coarse, readable name for a signed-in device ("Safari, iPhone"). The identity adapter hands over the
 * raw user agent as `device`; the list shows only the browser or app family and the system, never the
 * version, the build or any identifier. A value that is not a user agent (already a plain name) is kept;
 * an empty or unreadable one gives `null` so the caller shows its "Unknown device" string.
 */
const BROWSERS: readonly [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/(?:Chrome|CriOS)\//, "Chrome"],
  [/(?:Firefox|FxiOS)\//, "Firefox"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: readonly [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Macintosh|Mac OS X/, "Mac"],
  [/Windows/, "Windows"],
  [/CrOS/, "Chromebook"],
  [/Linux/, "Linux"],
];

export function coarseDeviceName(raw: string | null | undefined): string | null {
  const ua = raw?.trim();
  if (!ua) return null;
  // Not a user agent: a plain device name the app or the server already chose.
  if (!/[/()]/.test(ua)) return ua.slice(0, 40);
  const browser = BROWSERS.find(([re]) => re.test(ua))?.[1];
  const system = SYSTEMS.find(([re]) => re.test(ua))?.[1];
  if (browser && system) return `${browser}, ${system}`;
  return browser ?? system ?? null;
}
