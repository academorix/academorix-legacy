import { useCallback } from "react";
import { useSearchParams } from "react-router";

import { parseStep, STEP_PARAM, stepValue } from "./drawer-model";

/**
 * The current step of a stepped drawer, kept in the address as `?step=2` (the first step has no
 * parameter). A refresh or a shared link lands on the same step; going to another step replaces
 * the entry, so Back leaves the drawer rather than walking through every step.
 */
export function useDrawerStep(total: number): [number, (index: number) => void] {
  const [params, setParams] = useSearchParams();
  const index = parseStep(params.get(STEP_PARAM), total);
  const set = useCallback(
    (next: number) => {
      setParams(
        (p) => {
          const q = new URLSearchParams(p);
          const v = stepValue(Math.max(0, Math.min(total - 1, next)));
          if (v === null) q.delete(STEP_PARAM);
          else q.set(STEP_PARAM, v);
          return q;
        },
        { replace: true },
      );
    },
    [setParams, total],
  );
  return [index, set];
}
