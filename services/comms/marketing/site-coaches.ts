/*
 * Coaches on an academy website (sites revamp, content contract §4): the live items of a
 * `coaches` section. Placeholder until the revamp's coaches work lands: no coach is shown.
 * Signature agreed with site-v2.ts's live data: tenant from the caller's context, the section's
 * chosen refs in, public items out (only coaches whose own "show me on the website" answer is yes).
 */
export interface CoachLiveItem {
  key: string;
  label: Record<string, string>;
  description: Record<string, string> | null;
  sports: string[];
  photo: { key: string; width: number; height: number } | null;
}

export async function coachesLive(
  _tenantId: string,
  _refs: readonly {
    ref: string;
    label: Record<string, string>;
    description?: Record<string, string>;
  }[],
): Promise<CoachLiveItem[]> {
  return [];
}
