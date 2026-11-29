/* Kept free of runtime imports so scripts/__tests__/settings-module-gate.test.mjs can load it directly. */

/*
 * Settings of a module that is switched off for this academy are not offered: not on a page and
 * not in the settings search (review 2026-11-12, F2). The list is by key prefix → module.
 *
 * The one exception is what an owner prepares BEFORE a Platform Operator can switch the module
 * on: the community's moderation contact (decisions.md "What must be true before the flag is
 * turned on", item 2). It stays reachable while the community is off, next to the readiness card.
 */
const MODULE_SETTING_PREFIXES: readonly (readonly [prefix: string, module: "community"])[] = [
  ["community.", "community"],
];

/** Keys still offered while their module is off (the owner fills them in first). */
export const PREPARE_FIRST_KEYS: readonly string[] = ["community.moderationContact"];

/** Whether the console offers this settings key, given which modules are on. */
export function settingOffered(key: string, moduleOn: (module: "community") => boolean): boolean {
  if (PREPARE_FIRST_KEYS.includes(key)) return true;
  for (const [prefix, module] of MODULE_SETTING_PREFIXES)
    if (key.startsWith(prefix) && !moduleOn(module)) return false;
  return true;
}

/*
 * Permissions of a module that is off are not listed in Users & access either (review
 * 2026-11-12, F10): "Community — …" would describe something the academy doesn't have. They
 * stay inert while off (the server refuses every community endpoint); this is presentation only.
 */
const MODULE_PERMISSION_PREFIXES: readonly (readonly [prefix: string, module: "community"])[] = [
  ["community.", "community"],
];

/** Whether Users & access lists this permission key, given which modules are on. */
export function permissionOffered(
  key: string,
  moduleOn: (module: "community") => boolean,
): boolean {
  for (const [prefix, module] of MODULE_PERMISSION_PREFIXES)
    if (key.startsWith(prefix) && !moduleOn(module)) return false;
  return true;
}
