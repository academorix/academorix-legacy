import type { EmergencyAlertView } from "@academorix/api";
import { useAcknowledgeEmergency, useMyEmergencyAlerts } from "@academorix/api/react";
import type { AckStatus, EmergencyKind } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { Stack } from "expo-router";
import { Button, Spinner } from "heroui-native";
import { CircleCheck, LifeBuoy, Megaphone } from "lucide-react-native";
import { Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { errorText } from "@/components/safety/labels";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { dayLabel, time } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

const KIND_KEYS: Record<EmergencyKind, AcademorixMessageKey> = {
  weather: "mobile.safety.alerts.kind.weather",
  lightning: "mobile.safety.alerts.kind.lightning",
  facility: "mobile.safety.alerts.kind.facility",
  security: "mobile.safety.alerts.kind.security",
  other: "mobile.safety.alerts.kind.other",
};

/** Emergency alerts for my children's sessions — each open one asks "I'm safe" / "Need help". */
export default function AlertsScreen() {
  const { t } = useI18n();
  const q = useMyEmergencyAlerts();
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.alerts.title") }} />
      <QueryState query={q}>
        {(alerts) => {
          if (alerts.length === 0)
            return (
              <Empty
                icon={Megaphone}
                title={t("mobile.safety.alerts.emptyTitle")}
                description={t("mobile.safety.alerts.emptyBody")}
              />
            );
          const open = alerts.filter((a) => !a.closedAt);
          const closed = alerts.filter((a) => a.closedAt);
          return (
            <Screen onRefresh={() => q.refetch()}>
              {open.length ? (
                <Section title={t("mobile.labels.case.open")}>
                  <View className="gap-3">
                    {open.map((a) => (
                      <AlertCard key={a.id} alert={a} />
                    ))}
                  </View>
                </Section>
              ) : null}
              {closed.length ? (
                <Section title={t("mobile.labels.case.closed")}>
                  <View className="gap-3">
                    {closed.map((a) => (
                      <AlertCard key={a.id} alert={a} />
                    ))}
                  </View>
                </Section>
              ) : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}

function AlertCard({ alert: a }: { alert: EmergencyAlertView }) {
  const { t } = useI18n();
  const ack = useAcknowledgeEmergency();
  const { toast } = useToast();
  const open = !a.closedAt;
  const needsAnswer = open && !a.myAck;

  const answer = (status: AckStatus) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    ack.mutate(
      { broadcastId: a.id, status },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(
            status === "safe"
              ? Haptics.NotificationFeedbackType.Success
              : Haptics.NotificationFeedbackType.Warning,
          );
          toast.show(
            status === "safe"
              ? { variant: "success", label: t("mobile.safety.alerts.safeToast") }
              : {
                  variant: "warning",
                  label: t("mobile.safety.alerts.helpTitle"),
                  description: t("mobile.safety.alerts.helpBody"),
                },
          );
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.safety.alerts.answerFailed"),
            description: errorText(t, e),
          });
        },
      },
    );
  };

  return (
    <View
      className={`gap-3 rounded-md border p-4 ${needsAnswer ? "border-danger bg-danger-soft" : "border-border bg-surface"}`}
    >
      <View
        accessible
        accessibilityRole={needsAnswer ? "alert" : undefined}
        accessibilityLabel={t("mobile.safety.alerts.a11y", {
          kind: t(KIND_KEYS[a.kind]),
          title: a.title,
          message: a.message,
          sender: a.sentByName,
          time: time(a.sentAt),
        })}
        className="gap-1.5"
      >
        <View className="flex-row flex-wrap items-center gap-2">
          <Pill
            label={t(KIND_KEYS[a.kind])}
            tone={open ? "danger" : "neutral"}
            icon={open ? undefined : null}
          />
          {!open ? <Pill label={t("mobile.labels.case.closed")} tone="neutral" /> : null}
        </View>
        <Text className="font-heading-semibold text-lg text-foreground">{a.title}</Text>
        <Text className="font-body text-base text-foreground">{a.message}</Text>
        <Text className="font-body text-xs text-muted">
          {a.athleteNames.length
            ? t("mobile.safety.alerts.metaAbout", {
                sender: a.sentByName,
                when: `${dayLabel(a.sentAt)} ${time(a.sentAt)}`,
                names: a.athleteNames.join(", "),
              })
            : t("mobile.safety.alerts.meta", {
                sender: a.sentByName,
                when: `${dayLabel(a.sentAt)} ${time(a.sentAt)}`,
              })}
        </Text>
      </View>

      {a.myAck ? (
        <View
          accessible
          accessibilityLabel={t("mobile.safety.alerts.yourAnswer", {
            answer:
              a.myAck.status === "safe"
                ? t("mobile.safety.alerts.imSafe")
                : t("mobile.safety.alerts.needHelp"),
            time: time(a.myAck.at),
          })}
          className="flex-row items-center gap-2"
        >
          <Pill
            label={
              a.myAck.status === "safe"
                ? t("mobile.safety.alerts.youSaidSafe")
                : t("mobile.safety.alerts.youAskedHelp")
            }
            tone={a.myAck.status === "safe" ? "success" : "warning"}
            icon={a.myAck.status === "safe" ? CircleCheck : LifeBuoy}
          />
          <Text className="font-body text-xs text-muted">{time(a.myAck.at)}</Text>
        </View>
      ) : null}

      {open ? (
        <View className="gap-2">
          {needsAnswer ? (
            <Text className="font-body-semibold text-sm text-danger-soft-foreground">
              {t("mobile.safety.alerts.pleaseAnswer")}
            </Text>
          ) : null}
          <View className="flex-row gap-2">
            <Button
              className="flex-1"
              variant={a.myAck?.status === "safe" ? "secondary" : "primary"}
              isDisabled={ack.isPending || a.myAck?.status === "safe"}
              onPress={() => answer("safe")}
              accessibilityLabel={t("mobile.safety.alerts.imSafe")}
            >
              {ack.isPending ? (
                <Spinner size="sm" />
              ) : (
                <Icon
                  as={CircleCheck}
                  size={16}
                  color={a.myAck?.status === "safe" ? "foreground" : "accent-foreground"}
                />
              )}
              <Button.Label className="font-body-semibold">
                {t("mobile.safety.alerts.imSafe")}
              </Button.Label>
            </Button>
            <Button
              className="flex-1"
              variant="danger"
              isDisabled={ack.isPending || a.myAck?.status === "need_help"}
              onPress={() => answer("need_help")}
              accessibilityLabel={t("mobile.safety.alerts.needHelp")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.safety.alerts.needHelp")}
              </Button.Label>
            </Button>
          </View>
        </View>
      ) : null}
    </View>
  );
}
