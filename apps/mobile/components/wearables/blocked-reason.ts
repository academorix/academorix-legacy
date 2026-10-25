import type { AcademorixMessageKey } from "@/lib/message";

type T = (key: AcademorixMessageKey, values?: Record<string, string>) => string;

/**
 * The server answers `blockedReason` in English (`checkCanConnect`, wearables/connect.ts);
 * map its known reasons to translated copy and pass anything else through.
 * shortcut: matches the English wording; replace with a reason code from the API when it changes.
 */
export function blockedReasonText(t: T, reason: string): string {
  if (reason.endsWith("needs an active team enrollment")) return t("mobile.wearables.footbar.blocked.noTeam");
  const sports = /is only available to (.+) athletes$/.exec(reason)?.[1];
  if (sports) return t("mobile.wearables.footbar.blocked.sport", { sports });
  if (reason.startsWith("Ask a parent or guardian")) return t("mobile.wearables.footbar.blocked.parent");
  return reason;
}
