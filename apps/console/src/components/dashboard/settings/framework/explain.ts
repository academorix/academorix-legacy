import type { SettingFormMeta } from "@academorix/api";

/*
 * "Explain this setting" (R1-26): the pure half. Which words name each level a setting can be set
 * at, and which sentence answers "can I change this, and if not, why not".
 */

/** Where a setting can be set, in the order a value flows down. */
export const LEVEL_KEY = {
  platform: "settings.fw.scope.platform",
  tenant: "settings.fw.scope.academy",
  node: "settings.fw.info.levelBranch",
  user: "settings.fw.scope.me",
} as const;

export interface SettingExplain {
  /** Where the value in force comes from, in words ("Academy", "Dubai Marina", "Default"). */
  source: string;
  /** The server says the caller may change it. */
  editable: boolean;
  /** Locked from above: the level that locked it, in words. */
  lockedBy: string | null;
  /** The server says the academy's plan does not include it (`entry.planBlocked`). */
  planBlocked: boolean;
}

/** The sentence that answers "can I change this, and if not, why not". */
export function changeKey(
  meta: Pick<SettingFormMeta, "operatorOnly">,
  explain: SettingExplain,
):
  | "settings.fw.info.youCan"
  | "settings.fw.info.locked"
  | "settings.fw.info.operatorOnly"
  | "settings.fw.info.planGate"
  | "settings.fw.info.noAccess" {
  if (explain.editable) return "settings.fw.info.youCan";
  if (explain.lockedBy) return "settings.fw.info.locked";
  if (meta.operatorOnly) return "settings.fw.info.operatorOnly";
  if (explain.planBlocked) return "settings.fw.info.planGate";
  return "settings.fw.info.noAccess";
}
