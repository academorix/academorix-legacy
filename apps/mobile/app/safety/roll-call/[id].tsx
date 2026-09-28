import { useEmergencyBroadcast } from "@academorix/api/react";
import { EMERGENCY_KIND_LABELS, type EmergencyRecipient } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { CircleCheck, Clock, LifeBuoy } from "lucide-react-native";
import { Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { splitName } from "@/components/safety/labels";
import { Avatar } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { DataNum, Title } from "@/components/ui/typography";
import { time } from "@/lib/format";

const ROLE: Record<EmergencyRecipient["role"], string> = {
  guardian: "Guardian",
  staff: "Staff",
  athlete: "Athlete",
};

/** Live emergency roll-call (polls every 5s): progress, need-help first, then who hasn't answered. */
export default function RollCallScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useEmergencyBroadcast(id);
  return (
    <>
      <Stack.Screen options={{ title: "Roll-call" }} />
      <QueryState query={q}>
        {(b) => {
          const rc = b.rollCall;
          const needHelp = b.recipients.filter((r) => r.ack?.status === "need_help");
          const safe = b.recipients.filter((r) => r.ack?.status === "safe");
          const pct = Math.round(rc.rate * 100);
          return (
            <Screen onRefresh={() => q.refetch()}>
              <View className="gap-1">
                <Pill
                  label={EMERGENCY_KIND_LABELS[b.kind]}
                  tone={b.closedAt ? "neutral" : "danger"}
                />
                <Title>{b.title}</Title>
                <Text className="font-body text-base text-foreground">{b.message}</Text>
                <Text className="font-body text-xs text-muted">
                  {b.sentByName} · {time(b.sentAt)}
                  {b.sessions.length ? ` · ${b.sessions.map((s) => s.title).join(", ")}` : ""}
                  {b.closedAt ? ` · closed ${time(b.closedAt)}` : ""}
                </Text>
              </View>

              <View
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={`${rc.acknowledged} of ${rc.total} answered, ${rc.needHelp} need help, ${rc.pending.length} not answered yet`}
                accessibilityValue={{ min: 0, max: rc.total, now: rc.acknowledged }}
                className="gap-3 rounded-md border border-border bg-surface p-4"
              >
                <View className="flex-row items-end justify-between">
                  <DataNum className="text-4xl leading-[44px]">
                    {rc.acknowledged}
                    <Text className="font-body text-lg text-muted">/{rc.total}</Text>
                  </DataNum>
                  <Text className="font-body-semibold text-sm text-muted">{pct}% answered</Text>
                </View>
                <View className="h-2.5 flex-row overflow-hidden rounded-full bg-surface-secondary">
                  <View
                    className="bg-success"
                    style={{ width: `${rc.total ? (safe.length / rc.total) * 100 : 0}%` }}
                  />
                  <View
                    className="bg-danger"
                    style={{ width: `${rc.total ? (rc.needHelp / rc.total) * 100 : 0}%` }}
                  />
                </View>
                <View className="flex-row flex-wrap gap-2">
                  <Pill label={`${safe.length} safe`} tone="success" />
                  <Pill
                    label={`${rc.needHelp} need help`}
                    tone={rc.needHelp ? "danger" : "neutral"}
                    icon={rc.needHelp ? undefined : LifeBuoy}
                  />
                  <Pill
                    label={`${rc.pending.length} waiting`}
                    tone={rc.pending.length ? "warning" : "neutral"}
                    icon={Clock}
                  />
                </View>
                {!b.closedAt ? (
                  <Text className="font-body text-xs text-muted">
                    Updates live every 5 seconds.
                  </Text>
                ) : null}
              </View>

              {needHelp.length ? (
                <Section title="Need help">
                  <Callout
                    tone="danger"
                    role="alert"
                    title={`${needHelp.length} ${needHelp.length === 1 ? "person needs" : "people need"} help`}
                  >
                    Contact them first.
                  </Callout>
                  <List people={needHelp} kind="help" />
                </Section>
              ) : null}

              <Section title={`Not answered · ${rc.pending.length}`}>
                {rc.pending.length ? (
                  <List people={rc.pending} kind="pending" />
                ) : (
                  <Text className="px-1 font-body text-muted">Everyone has answered.</Text>
                )}
              </Section>

              {safe.length ? (
                <Section title={`Safe · ${safe.length}`}>
                  <List people={safe} kind="safe" />
                </Section>
              ) : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}

function List({
  people,
  kind,
}: {
  people: readonly EmergencyRecipient[];
  kind: "help" | "pending" | "safe";
}) {
  return (
    <View className="overflow-hidden rounded-md border border-border bg-surface">
      {people.map((p, i) => {
        const { firstName, lastName } = splitName(p.name);
        const status = kind === "help" ? "Needs help" : kind === "safe" ? "Safe" : "Not answered";
        return (
          <View
            key={p.userId}
            accessible
            accessibilityLabel={`${p.name}, ${ROLE[p.role]}, ${status}${p.ack ? ` at ${time(p.ack.at)}` : ""}${p.ack?.note ? `. ${p.ack.note}` : ""}`}
            className={`flex-row items-center gap-3 px-4 py-3 ${i ? "border-t border-border" : ""} ${kind === "help" ? "bg-danger-soft" : ""}`}
          >
            <Avatar firstName={firstName} lastName={lastName} size="sm" seed={p.userId} />
            <View className="flex-1">
              <Text className="font-body-semibold text-base text-foreground">{p.name}</Text>
              <Text className="font-body text-xs text-muted">
                {ROLE[p.role]}
                {p.ack ? ` · ${time(p.ack.at)}` : ""}
                {p.ack?.note ? ` · “${p.ack.note}”` : ""}
              </Text>
            </View>
            <Icon
              as={kind === "help" ? LifeBuoy : kind === "safe" ? CircleCheck : Clock}
              size={18}
              color={
                kind === "help"
                  ? "danger-soft-foreground"
                  : kind === "safe"
                    ? "success-soft-foreground"
                    : "muted"
              }
            />
          </View>
        );
      })}
    </View>
  );
}
