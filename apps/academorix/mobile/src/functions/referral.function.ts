import { normalizeReferralCode } from "@academorix/domain";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { siteUrl } from "./site-url.function";

/*
 * Family referrals on the device (row 15.25). A family shares `<site>/join/<academy>?ref=<code>`;
 * the app that opens it keeps the code (device-level, before sign-in or sign-up) until the
 * family sends its first place request, which carries it. The code is not personal data and the
 * server drops one it can't use.
 */

const KEY = "academorix.referral.pending";
/** A friend's invite is kept for a month; after that the family starts fresh. */
export const PENDING_REFERRAL_TTL_MS = 30 * 24 * 60 * 60_000;

/** The link a family shares: the academy's join address with their code. */
export function referralLink(slug: string, code: string): string | null {
  return siteUrl(`/join/${encodeURIComponent(slug)}?ref=${encodeURIComponent(code)}`);
}

/** A stored `{ code, at }` → the code while still fresh, else null. */
export function pendingCodeOf(raw: string | null, now: number): string | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { code?: unknown; at?: unknown };
    if (typeof v.at !== "number" || now - v.at > PENDING_REFERRAL_TTL_MS || now < v.at) return null;
    return normalizeReferralCode(typeof v.code === "string" ? v.code : null);
  } catch {
    return null;
  }
}

export async function savePendingReferral(code: string | null | undefined): Promise<void> {
  const c = normalizeReferralCode(code);
  if (!c) return;
  await AsyncStorage.setItem(KEY, JSON.stringify({ code: c, at: Date.now() })).catch(
    () => undefined,
  );
}

export async function readPendingReferral(): Promise<string | null> {
  return pendingCodeOf(await AsyncStorage.getItem(KEY).catch(() => null), Date.now());
}

export const clearPendingReferral = () => AsyncStorage.removeItem(KEY).catch(() => undefined);
