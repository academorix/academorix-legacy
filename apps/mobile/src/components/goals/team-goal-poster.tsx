import { HeroPoster } from "@/src/components/ui/hero-poster";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The team Goals poster (kit: hero poster): the programme's tone when the list is for one team
 * (or every team is in one sport), else the academy's accent. The eyebrow names the team (or "all
 * teams") and the title is "Goals". No action: a goal is added for an athlete, from the athlete,
 * and the proposals below are the actions.
 */
export function TeamGoalPoster({
  programme,
  scope,
  index,
}: {
  programme: string | null | undefined;
  /** The team's name, or the "all teams" wording. */
  scope: string;
  index: number;
}) {
  const { t } = useI18n();
  return (
    <HeroPoster
      index={index}
      testID="goals.team.poster"
      programme={programme}
      eyebrow={scope}
      title={t("mobile.goals.team.title")}
    />
  );
}
