import { useSessionTracker } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { CalendarX2, KeyRound, MapPin } from "lucide-react-native";
import { Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { SessionTimeline } from "@/components/safety/timeline";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { Eyebrow, Title } from "@/components/ui/typography";
import { timeRange } from "@/lib/format";

/** Live session tracker for one child — polls every 20s (built into the hook). */
export default function TrackerScreen() {
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useSessionTracker(athleteId);
  return (
    <>
      <Stack.Screen options={{ title: q.data ? q.data.athleteName.split(" ")[0] : "Tracker" }} />
      <QueryState query={q}>
        {(t) =>
          !t.session ? (
            <Empty
              icon={CalendarX2}
              title="No session today"
              description={`${t.athleteName} has nothing scheduled today. The tracker comes alive on session days.`}
            />
          ) : (
            <Screen onRefresh={() => q.refetch()}>
              <View className="gap-1">
                <Eyebrow>{t.session.teamName}</Eyebrow>
                <Title>{t.session.title}</Title>
                <Text className="font-body text-sm text-muted">
                  {timeRange(t.session.startsAt, t.session.endsAt)}
                </Text>
                <View className="flex-row items-center gap-1">
                  <Icon as={MapPin} size={14} color="muted" />
                  <Text className="font-body text-sm text-muted">{t.session.venue}</Text>
                </View>
              </View>

              {t.pickedUpBy ? (
                <Callout tone="success" title="Picked up" role="alert">
                  {`${t.athleteName.split(" ")[0]} was picked up by ${t.pickedUpBy}.`}
                </Callout>
              ) : null}

              <Section title="Live">
                <Card>
                  <SessionTimeline steps={t.steps} />
                </Card>
                <Text className="px-1 font-body text-xs text-muted">
                  Updates automatically while this screen is open.
                </Text>
              </Section>

              {!t.pickedUpBy ? (
                <Button
                  variant="secondary"
                  onPress={() =>
                    router.push({
                      pathname: "/safety/pickup/[athleteId]",
                      params: { athleteId: t.athleteId },
                    })
                  }
                >
                  <Icon as={KeyRound} size={16} />
                  <Button.Label className="font-body-semibold">
                    Someone else collecting? Pickup codes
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
