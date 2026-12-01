// What a session's user agent says, in the words the Devices page shows (browser, system, kind).
// The sign-in host's own sessions carry the literal "academorix-custom-host" (the exchange is made by
// the Worker, which cannot pass the browser's string): those read "Unknown".

export interface Device {
  kind: "desktop" | "phone" | "tablet";
  browser: string;
  os: string;
}

export function deviceOf(userAgent: string | null | undefined): Device {
  const ua = userAgent ?? "";
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux/.test(ua)
              ? "Linux"
              : "Unknown";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /Firefox\/|FxiOS/.test(ua)
        ? "Firefox"
        : /Chrome\/|CriOS/.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Unknown";
  const kind = /iPad|Tablet|Android(?!.*Mobile)/.test(ua)
    ? "tablet"
    : /Mobile|iPhone|Android/.test(ua)
      ? "phone"
      : "desktop";
  return { kind, browser, os };
}
