/*
 * ACA-2770: the pure parts of the trusted-device list on Sign-in and security (routes/me-security.tsx,
 * board Account): the row's icon, its words, the order, and which empty line the card shows.
 */

/** The fields of a trusted device the list reads (`@academorix/api` `TrustedDevice`). */
export interface TrustedDeviceRow {
  client: "web" | "app";
  browser: string;
  os: string | null;
  current: boolean;
}

/** A phone for the app and for iOS or Android browsers, else a computer. */
export function trustedDeviceKind(
  d: Pick<TrustedDeviceRow, "client" | "os">,
): "mobile" | "desktop" {
  return d.client === "app" || d.os === "iOS" || d.os === "Android" ? "mobile" : "desktop";
}

/** "{browser} on {os}" when the system is known, else the browser alone. */
export function trustedDeviceWords(
  d: Pick<TrustedDeviceRow, "browser" | "os">,
): { key: "auth.security.deviceName"; browser: string; os: string } | { browser: string } {
  return d.os
    ? { key: "auth.security.deviceName", browser: d.browser, os: d.os }
    : { browser: d.browser };
}

/** This device first; the rest as the server sends them (newest trusted first). */
export function trustedDevicesInOrder<T extends Pick<TrustedDeviceRow, "current">>(
  devices: readonly T[],
): T[] {
  return [...devices].sort((a, b) => Number(b.current) - Number(a.current));
}

/** The card's line with no device: how to add one, or that the policy offers none. */
export function trustedDevicesEmptyKey(
  offerDays: number,
): "auth.security.trusted.empty" | "auth.security.trusted.none" {
  return offerDays > 0 ? "auth.security.trusted.empty" : "auth.security.trusted.none";
}
