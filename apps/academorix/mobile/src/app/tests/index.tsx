import { useMyTeams } from "@academorix/api/react";
import { Stack } from "expo-router";
import { Text, View } from "react-native";

import { TestTeamRow } from "@/src/components/development/test-team-row";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { OfflineBanner } from "@/src/components/ui/offline-banner";
import { Rise } from "@/src/components/ui/rise";
import { ListScreen, QueryPending } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * Pitch-side testing: pick the team whose test results you are recording. A poster in the
 * programme (when every team is in one sport, else the academy's accent) opens the screen, and
 * each team is a stripe row in its own programme.
 */
export default function TestsHome() {
  const { t } = useI18n();
  const q = useMyTeams();
  const sports = new Set((q.data ?? []).map((s) => s.team.sportKey));
  const only = sports.size === 1 ? [...sports][0] : null;
  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t("mobile.tests.title") }} />
      <ListScreen
        testID="tests.teams"
        onRefresh={q.refetch}
        data={q.data}
        pending={<QueryPending query={q} rows={3} title={t("mobile.queryState.title.tests")} />}
        header={
          <View className="gap-4">
            {/* The tone pool behind the top of the body. */}
            <View pointerEvents="none" className="absolute -inset-x-4 -top-2">
              <ToneGlow testID="tests.glow" programme={only} height={240} />
            </View>
            <OfflineBanner />
            <HeroPoster
              index={0}
              testID="tests.poster"
              programme={only}
              eyebrow={t("mobile.coachDev.tests.posterEyebrow")}
              title={t("mobile.tests.title")}
            />
            <Rise index={1}>
              <Text className="px-1 font-body text-sm text-muted">{t("mobile.tests.linkSub")}</Text>
            </Rise>
          </View>
        }
        keyExtractor={(s) => s.team.id}
        renderItem={(s, i) => (
          <Rise index={Math.min(i + 2, 6)}>
            <TestTeamRow s={s} />
          </Rise>
        )}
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
