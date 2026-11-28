import type { AssistantAvailability } from "@academorix/api";
import type { ConsentCenterKind } from "@academorix/domain";

/** Whether the availability answer allows asking for the person's own consent card at all. */
export function selfConsentReadable(
  selfAthleteId: string | null,
  availability: Pick<AssistantAvailability, "reason"> | undefined,
): boolean {
  return !!selfAthleteId && !!availability && availability.reason !== "minor_athlete";
}

/**
 * Settings offers an adult athlete their own Academorix AI consent row (C9) only while the server
 * lists "ai" among the kinds their academy asks about. That list follows the academy's own AI
 * switch, not the platform engine (D3, CTO ruling ACA-2588, 28 Nov 2026). Never under 18 (C10:
 * the server's `minor_athlete` answer). Both answers come from the server and nothing is
 * recomputed here. While either is still loading, the row stays hidden.
 */
export function showAiConsentRow(input: {
  selfAthleteId: string | null;
  availability: Pick<AssistantAvailability, "reason"> | undefined;
  /** The server's `visibleKinds` for the person's own consent card; undefined while loading. */
  visibleKinds: readonly ConsentCenterKind[] | undefined;
}): boolean {
  return (
    selfConsentReadable(input.selfAthleteId, input.availability) &&
    !!input.visibleKinds?.includes("ai")
  );
}
