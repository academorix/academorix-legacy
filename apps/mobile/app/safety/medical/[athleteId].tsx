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
import { useI18n } from "@/lib/i18n";

/**
 * The medical card. Guardians always see (and edit) their own child's card. A coach passes the
 * session (`eventId`): the server opens it only inside the session window and logs every view.
 */
export default function MedicalScreen() {
  const { t } = useI18n();
  const { athleteId, eventId } = useLocalSearchParams<{
    athleteId: Id<"athlete">;
    eventId?: Id<"event">;
  }>();
  const q = useMedicalCard(
    athleteId,
    eventId ? { eventId, reason: t("mobile.safety.medical.onDutyReason") } : undefined,
  );

  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.common.medicalCard") }} />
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
                <Title className="text-center">{t("mobile.safety.medical.locked")}</Title>
                <Text
                  accessibilityRole="text"
                  className="text-center font-body text-base text-foreground"
                >
                  {opens
                    ? dayLabel(opens) === "Today"
                      ? t("mobile.safety.medical.opensAt", { first, time: time(opens) })
                      : t("mobile.safety.medical.opensAtDay", {
                          first,
                          time: time(opens),
                          day: dayLabel(opens).toLowerCase(),
                        })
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
                <Callout tone="info" icon={Eye} title={t("mobile.safety.medical.logged")}>
                  {`${t("mobile.safety.medical.loggedBody", { first })}${d.access.window ? ` ${t("mobile.safety.medical.closesAt", { time: time(d.access.window.closesAt) })}` : ""}`}
                </Callout>
              ) : null}

              <MedicalCardView card={card} />

              {d.canEdit ? (
                <Button
                  onPress={() =>
                    router.push({ pathname: "/safety/medical-edit", params: { athleteId } })
                  }
                  accessibilityLabel={t("mobile.safety.medical.editLabel", { first })}
                >
                  <Icon as={Pencil} size={16} color="accent-foreground" />
                  <Button.Label className="font-body-semibold">
                    {t("mobile.safety.medical.editButton")}
                  </Button.Label>
                </Button>
              ) : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
