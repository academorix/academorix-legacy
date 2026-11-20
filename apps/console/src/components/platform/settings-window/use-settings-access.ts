import { useCan } from "@refinedev/core";
import { useMemo } from "react";

import {
  SETTINGS_ITEMS,
  settingsHref,
  useSettingsFlags,
  type SettingsItem,
} from "@/components/dashboard/settings/registry";
import { useCanOpen } from "@/lib/access";

/*
 * Who sees "Academy settings". This is the settings shell's own rule, copied line for line from
 * `SettingsNav` in `dashboard/settings/settings-shell.tsx` (never recomputed, never widened):
 *
 *   - `useCan({ resource: "tenant-settings", action: "list" })` is the server's answer for the
 *     academy-wide block (Refine's access control provider; owners and admins);
 *   - an item is offered when `useCanOpen()` (the console areas' permission map and the module flags)
 *     opens its address and `useSettingsFlags()` (the plan capabilities) allows it;
 *   - academy-level items also need the `tenant-settings` answer; branch-level items follow the first two.
 *
 * Academy settings exist for a person only when at least one item passes. A coach passes none, so the
 * window shows "Your settings" alone for them. The server still answers every read and write.
 */
export interface SettingsAccess {
  /** True until the server has answered the `tenant-settings` question. */
  loading: boolean;
  /** The `tenant-settings` answer (owners and admins). */
  showTenant: boolean;
  /** The registry items the person may open, in registry order. */
  items: readonly SettingsItem[];
  ids: ReadonlySet<string>;
  /** Academy settings are offered. */
  academy: boolean;
  /** The first item the person may open, or null. */
  first: SettingsItem | null;
}

export function useSettingsAccess(): SettingsAccess {
  const tenantAccess = useCan({ resource: "tenant-settings", action: "list" });
  const canOpen = useCanOpen();
  const flagOn = useSettingsFlags();
  const showTenant = tenantAccess.data?.can ?? false;
  return useMemo(() => {
    const visible = SETTINGS_ITEMS.filter((i) => canOpen(settingsHref(i)) && flagOn(i));
    const items = visible.filter((i) => i.level === "scope" || showTenant);
    return {
      loading: tenantAccess.isPending,
      showTenant,
      items,
      ids: new Set(items.map((i) => i.id)),
      academy: items.length > 0,
      first: items[0] ?? null,
    };
    // `flagOn` is a fresh closure each render; its inputs are the flags it reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canOpen, showTenant, tenantAccess.isPending, flagOn]);
}
