/*
 * The app's own User-Agent for its sign-in and account calls (F15). The server keeps the request's user
 * agent on the new session and reads a coarse label from it (`deviceLabel`, `services/platform/identity/accounts`:
 * "Academorix/" marks the phone app); the session list shows it as "Academorix app on iPhone 15" instead of
 * "Unknown device". The device's product model only (`Device.modelName`), never the name the owner gave
 * the phone ("Sara's iPhone") and never an identifier. Pure: `src/functions/live.function.ts` reads the device and passes the
 * parts in.
 */

export interface AppUserAgentParts {
  /** The store version of the app (`Application.nativeApplicationVersion`). */
  appVersion?: string | null;
  /** The product model ("iPhone 15", "Pixel 8"). */
  modelName?: string | null;
  /** "iOS" or "Android" (`Device.osName`, else `Platform.OS`). */
  osName?: string | null;
  osVersion?: string | number | null;
}

/** Keeps letters, digits, spaces and a few joiners, so nothing can break the header or hold an id. */
const clean = (value: string | number | null | undefined, max: number): string =>
  String(value ?? "")
    .replace(/[^\p{L}\p{N} ._+-]/gu, "")
    .trim()
    .slice(0, max);

/** `Academorix/1.4.0 (iPhone 15; iOS 17.4)`; parts that are missing are left out. */
export function appUserAgent(parts: AppUserAgentParts): string {
  const version = clean(parts.appVersion, 16);
  const model = clean(parts.modelName, 30);
  const os = [clean(parts.osName, 12), clean(parts.osVersion, 12)].filter(Boolean).join(" ");
  const inside = [model, os].filter(Boolean).join("; ");
  return `Academorix/${version || "0"}${inside ? ` (${inside})` : ""}`;
}

/**
 * Wraps a fetch so every request it sends carries `user-agent`, unless the caller already set one.
 * The identity client takes it as its `fetch` (the one place the sign-in and session calls go through).
 */
export function withUserAgent(base: typeof fetch, userAgent: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    if (!headers.has("user-agent")) headers.set("user-agent", userAgent);
    return base(input, { ...init, headers });
  };
}
