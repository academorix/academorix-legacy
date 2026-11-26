import { useCallback } from "react";
import { useSearchParams } from "react-router";

/*
 * Which record a sheet or drawer shows lives in the address (`?athleteId=…`), so a reload or a
 * shared link keeps it. `useParamPatch` writes several params at once (a null removes one; an
 * empty string does too unless `emptyDeletes` is false); `useSheetTarget` is the one-key case.
 */
export type ParamPatch = Record<string, string | null>;

/** A copy of `params` with `patch` applied. */
export function patchParams(
  params: URLSearchParams,
  patch: ParamPatch,
  emptyDeletes = true,
): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || (emptyDeletes && value === "")) next.delete(key);
    else next.set(key, value);
  }
  return next;
}

/** Replace-writes a patch onto the current address. */
export function useParamPatch(emptyDeletes = true) {
  const [, setParams] = useSearchParams();
  return useCallback(
    (patch: ParamPatch) =>
      setParams((prev) => patchParams(prev, patch, emptyDeletes), { replace: true }),
    [setParams, emptyDeletes],
  );
}

/** `[id, setId]` for the record `key` names; `setId(null)` closes the sheet. */
export function useSheetTarget(key: string) {
  const [params] = useSearchParams();
  const patch = useParamPatch();
  const setTarget = useCallback((id: string | null) => patch({ [key]: id }), [patch, key]);
  return [params.get(key), setTarget] as const;
}
