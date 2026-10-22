import { DEFAULT_APP_ICON, isAppIconVariant, type AppIconVariant } from "@academorix/domain";

import type { SyncKV } from "./theme-store";

/*
 * Alternate app icons (spec 057 §3.4, ADR 0002). This is the only module that may import the
 * native icon library (`app-icon.test.ts` enforces it). Pure logic, so it runs under vitest:
 * callers pass the device store (`secureKV`).
 *
 * The device keeps the applied variant (`academorix.appIcon.applied`) so "the academy changed
 * its default" can be told apart from "the member chose", and the variants whose academy offer
 * was dismissed, so the same offer never shows twice.
 */

export const APPLIED_KEY = "academorix.appIcon.applied";
export const DISMISSED_KEY = "academorix.appIcon.dismissed";

/** What the screens need from the native library. */
export interface AppIconNative {
  supported: boolean;
  /** Switch to `variant`; `default` restores the primary icon. */
  set(variant: AppIconVariant): Promise<void>;
}

// INTEGRATION(057 V.2): `expo-alternate-app-icons` 8.x is not installed until the SDK 57 spike
// passes; wire `supportsAlternateIcons` / `setAlternateAppIcon` / `resetAppIcon` here. Until
// then the platform reports "unsupported", which hides the picker and the offer (brief §3.4).
export const appIconNative: AppIconNative = {
  supported: false,
  set: async () => undefined,
};

/** The variant on the home screen now (the primary icon until the member switched). */
export function readAppliedIcon(kv: SyncKV): AppIconVariant {
  const v = kv.getItem(APPLIED_KEY);
  return isAppIconVariant(v) ? v : DEFAULT_APP_ICON;
}

export function readDismissedOffers(kv: SyncKV): AppIconVariant[] {
  try {
    const list: unknown = JSON.parse(kv.getItem(DISMISSED_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter(isAppIconVariant) : [];
  } catch {
    return [];
  }
}

export function dismissAppIconOffer(kv: SyncKV, variant: AppIconVariant): void {
  const list = readDismissedOffers(kv);
  if (!list.includes(variant)) kv.setItem(DISMISSED_KEY, JSON.stringify([...list, variant]));
}

/** Switch the icon after a member's tap, then remember it. */
export async function applyAppIcon(
  kv: SyncKV,
  variant: AppIconVariant,
  native: AppIconNative = appIconNative,
): Promise<void> {
  if (!native.supported) return;
  await native.set(variant);
  kv.setItem(APPLIED_KEY, variant);
}

/** The parts of the effective `appearance.appIcon` entry this logic reads. */
export interface AppIconEntry {
  value: unknown;
  /** "user" when the member's own choice is the effective value. */
  source: string;
}

/**
 * The academy icon to offer in the sheet, or null. Offered only when the academy's value is the
 * effective one (no member override, or the academy locked it), it differs from the icon on the
 * home screen, and its offer was not dismissed before. Never applied without a tap.
 */
export function appIconOffer(
  entry: AppIconEntry | undefined,
  applied: AppIconVariant,
  dismissed: readonly AppIconVariant[],
  supported: boolean,
): AppIconVariant | null {
  if (!supported || !entry || entry.source === "user") return null;
  if (!isAppIconVariant(entry.value)) return null;
  if (entry.value === applied || dismissed.includes(entry.value)) return null;
  return entry.value;
}
