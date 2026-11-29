import type { EffectiveSettingEntry, SettingFormMeta } from "@academorix/api";

/* Kept free of runtime imports so scripts/__tests__/settings-override.test.mjs can load it directly. */

type ScopeKind = "platform" | "tenant" | "node" | "user";

/**
 * The Override switch (row 20.25): offered at a lower scope (a node, Me) on an editable, unlocked
 * setting. `on` = a value is stored at this scope; `off` = the value is inherited (held
 * read-only until the person switches Override on); `none` = no switch (top scopes, secrets,
 * custom pages, locked or read-only entries edit as before).
 */
export function overrideMode(
  entry: Pick<EffectiveSettingEntry, "source" | "overridden" | "locked" | "clamped" | "editable">,
  kind: ScopeKind,
  meta: Pick<SettingFormMeta, "sensitivity" | "customPage">,
): "on" | "off" | "none" {
  if (kind !== "node" && kind !== "user") return "none";
  if (!entry.editable || entry.locked !== null) return "none";
  if (meta.sensitivity === "secret" || meta.customPage) return "none";
  return entry.overridden ? "on" : "off";
}
