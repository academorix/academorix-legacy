import type { ModuleKey } from "@academorix/api";
import { notificationCategoryOffered } from "@academorix/domain";

import { moduleOn } from "./config.function";
import { moduleForPath } from "./route-modules.function";
import { useLiveModulesVersion } from "./remote-config.function";

export { moduleForPath, ROUTE_MODULES } from "./route-modules.function";

/*
 * Mobile routes → module flags (`MODULE_FLAGS` in @academorix/api). The first matching prefix
 * wins, so list the more specific paths first. A path with no entry is always available.
 *
 * Every module is on in production from launch (owner decision 2026-11-14) except `community`
 * (waits for the owner's signature), `globalIds` and `wearables` (not usable at launch). A module
 * with `pilot: false` in `MODULE_FLAGS`, or one an operator turned off for an academy, starts
 * hidden; a route reached anyway is replaced by the Coming soon screen.
 */

/** The module to show "Coming soon" for at this path, or null when it is available. */
export function hiddenModuleAt(path: string): ModuleKey | null {
  const key = moduleForPath(path);
  return key !== null && !moduleOn(key) ? key : null;
}

/** Whether a route is available here (its module is on, or it belongs to none). */
export const routeOn = (path: string): boolean => hiddenModuleAt(path) === null;

/**
 * Whether an entry point into `key` may be offered. Re-renders when the live module set from
 * the Member Config changes (spec 042), so a module pulled remotely disappears without a reload.
 */
export function useModuleOn(key: ModuleKey): boolean {
  useLiveModulesVersion();
  return moduleOn(key);
}

/**
 * Whether a notification category is listed for this academy: a module's own category (the
 * community's) is left out of preferences and inbox filters while that module is off.
 */
export function useNotificationCategoryOffered(): (category: string) => boolean {
  useLiveModulesVersion();
  return (category) => notificationCategoryOffered(category, moduleOn);
}

/** `useModuleOn` for a link target: `useRouteOn("/wallet")`. */
export function useRouteOn(path: string): boolean {
  useLiveModulesVersion();
  return routeOn(path);
}
