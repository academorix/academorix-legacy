import { useLadders } from "@academorix/api/react";
import { sport } from "@academorix/domain";
import { router, Stack } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

/**
 * Ladders (row 2.34): staff see every ladder; a player or their guardian the ladders they are
 * on. Each opens the order, who you may challenge now, and the latest results.
 */
export default function LaddersScreen() {
  const { t } = useI18n();
  const q = useLadders({ status: "active" });
  return (
    <QueryState query={q} title={t("mobile.queryState.title.ladders")}>
      {(rows) => (
        <Screen onRefresh={() => q.refetch()}>
          <Stack.Screen options={{ title: t("mobile.ladders.title") }} />
          {rows.length === 0 ? (
            <Empty
              pictogram="report"
              title={t("mobile.ladders.emptyTitle")}
              description={t("mobile.ladders.emptyBody")}
            />
          ) : (
            <View className="gap-3">
              {rows.map((l) => (
                <PressableFeedback
                  key={l.id}
                  accessibilityRole="button"
                  accessibilityLabel={t("mobile.ladders.rowA11y", {
                    name: l.name,
                    players: l.players,
                  })}
                  onPress={() =>
                    router.push({
                      pathname: "/competition/ladders/[ladderId]",
                      params: { ladderId: l.id },
                    })
                  }
                >
                  <Card className="flex-row items-center gap-3">
                    <View className="flex-1 gap-0.5">
                      <Text className="font-body-semibold text-base text-foreground">
                        {memberText(l.name)}
                      </Text>
                      <Text className="font-body text-xs text-muted">
                        {t("mobile.ladders.rowSub", {
                          sport: sport(l.sportKey).name,
                          players: l.players,
                          open: l.openChallenges,
                        })}
                      </Text>
                      {l.leader ? (
                        <Text className="font-body text-xs text-muted">
                          {memberText(t("mobile.ladders.leader", { name: l.leader }))}
                        </Text>
                      ) : null}
                    </View>
                    <Icon as={ChevronRight} mirror size={16} color="muted" />
                  </Card>
                </PressableFeedback>
              ))}
            </View>
          )}
        </Screen>
      )}
    </QueryState>
  );
}
