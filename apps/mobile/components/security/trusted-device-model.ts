/*
 * ACA-2770: the pure parts of the phone's trusted-device list (trusted-device-list.tsx): the row's
 * icon, its dates, the order, and which empty line the section shows.
 */

/** The fields of a trusted device the list reads (`@academorix/api` `TrustedDevice`). */
export interface TrustedDeviceFields {
  client: "web" | "app";
  os: string | null;
  current: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
}

/** A phone for the app and for iOS or Android browsers, else a computer. */
export function trustedDeviceKind(
  d: Pick<TrustedDeviceFields, "client" | "os">,
): "mobile" | "desktop" {
  return d.client === "app" || d.os === "iOS" || d.os === "Android" ? "mobile" : "desktop";
}

/** The three dates a row says: added, last used (none yet: null), until. */
export function trustedDeviceMeta(
  d: Pick<TrustedDeviceFields, "createdAt" | "lastUsedAt" | "expiresAt">,
): { added: string; lastUsed: string | null; until: string } {
  return { added: d.createdAt, lastUsed: d.lastUsedAt, until: d.expiresAt };
}

/** This phone first; the rest as the server sends them (newest trusted first). */
export function trustedDevicesInOrder<T extends Pick<TrustedDeviceFields, "current">>(
  devices: readonly T[],
): T[] {
  return [...devices].sort((a, b) => Number(b.current) - Number(a.current));
}

/** The section's line with no device: how to add one, or that the policy offers none. */
export function trustedDevicesEmptyKey(
  offerDays: number,
): "auth.security.trusted.empty" | "auth.security.trusted.none" {
  return offerDays > 0 ? "auth.security.trusted.empty" : "auth.security.trusted.none";
}
