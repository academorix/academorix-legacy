import { useMedicalCard } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Eye, Lock, Pencil } from "lucide-react-native";
import { Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { MedicalCardView } from "@/components/safety/medical-card-view";
import { Icon } from "@/components/ui/icon";
import { QueryState, Screen } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";
import { dayLabel, time } from "@/lib/format";

/**
 * The medical card. Guardians always see (and edit) their own child's card. A coach passes the
 * session (`eventId`): the server opens it only inside the session window and logs every view.
 */
export default function MedicalScreen() {
  const { athleteId, eventId } = useLocalSearchParams<{
    athleteId: Id<"athlete">;
    eventId?: Id<"event">;
  }>();
  const q = useMedicalCard(
    athleteId,
    eventId ? { eventId, reason: "On duty for this session" } : undefined,
  );

  return (
    <>
      <Stack.Screen options={{ title: "Medical card" }} />
      <QueryState query={q}>
        {(d) => {
          const first = d.athleteName.split(" ")[0] ?? d.athleteName;
          if (!d.access.allowed || !d.card) {
            const opens = d.access.window?.opensAt;
            return (
              <View className="flex-1 items-center justify-center gap-4 px-8">
                <View className="size-16 items-center justify-center rounded-full bg-surface-secondary">
                  <Icon as={Lock} size={28} color="muted" />
                </View>
                <Title className="text-center">Locked</Title>
                <Text
                  accessibilityRole="text"
                  className="text-center font-body text-base text-foreground"
                >
                  {opens
                    ? `${first}'s card opens at ${time(opens)}${dayLabel(opens) === "Today" ? "" : ` ${dayLabel(opens).toLowerCase()}`}.`
                    : d.access.reason}
                </Text>
                {opens ? (
                  <Text className="text-center font-body text-sm text-muted">
                    {d.access.reason}
                  </Text>
                ) : null}
              </View>
            );
          }
          const card = d.card;
          return (
            <Screen onRefresh={() => q.refetch()}>
              <View className="gap-1">
                <Title>{d.athleteName}</Title>
                <Text className="font-body text-sm text-muted">{d.access.reason}</Text>
              </View>

              {d.access.basis === "on_duty" ? (
                <Callout tone="info" icon={Eye} title="This view is logged">
                  {`${first}'s guardians can see that you opened this card and why.${d.access.window ? ` It closes at ${time(d.access.window.closesAt)}.` : ""}`}
                </Callout>
              ) : null}

              <MedicalCardView card={card} />

              {d.canEdit ? (
                <Button
                  onPress={() =>
                    router.push({ pathname: "/safety/medical-edit", params: { athleteId } })
                  }
                  accessibilityLabel={`Edit ${first}'s medical card`}
                >
                  <Icon as={Pencil} size={16} color="accent-foreground" />
                  <Button.Label className="font-body-semibold">Edit medical card</Button.Label>
                </Button>
              ) : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
