import { useMyTeams } from "@academorix/api/react";

import { MeScreen } from "@/src/components/shared/me-screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";

/**
 * The coach's Me tab: the shared account screen (the approved official photo, round with the
 * verified mark, else the coach's character; the "Official photo" row with its status) under a
 * quiet tone pool. The pool takes the programme when every team the coach is on is in one sport,
 * else the academy's accent. The photo itself is the account screen's: nothing here fetches or
 * stores one.
 */
export function CoachMe() {
  const teams = useMyTeams();
  const sports = new Set((teams.data ?? []).map((s) => s.team.sportKey));
  const only = sports.size === 1 ? ([...sports][0] ?? null) : null;
  return <MeScreen lead={<ToneGlow programme={only} testID="coach.me.glow" />} />;
}
