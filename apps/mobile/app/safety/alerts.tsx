import type { EmergencyAlertView } from "@academorix/api";
import { useAcknowledgeEmergency, useMyEmergencyAlerts } from "@academorix/api/react";
import { EMERGENCY_KIND_LABELS, type AckStatus } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Stack } from "expo-router";
import { Button, Spinner, useToast } from "heroui-native";
import { CircleCheck, LifeBuoy, Megaphone } from "lucide-react-native";
import { Text, View } from "react-native";

import { errorText } from "@/components/safety/labels";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { dayLabel, time } from "@/lib/format";

/** Emergency alerts for my children's sessions — each open one asks "I'm safe" / "Need help". */
export default function AlertsScreen() {
  const q = useMyEmergencyAlerts();
  return (
    <>
      <Stack.Screen options={{ title: "Emergency alerts" }} />
      <QueryState query={q}>
        {(alerts) => {
          if (alerts.length === 0)
            return (
              <Empty
                icon={Megaphone}
                title="No alerts"
                description="You'll be alerted here if the academy sends an emergency message."
              />
            );
          const open = alerts.filter((a) => !a.closedAt);
          const closed = alerts.filter((a) => a.closedAt);
          return (
            <Screen onRefresh={() => q.refetch()}>
              {open.length ? (
                <Section title="Open">
                  <View className="gap-3">
                    {open.map((a) => (
                      <AlertCard key={a.id} alert={a} />
                    ))}
                  </View>
                </Section>
              ) : null}
              {closed.length ? (
                <Section title="Closed">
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
              ? { variant: "success", label: "Thanks — the academy knows you're safe" }
              : {
                  variant: "warning",
                  label: "Help requested",
                  description: "The academy has been told and will contact you.",
                },
          );
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: "Couldn't send your answer",
            description: errorText(e),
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
        accessibilityLabel={`${EMERGENCY_KIND_LABELS[a.kind]}: ${a.title}. ${a.message}. Sent by ${a.sentByName} at ${time(a.sentAt)}.`}
        className="gap-1.5"
      >
        <View className="flex-row flex-wrap items-center gap-2">
          <Pill
            label={EMERGENCY_KIND_LABELS[a.kind]}
            tone={open ? "danger" : "neutral"}
            icon={open ? undefined : null}
          />
          {!open ? <Pill label="Closed" tone="neutral" /> : null}
        </View>
        <Text className="font-heading-semibold text-lg text-foreground">{a.title}</Text>
        <Text className="font-body text-base text-foreground">{a.message}</Text>
        <Text className="font-body text-xs text-muted">
          {a.sentByName} · {dayLabel(a.sentAt)} {time(a.sentAt)}
          {a.athleteNames.length ? ` · about ${a.athleteNames.join(", ")}` : ""}
        </Text>
      </View>

      {a.myAck ? (
        <View
          accessible
          accessibilityLabel={`Your answer: ${a.myAck.status === "safe" ? "I'm safe" : "Need help"}, at ${time(a.myAck.at)}`}
          className="flex-row items-center gap-2"
        >
          <Pill
            label={a.myAck.status === "safe" ? "You said: I'm safe" : "You asked for help"}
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
              Please answer so the academy can account for everyone.
            </Text>
          ) : null}
          <View className="flex-row gap-2">
            <Button
              className="flex-1"
              variant={a.myAck?.status === "safe" ? "secondary" : "primary"}
              isDisabled={ack.isPending || a.myAck?.status === "safe"}
              onPress={() => answer("safe")}
              accessibilityLabel="I'm safe"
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
              <Button.Label className="font-body-semibold">I'm safe</Button.Label>
            </Button>
            <Button
              className="flex-1"
              variant="danger"
              isDisabled={ack.isPending || a.myAck?.status === "need_help"}
              onPress={() => answer("need_help")}
              accessibilityLabel="Need help"
            >
              <Button.Label className="font-body-semibold">Need help</Button.Label>
            </Button>
          </View>
        </View>
      ) : null}
    </View>
  );
}
