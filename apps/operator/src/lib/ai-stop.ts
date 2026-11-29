/*
 * Platform settings > AI features: "Stop all AI now" (board OpsSettings, ACA-2635 client part).
 * One write of the same `ai.capabilities.off` list the per-feature switches change, so the server,
 * its reason rule and the change history are the same. Pure: the screen passes the list of
 * features it shows (`AI_CAPABILITY_SWITCHES`) and the current switched-off list.
 */

/** Whether a feature is switched off by the list (exact, or by a parent such as `coach`). */
export type SwitchedOff = (list: readonly string[], capability: string) => boolean;

/** Whether every listed feature is already switched off. */
export function allStopped(
  current: readonly string[],
  features: readonly string[],
  isOff: SwitchedOff,
): boolean {
  return features.length > 0 && features.every((f) => isOff(current, f));
}

/**
 * The list after "Stop all AI now": what is off already (an academy-wide parent or an extra entry
 * stays as it is) plus every listed feature that is still running.
 */
export function stopAllList(
  current: readonly string[],
  features: readonly string[],
  isOff: SwitchedOff,
): string[] {
  return [...current, ...features.filter((f) => !isOff(current, f))];
}

/** The list after "Switch all back on": the listed features come off it; extra entries stay. */
export function startAllList(current: readonly string[], features: readonly string[]): string[] {
  return current.filter((c) => !features.includes(c));
}
