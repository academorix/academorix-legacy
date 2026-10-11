import { useEffectiveSettings } from "@academorix/api/react";
import { useMemo } from "react";

import { formatDistance, formatSpeed, type UnitSystem } from "./units";

/**
 * The academy's unit system (`units.system`) and formatters bound to it. Reads the person's
 * Effective Set — the same cached query the preferences sync loads, which carries academy
 * values down the chain — so it costs no extra request. Metric until it loads.
 */
export function useUnitFormat() {
  const set = useEffectiveSettings("user");
  const units: UnitSystem =
    set.data?.entries.find((e) => e.key === "units.system")?.value === "imperial"
      ? "imperial"
      : "metric";
  return useMemo(
    () => ({
      units,
      formatDistance: (m: number | null | undefined) => formatDistance(m, units),
      formatSpeed: (mps: number | null | undefined) => formatSpeed(mps, units),
    }),
    [units],
  );
}
