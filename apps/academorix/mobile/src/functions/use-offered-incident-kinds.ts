import { useEffectiveSettings, useFlag } from "@academorix/api/react";
import { INCIDENT_KINDS, offeredIncidentKinds, type IncidentKind } from "@academorix/domain";

/**
 * The incident kinds a new report offers (ACA-2708): every kind less the academy's
 * `incidents.hiddenKinds`, while the flag `care.safeguardingTypeMinimum` is on (off: every kind, as
 * the server then refuses none). Injury, illness and other are always offered. Read from the person's
 * Effective Set (no extra request); while it loads, or on failure, every kind is offered.
 */
export function useOfferedIncidentKinds(): readonly IncidentKind[] {
  const set = useEffectiveSettings("user");
  const on = useFlag("care.safeguardingTypeMinimum") === true;
  if (!on) return INCIDENT_KINDS;
  return offeredIncidentKinds(
    set.data?.entries.find((e) => e.key === "incidents.hiddenKinds")?.value,
  );
}
