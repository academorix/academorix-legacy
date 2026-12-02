import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { endpointKeys } from "../generated/query-keys";
import type { SettingKey } from "../generated/settings";
import { newIdempotencyKey } from "../idempotency";
import type { SettingsScopeSelector } from "../platform/settings-fw";
import { useApi } from "./api-context";

/*
 * Settings framework hooks (spec 049). Every key sits under "settings-fw"; a write or reset
 * refreshes every scope's set (a value written at the academy changes what each branch, team
 * and person inherits) and the audit log. Errors are `ApiError`s: `failed_precondition`
 * (locked / stricter-only bound / plan gate), `aborted` (someone changed it — reload).
 *
 * Generated (ACA-183): the scope switcher's entries (`useSettingsScopes`) come from
 * `generated/hooks/settings-fw.ts` (`pnpm gen:hooks`; resource "settings-fw" in
 * services/endpoints.json, the "settings-fw" domain of hooks.config.json).
 *
 * Stays here, with its reason: every other read and write names the scope it applies to (`scope`:
 * academy, branch, team or person), which the tenant-and-scope rule refuses as a hook parameter
 * until the owner says how a target scope may be sent.
 */

export { useSettingsScopes } from "../generated/hooks/settings-fw";

export const settingsFwKeys = {
  all: ["settings-fw"] as const,
  effective: (scope: SettingsScopeSelector) => ["settings-fw", "effective", scope] as const,
  scopes: endpointKeys.settingsFw.settingsScopes(),
  history: (key: SettingKey, scope: SettingsScopeSelector) =>
    ["settings-fw", "history", key, scope] as const,
  /** Under `all`, so any settings write refreshes the counts. */
  layoutOverview: ["settings-fw", "layout-overview"] as const,
};

/** Every key's Effective Value at `scope` (null = not yet chosen → nothing is fetched). */
export const useEffectiveSettings = (scope: SettingsScopeSelector | null) => {
  const api = useApi();
  return useQuery({
    queryKey: settingsFwKeys.effective(scope ?? "tenant"),
    queryFn: () => api.effectiveSettings(scope!),
    enabled: scope !== null,
  });
};

/**
 * What the academy changed from the standard console (G5, ACA-1249): counts from the server.
 * Pass `enabled = false` while the `console.layoutOverview` flag is off (the server refuses then).
 */
export const useLayoutOverview = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: settingsFwKeys.layoutOverview,
    queryFn: () => api.layoutOverview(),
    enabled,
  });
};

export const useSettingHistory = (key: SettingKey | null, scope: SettingsScopeSelector) => {
  const api = useApi();
  return useQuery({
    queryKey: settingsFwKeys.history(key ?? ("" as SettingKey), scope),
    queryFn: () => api.settingHistory({ key: key!, scope }),
    enabled: key !== null,
  });
};

function useInvalidate() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: settingsFwKeys.all }),
      qc.invalidateQueries({ queryKey: ["audit"] }),
    ]);
}

/** Write one key at one scope (adds the idempotency key). */
export const useSaveSetting = () => {
  const api = useApi();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: {
      scope: SettingsScopeSelector;
      key: SettingKey;
      value: unknown;
      enforced?: boolean;
      expectedVersion?: number;
      /** An operator write (platform scope) needs one: 10 to 500 characters. */
      reason?: string;
      idempotencyKey?: string;
    }) => api.putSetting({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: invalidate,
  });
};

/** "Reset to inherited" (a secret: clear it). */
export const useResetSetting = () => {
  const api = useApi();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: {
      scope: SettingsScopeSelector;
      key: SettingKey;
      expectedVersion?: number;
      reason?: string;
      idempotencyKey?: string;
    }) =>
      api.resetSetting({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: invalidate,
  });
};
