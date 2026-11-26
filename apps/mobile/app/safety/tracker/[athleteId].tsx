import { useSessionTracker } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { KeyRound, MapPin } from "lucide-react-native";
import { Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { SessionTimeline } from "@/components/safety/timeline";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Face } from "@/components/ui/staff-avatar";
import { Eyebrow, Title } from "@/components/ui/typography";
import { splitName } from "@/components/safety/labels";
import { timeRange } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/** Live session tracker for one child — polls every 20s (built into the hook). */
export default function TrackerScreen() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useSessionTracker(athleteId);
  return (
    <>
      <Stack.Screen
        options={{ title: q.data ? q.data.athleteName.split(" ")[0] : t("mobile.header.tracker") }}
      />
      <QueryState query={q}>
        {(tr) =>
          !tr.session ? (
            <Empty
              calm
              illustration="empty-schedule"
              testID="tracker.empty"
              title={t("mobile.safety.tracker.noSessionTitle")}
              description={t("mobile.safety.tracker.noSessionBody", { name: tr.athleteName })}
            />
          ) : (
            <Screen onRefresh={() => q.refetch()}>
              <View className="flex-row items-center gap-3">
                <Face
                  kind="athlete"
                  size="lg"
                  face="initials"
                  {...splitName(tr.athleteName)}
                  seed={tr.athleteId}
                />
                <View className="min-w-0 flex-1 gap-1">
                  <Eyebrow>{tr.session.teamName}</Eyebrow>
                  <Title>{tr.session.title}</Title>
                  <Text className="font-body text-sm text-muted">
                    {timeRange(tr.session.startsAt, tr.session.endsAt)}
                  </Text>
                  <View className="flex-row items-center gap-1">
                    <Icon as={MapPin} size={14} color="muted" />
                    <Text className="font-body text-sm text-muted">{tr.session.venue}</Text>
                  </View>
                </View>
              </View>

              {tr.pickedUpBy ? (
                <Callout
                  tone="success"
                  title={t("mobile.safety.tracker.pickedUpTitle")}
                  role="alert"
                >
                  {t("mobile.safety.tracker.pickedUpBody", {
                    name: tr.athleteName.split(" ")[0] ?? "",
                    collector: tr.pickedUpBy,
                  })}
                </Callout>
              ) : null}

              <Section title={t("mobile.safety.tracker.live")}>
                <Card>
                  <SessionTimeline steps={tr.steps} />
                </Card>
                <Text className="px-1 font-body text-xs text-muted">
                  {t("mobile.safety.tracker.autoUpdates")}
                </Text>
              </Section>

              {!tr.pickedUpBy ? (
                <Button
                  testID="tracker.pickupCodes"
                  variant="secondary"
                  onPress={() =>
                    router.push({
                      pathname: "/safety/pickup/[athleteId]",
                      params: { athleteId: tr.athleteId },
                    })
                  }
                >
                  <Icon as={KeyRound} size={16} />
                  <Button.Label className="font-body-semibold">
                    {t("mobile.safety.tracker.pickupCodes")}
                  </Button.Label>
                </Button>
              ) : null}
            </Screen>
          )
        }
      </QueryState>
    </>
  );
}
