import { useEmergencyBroadcast } from "@academorix/api/react";
import { avatarRoleFor, type EmergencyKind, type EmergencyRecipient } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { CircleCheck, Clock, LifeBuoy } from "lucide-react-native";
import { Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { splitName } from "@/components/safety/labels";
import { StaffAvatar } from "@/components/ui/staff-avatar";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { DataNum, Title } from "@/components/ui/typography";
import { time } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

const ROLE: Record<EmergencyRecipient["role"], AcademorixMessageKey> = {
  guardian: "mobile.safety.rollCall.role.guardian",
  staff: "mobile.safety.rollCall.role.staff",
  athlete: "mobile.safety.rollCall.role.athlete",
};

const KIND: Record<EmergencyKind, AcademorixMessageKey> = {
  weather: "mobile.safety.kind.emergency.weather",
  lightning: "mobile.safety.kind.emergency.lightning",
  facility: "mobile.safety.kind.emergency.facility",
  security: "mobile.safety.kind.emergency.security",
  other: "mobile.safety.kind.emergency.other",
};

/** Live emergency roll-call (polls every 5s): progress, need-help first, then who hasn't answered. */
export default function RollCallScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useEmergencyBroadcast(id);
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.rollCall") }} />
      <QueryState query={q}>
        {(b) => {
          const rc = b.rollCall;
          const needHelp = b.recipients.filter((r) => r.ack?.status === "need_help");
          const safe = b.recipients.filter((r) => r.ack?.status === "safe");
          const pct = Math.round(rc.rate * 100);
          return (
            <Screen onRefresh={() => q.refetch()}>
              <View className="gap-1">
                <Pill label={t(KIND[b.kind])} tone={b.closedAt ? "neutral" : "danger"} />
                <Title>{b.title}</Title>
                <Text className="font-body text-base text-foreground">{b.message}</Text>
                <Text className="font-body text-xs text-muted">
                  {[
                    `${b.sentByName} · ${time(b.sentAt)}`,
                    b.sessions.length ? b.sessions.map((s) => s.title).join(", ") : null,
                    b.closedAt
                      ? t("mobile.safety.rollCall.closed", { time: time(b.closedAt) })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>

              <View
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={t("mobile.safety.rollCall.progressA11y", {
                  answered: rc.acknowledged,
                  total: rc.total,
                  needHelp: rc.needHelp,
                  pending: rc.pending.length,
                })}
                accessibilityValue={{ min: 0, max: rc.total, now: rc.acknowledged }}
                className="gap-3 rounded-md border border-border bg-surface p-4"
              >
                <View className="flex-row items-end justify-between">
                  <DataNum className="text-4xl leading-[44px]">
                    {rc.acknowledged}
                    <Text className="font-body text-lg text-muted">/{rc.total}</Text>
                  </DataNum>
                  <Text className="font-body-semibold text-sm text-muted">
                    {t("mobile.safety.rollCall.answeredPct", { pct })}
                  </Text>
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
                  <Pill
                    label={t("mobile.safety.rollCall.safeCount", { count: safe.length })}
                    tone="success"
                  />
                  <Pill
                    label={t("mobile.safety.rollCall.needHelpCount", { count: rc.needHelp })}
                    tone={rc.needHelp ? "danger" : "neutral"}
                    icon={rc.needHelp ? undefined : LifeBuoy}
                  />
                  <Pill
                    label={t("mobile.safety.rollCall.waitingCount", { count: rc.pending.length })}
                    tone={rc.pending.length ? "warning" : "neutral"}
                    icon={Clock}
                  />
                </View>
                {!b.closedAt ? (
                  <Text className="font-body text-xs text-muted">
                    {t("mobile.safety.rollCall.liveNote")}
                  </Text>
                ) : null}
              </View>

              {needHelp.length ? (
                <Section title={t("mobile.safety.rollCall.needHelpSection")}>
                  <Callout
                    tone="danger"
                    role="alert"
                    title={t("mobile.safety.rollCall.needHelpTitle", { count: needHelp.length })}
                  >
                    {t("mobile.safety.rollCall.contactFirst")}
                  </Callout>
                  <List people={needHelp} kind="help" />
                </Section>
              ) : null}

              <Section
                title={t("mobile.safety.rollCall.notAnsweredSection", { count: rc.pending.length })}
              >
                {rc.pending.length ? (
                  <List people={rc.pending} kind="pending" />
                ) : (
                  <Text className="px-1 font-body text-muted">
                    {t("mobile.safety.rollCall.everyoneAnswered")}
                  </Text>
                )}
              </Section>

              {safe.length ? (
                <Section title={t("mobile.safety.rollCall.safeSection", { count: safe.length })}>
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
  const { t } = useI18n();
  return (
    <View className="overflow-hidden rounded-md border border-border bg-surface">
      {people.map((p, i) => {
        const { firstName, lastName } = splitName(p.name);
        const status = t(
          kind === "help"
            ? "mobile.safety.rollCall.statusHelp"
            : kind === "safe"
              ? "mobile.safety.rollCall.statusSafe"
              : "mobile.safety.rollCall.statusPending",
        );
        return (
          <View
            key={p.userId}
            accessible
            accessibilityLabel={t("mobile.safety.rollCall.personA11y", {
              name: p.name,
              role: t(ROLE[p.role]),
              status,
              hasTime: p.ack ? "yes" : "no",
              time: p.ack ? time(p.ack.at) : "",
              hasNote: p.ack?.note ? "yes" : "no",
              note: p.ack?.note ?? "",
            })}
            className={`flex-row items-center gap-3 px-4 py-3 ${i ? "border-t border-border" : ""} ${kind === "help" ? "bg-danger-soft" : ""}`}
          >
            <StaffAvatar
              userId={p.userId}
              role={avatarRoleFor(p.role)}
              firstName={firstName}
              lastName={lastName}
              size="sm"
              seed={p.userId}
            />
            <View className="flex-1">
              <Text className="font-body-semibold text-base text-foreground">{p.name}</Text>
              <Text className="font-body text-xs text-muted">
                {t(ROLE[p.role])}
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
