import type { CommunicationPrefs } from "@academorix/domain";

/**
 * The prefs the editor starts from: this guardian's saved ones, taken once when they arrive
 * (null = nothing to adopt). Later reads of the child never overwrite what the person has edited.
 */
export function prefsToAdopt(
  current: CommunicationPrefs | null,
  mine: { communication: CommunicationPrefs } | undefined,
): CommunicationPrefs | null {
  return mine && !current ? mine.communication : null;
}
