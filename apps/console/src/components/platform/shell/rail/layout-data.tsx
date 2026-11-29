import { useEffectiveSettings, useResetSetting, useSaveSetting } from "@academorix/api/react";
import type { ConsoleLayoutRoleDefaults, ConsoleLayoutValue } from "@academorix/domain";
import { useCallback, useMemo } from "react";

import { useConsoleSession } from "@/components/console-session/console-session";

import {
  effectiveLayout,
  isEmptyLayout,
  readLayout,
  readRoleDefaults,
  roleLayout,
} from "./layout-model";

/*
 * What the rail, the top bar and the Arrange screen read and write (R1-24): the person's own
 * `appearance.layout` (user scope) and the academy's `appearance.layout.roleDefaults` (tenant scope,
 * which the server lets owners and admins change). The layout in force is the person's own, else the
 * default of their role.
 */

const OWN_KEY = "appearance.layout" as const;
const DEFAULTS_KEY = "appearance.layout.roleDefaults" as const;

export function useConsoleLayout() {
  const user = useEffectiveSettings("user");
  const tenant = useEffectiveSettings("tenant");
  const role = useConsoleSession().me?.consoleRole ?? null;
  const save = useSaveSetting();
  const reset = useResetSetting();

  const ownEntry = user.data?.entries.find((e) => e.key === OWN_KEY);
  const defaultsEntry = tenant.data?.entries.find((e) => e.key === DEFAULTS_KEY);
  const own = useMemo(() => readLayout(ownEntry?.value), [ownEntry?.value]);
  const defaults = useMemo(() => readRoleDefaults(defaultsEntry?.value), [defaultsEntry?.value]);
  const layout = useMemo(() => effectiveLayout(own, defaults, role), [own, defaults, role]);
  const roleDefault = role ? roleLayout(defaults, role) : null;

  const saveOwn = save.mutateAsync;
  const resetOwn = reset.mutateAsync;
  const saveMine = useCallback(
    (value: ConsoleLayoutValue) => saveOwn({ scope: "user", key: OWN_KEY, value }),
    [saveOwn],
  );
  /** Back to "nothing saved": the role's default (or the nav's own order) applies again. */
  const clearMine = useCallback(() => resetOwn({ scope: "user", key: OWN_KEY }), [resetOwn]);
  /** Write the whole per-role table (a save, or an undo of one). */
  const writeDefaults = useCallback(
    (next: ConsoleLayoutRoleDefaults) =>
      saveOwn({ scope: "tenant", key: DEFAULTS_KEY, value: next }),
    [saveOwn],
  );

  return {
    /** The layout in force, or null (the nav's own order). */
    layout,
    /** The person's own saved layout, or null. */
    own: own && !isEmptyLayout(own) ? own : null,
    roleDefault,
    defaults,
    role,
    /** The server's answer: may this person change the academy's defaults? */
    canSetDefaults: defaultsEntry?.editable === true,
    ready: !user.isPending,
    busy: save.isPending || reset.isPending,
    saveMine,
    clearMine,
    writeDefaults,
  };
}
