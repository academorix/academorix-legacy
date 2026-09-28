import type { Tier } from "@academorix/domain";
import * as SecureStore from "expo-secure-store";

/**
 * The last card tier this device showed per enrollment, so the "evolved" moment plays once
 * when a new assessment raises the tier. Not sensitive (a tier name); cleared with the app.
 */
const key = (enrollmentId: string) =>
  `academorix.cardTier.${enrollmentId.replace(/[^\w.-]/g, "_")}`;

export function seenTier(enrollmentId: string): Tier | null {
  try {
    const v = SecureStore.getItem(key(enrollmentId));
    return v === "bronze" || v === "silver" || v === "gold" || v === "diamond" ? v : null;
  } catch {
    return null;
  }
}

export function rememberTier(enrollmentId: string, tier: Tier | null): void {
  if (!tier) return;
  void SecureStore.setItemAsync(key(enrollmentId), tier).catch(() => undefined);
}
