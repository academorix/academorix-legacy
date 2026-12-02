import type { TeamSummary } from "@academorix/api";

import { HeroPoster } from "@/src/components/ui/hero-poster";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The Roster tab's poster (kit: hero poster): "Your squads" with the number of teams and athletes
 * under the coach's care written out. The tone is the programme when every team is in one sport,
 * else the academy's accent. No action: the teams below are the actions, and the screen has none
 * of its own. The counts are the server's (`athleteCount` per team), summed here.
 */
export function RosterPoster({ teams, index }: { teams: readonly TeamSummary[]; index: number }) {
  const { t } = useI18n();
  const sports = new Set(teams.map((s) => s.team.sportKey));
  const only = sports.size === 1 ? [...sports][0] : null;
  const athletes = teams.reduce((sum, s) => sum + s.athleteCount, 0);
  return (
    <HeroPoster
      testID="roster.poster"
      index={index}
      programme={only}
      eyebrow={t("mobile.coach.roster.poster.eyebrow", { teams: teams.length, athletes })}
      title={t("mobile.coach.roster.poster.title")}
    />
  );
}
