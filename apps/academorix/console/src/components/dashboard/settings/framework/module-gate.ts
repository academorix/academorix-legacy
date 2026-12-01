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

/*
 * Keys of a feature behind its own capability flag, off everywhere (ideas workflow, owner 28 Nov):
 * offered only when the caller passes the flag's answer and it is on. Their own screen waits for
 * its board, so no page passes one yet and the generic pages never offer them. The server refuses
 * their writes while the flag is off either way (each key is `writtenBy` its module's endpoint).
 */
export const FLAG_GATED_SETTING_KEYS: ReadonlyMap<string, string> = new Map([
  // Academy quick reactions (ACA-1839): community and messaging.
  ["community.quickReactions", "comms.quickReactions"],
  ["messaging.quickReactions", "comms.quickReactions"],
  // Naming rules for teams, chat groups and channels (ACA-1841): tenancy's three keys.
  ["tenancy.naming.teamPrefixes", "tenancy.namingRules"],
  ["tenancy.naming.groupPrefixes", "tenancy.namingRules"],
  ["tenancy.naming.channelPrefixes", "tenancy.namingRules"],
]);

/** Whether the console offers this settings key, given which modules (and flags) are on. */
export function settingOffered(
  key: string,
  moduleOn: (module: "community") => boolean,
  flagOn: (flag: string) => boolean = () => false,
): boolean {
  const flag = FLAG_GATED_SETTING_KEYS.get(key);
  if (flag !== undefined && !flagOn(flag)) return false;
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
