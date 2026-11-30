import { useCan } from "@refinedev/core";
import { useMemo } from "react";

import {
  SETTINGS_ITEMS,
  settingsHref,
  useSettingsFlags,
  type SettingsItem,
} from "@/components/dashboard/settings/registry";
import { useCanOpen } from "@/functions/access.function";

import { settingsAccessOf, type SettingsAccess as SettingsAccessOf } from "./access-model";

/*
 * Who sees "Academy settings". This is the settings shell's own rule, copied line for line from
 * `SettingsNav` in `dashboard/settings/settings-shell.tsx` (never recomputed, never widened), and
 * decided in `access-model.ts` (pure, tested):
 *
 *   - `useCan({ resource: "tenant-settings", action: "list" })` is the server's answer for the
 *     academy-wide block (Refine's access control provider; owners and admins);
 *   - an item is offered when `useCanOpen()` (the console areas' permission map and the module flags)
 *     opens its address and `useSettingsFlags()` (the plan capabilities) allows it;
 *   - academy-level items also need the `tenant-settings` answer; branch-level items follow the first two.
 *
 * Academy settings exist for a person only when at least one item passes. A coach passes none, so the
 * window shows "Your settings" alone for them; "Your settings" are every member's. The server still
 * answers every read and write.
 */
export type SettingsAccess = SettingsAccessOf<SettingsItem>;

export function useSettingsAccess(): SettingsAccess {
  const tenantAccess = useCan({ resource: "tenant-settings", action: "list" });
  const canOpen = useCanOpen();
  const flagOn = useSettingsFlags();
  const can = tenantAccess.data?.can;
  return useMemo(
    () =>
      settingsAccessOf({
        tenant: { can, pending: tenantAccess.isPending },
        items: SETTINGS_ITEMS,
        offered: (i) => canOpen(settingsHref(i)) && flagOn(i),
      }),
    [canOpen, can, tenantAccess.isPending, flagOn],
  );
}
