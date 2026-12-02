import type { SettingFormMeta } from "@academorix/api";

/* Kept free of runtime imports so scripts/__tests__/member-defaults.test.mjs can load it directly. */

/**
 * Settings → Member defaults (spec 057 V.29): every member key the academy may also write —
 * its value is the default each member inherits, and `lockable` keys can be locked for them.
 * Operator-only, secret and custom-page keys stay on their own pages. One group per page, keys
 * in their declared group / order.
 */
export function memberDefaultGroups(
  form: Readonly<Record<string, SettingFormMeta>>,
): { page: string; keys: SettingFormMeta[] }[] {
  const pages = new Map<string, SettingFormMeta[]>();
  for (const m of Object.values(form)) {
    const scopes = m.scopes as readonly string[];
    if (!scopes.includes("tenant") || !scopes.includes("user")) continue;
    if (m.operatorOnly || m.customPage || m.sensitivity === "secret") continue;
    pages.set(m.page, [...(pages.get(m.page) ?? []), m]);
  }
  return [...pages].map(([page, keys]) => ({
    page,
    keys: keys.sort((a, b) => a.group.localeCompare(b.group) || a.order - b.order),
  }));
}
