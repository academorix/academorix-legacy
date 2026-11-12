import type { TeamSummary } from "@academorix/api";
import { useMyTeams } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram } from "@/components/brand/pictogram";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { ListScreen, QueryPending } from "@/components/ui/screen";
import { localizedSport } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";
import { sportPictogram } from "@/lib/programme";

function TeamRow({ s }: { s: TeamSummary }) {
  const { t } = useI18n();
  const { team } = s;
  const cfg = localizedSport(t, team.sportKey);
  return (
    <PressableFeedback
      testID={`tests.team.${team.id}`}
      accessibilityRole="button"
      accessibilityLabel={t("mobile.tests.teamA11y", { team: team.name, count: s.athleteCount })}
      onPress={() => router.push({ pathname: "/tests/[teamId]", params: { teamId: team.id } })}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface p-4"
    >
      <Pictogram name={sportPictogram(team.sportKey)} size={24} color="foreground" />
      <View className="flex-1 gap-1">
        <Text className="font-body-semibold text-base text-foreground">{team.name}</Text>
        <Text className="font-body text-sm text-muted">
          {t("mobile.tests.teamSub", {
            squad: cfg.terminology.squad,
            count: s.athleteCount,
          })}
        </Text>
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}

/** Pitch-side testing: pick the team whose test results you are recording. */
export default function TestsHome() {
  const { t } = useI18n();
  const q = useMyTeams();
  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t("mobile.tests.title") }} />
      <ListScreen
        testID="tests.teams"
        onRefresh={q.refetch}
        data={q.data}
        pending={<QueryPending query={q} rows={3} />}
        header={<OfflineBanner />}
        keyExtractor={(s) => s.team.id}
        renderItem={(s) => <TeamRow s={s} />}
        empty={
          <Empty
            illustration="empty-week"
            title={t("mobile.tests.noTeamsTitle")}
            description={t("mobile.tests.noTeamsBody")}
          />
        }
      />
    </View>
  );
}
