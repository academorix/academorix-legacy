import type { TeamSummary } from "@academorix/api";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { Pictogram } from "@/src/components/brand/pictogram";
import { programmeTone } from "@/src/components/brand/programme-tone";
import { CountUp } from "@/src/components/ui/count-up";
import { Icon } from "@/src/components/ui/icon";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf, sportPictogram } from "@/src/functions/programme.function";

/**
 * One team on the test entry's team list (kit: stripe row): the programme stripe, the sport tile on
 * the programme's soft tone, the team and its squad word, and the athletes to test as a number that
 * counts up once. The whole row opens the team's test entry.
 */
export function TestTeamRow({ s }: { s: TeamSummary }) {
  const { t } = useI18n();
  const { team } = s;
  const cfg = localizedSport(t, team.sportKey);
  const tone = programmeTone(team.sportKey);
  return (
    <StripeRow
      testID={`tests.team.${team.id}`}
      programme={programmeOf(team.sportKey)}
      title={memberText(team.name)}
      subtitle={t("mobile.tests.teamSub", {
        squad: cfg.terminology.squad,
        count: s.athleteCount,
      })}
      accessibilityLabel={t("mobile.tests.teamA11y", { team: team.name, count: s.athleteCount })}
      onPress={() => router.push({ pathname: "/tests/[teamId]", params: { teamId: team.id } })}
      leading={
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className={`size-12 items-center justify-center rounded-md ${tone.soft}`}
        >
          <Pictogram name={sportPictogram(team.sportKey)} size={32} />
        </View>
      }
      trailing={
        <View className="flex-row items-center gap-1.5">
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <CountUp value={s.athleteCount} className="text-2xl" />
          </View>
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
    />
  );
}
