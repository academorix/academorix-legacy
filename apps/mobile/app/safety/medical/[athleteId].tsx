import { useMedicalCard } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Eye, Pencil } from "lucide-react-native";
import { Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { splitName } from "@/components/safety/labels";
import { MedicalCardView } from "@/components/safety/medical-card-view";
import { isMedicalCardMissing } from "@/components/safety/medical-profile-model";
import { Empty } from "@/components/ui/empty";
import { MessageScreen } from "@/components/ui/message-screen";
import { Icon } from "@/components/ui/icon";
import { QueryState, Screen } from "@/components/ui/screen";
import { Face } from "@/components/ui/staff-avatar";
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
      <QueryState query={q} title={t("mobile.queryState.title.medical")}>
        {(d) => {
          const first = d.athleteName.split(" ")[0] ?? d.athleteName;
          const missing = isMedicalCardMissing(d);
          const card = missing ? null : d.card;
          if (missing) {
            // Readable, never saved (the server says `empty`): a first-run panel, not "Locked".
            return (
              <Empty
                calm
                illustration="primer-biometric"
                testID="medical.empty"
                title={t("mobile.safety.medical.emptyTitle")}
                {...(d.canEdit
                  ? {
                      description: t("mobile.safety.medical.emptyBody", { first }),
                      actionLabel: t("mobile.safety.medical.emptyAdd"),
                      actionTestID: "medical.emptyAdd",
                      onAction: () =>
                        router.push({ pathname: "/safety/medical-edit", params: { athleteId } }),
                    }
                  : {})}
              />
            );
          }
          if (!d.access.allowed || !card) {
            const opens = d.access.window?.opensAt;
            return (
              <MessageScreen
                shell="plain"
                calm
                illustration="primer-biometric"
                testID="medical.locked"
                title={t("mobile.safety.medical.locked")}
                description={
                  opens
                    ? new Date(opens).toDateString() === new Date().toDateString()
                      ? t("mobile.safety.medical.opensAt", { first, time: time(opens) })
                      : t("mobile.safety.medical.opensAtDay", {
                          first,
                          time: time(opens),
                          day: dayLabel(opens).toLowerCase(),
                        })
                    : d.access.reason
                }
              >
                {opens ? (
                  <Text className="px-8 pb-10 text-center font-body text-sm text-muted">
                    {d.access.reason}
                  </Text>
                ) : null}
              </MessageScreen>
            );
          }
          return (
            <Screen onRefresh={() => q.refetch()}>
              <View className="flex-row items-center gap-3">
                <Face
                  kind="athlete"
                  size="lg"
                  face="initials"
                  {...splitName(d.athleteName)}
                  seed={athleteId}
                />
                <View className="min-w-0 flex-1 gap-1">
                  <Title>{d.athleteName}</Title>
                  <Text className="font-body text-sm text-muted">{d.access.reason}</Text>
                </View>
              </View>

              {d.access.basis === "on_duty" ? (
                <Callout tone="info" icon={Eye} title={t("mobile.safety.medical.logged")}>
                  {`${t("mobile.safety.medical.loggedBody", { first })}${d.access.window ? ` ${t("mobile.safety.medical.closesAt", { time: time(d.access.window.closesAt) })}` : ""}`}
                </Callout>
              ) : null}

              <MedicalCardView card={card} heldBack={d.cardScope === "emergency"} />

              {d.canEdit ? (
                <Button
                  testID="medical.edit"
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
