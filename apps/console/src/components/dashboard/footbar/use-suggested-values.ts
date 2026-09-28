import { useAttributeSuggestions } from "@academorix/api/react";
import { approvedSuggestionValues, type AttributeValues, type Id } from "@academorix/domain";
import { useMemo } from "react";

/**
 * Approved-but-unsaved Footbar deltas for one enrollment, as `AttributeValues` — the
 * `suggested` prop of `AthleteCardPanel` / `AssessmentEntry`. Pre-fill only: measured
 * data never changes a rating until the coach saves the assessment. A delta drops out
 * once the saved value moves off its `from` (saved, or superseded by a manual rating).
 *
 *   <AthleteCardPanel detail={d} enrollment={e}
 *     suggested={useFootbarSuggestedValues(d.athlete.id, e)} />
 */
export function useFootbarSuggestedValues(
  athleteId: Id<"athlete"> | undefined,
  enrollment: { id: string; attributes: AttributeValues } | undefined,
): AttributeValues | undefined {
  const q = useAttributeSuggestions(athleteId ? { athleteId, status: "approved" } : undefined);
  return useMemo(() => {
    if (!athleteId || !enrollment || !q.data) return undefined;
    const values = approvedSuggestionValues(q.data, enrollment);
    return Object.keys(values).length ? values : undefined;
  }, [athleteId, enrollment, q.data]);
}
