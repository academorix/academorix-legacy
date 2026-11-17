import { useEmergencyBroadcast } from "@academorix/api/react";
import type { EmergencyKind } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { RollCallPeople } from "@/components/safety/roll-call-people";
import { RollCallSummary } from "@/components/safety/roll-call-summary";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { Title } from "@/components/ui/typography";
import { useIsOnline } from "@/lib/connectivity";
import { time } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

const KIND: Record<EmergencyKind, AcademorixMessageKey> = {
  weather: "mobile.safety.kind.emergency.weather",
  lightning: "mobile.safety.kind.emergency.lightning",
  facility: "mobile.safety.kind.emergency.facility",
  security: "mobile.safety.kind.emergency.security",
  other: "mobile.safety.kind.emergency.other",
};

/**
 * Live emergency roll-call (polls every 5s): progress, need-help first, then who hasn't answered.
 * Calm: the figures update in place, nothing animates.
 */
export default function RollCallScreen() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useEmergencyBroadcast(id);
  const online = useIsOnline();
  // The figures on screen are the last good read: say so when the poll fails or the phone is offline.
  const stale = (q.isRefetchError || !online) && q.dataUpdatedAt > 0;
  return (
    <>
      <Stack.Screen options={{ title: t("mobile.header.rollCall") }} />
      <QueryState query={q} title={t("mobile.queryState.title.rollCall")}>
        {(b) => {
          const rc = b.rollCall;
          const needHelp = b.recipients.filter((r) => r.ack?.status === "need_help");
          const safe = b.recipients.filter((r) => r.ack?.status === "safe");
          return (
            <Screen testID="rollCall.root" onRefresh={() => q.refetch()}>
              <View className="gap-2">
                <View className="flex-row">
                  <Pill
                    label={t(KIND[b.kind])}
                    tone={b.closedAt ? "neutral" : "danger"}
                    rowHeight
                  />
                </View>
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

              {stale ? (
                <Text
                  testID="rollCall.stale"
                  accessibilityLiveRegion="polite"
                  className="px-1 font-body text-sm text-muted"
                >
                  {t("mobile.safety.state.updatedRetrying", {
                    time: time(new Date(q.dataUpdatedAt).toISOString()),
                  })}
                </Text>
              ) : null}

              <RollCallSummary rollCall={rc} safeCount={safe.length} live={!b.closedAt} />

              {needHelp.length ? (
                <Section title={t("mobile.safety.rollCall.needHelpSection")}>
                  <Callout
                    tone="danger"
                    role="alert"
                    testID="rollCall.needHelp"
                    title={t("mobile.safety.rollCall.needHelpTitle", { count: needHelp.length })}
                  >
                    {t("mobile.safety.rollCall.contactFirst")}
                  </Callout>
                  <RollCallPeople people={needHelp} kind="help" />
                </Section>
              ) : null}

              <Section
                title={t("mobile.safety.rollCall.notAnsweredSection", { count: rc.pending.length })}
              >
                {rc.pending.length ? (
                  <RollCallPeople people={rc.pending} kind="pending" />
                ) : (
                  <Text testID="rollCall.allAnswered" className="px-1 font-body text-muted">
                    {t("mobile.safety.rollCall.everyoneAnswered")}
                  </Text>
                )}
              </Section>

              {safe.length ? (
                <Section title={t("mobile.safety.rollCall.safeSection", { count: safe.length })}>
                  <RollCallPeople people={safe} kind="safe" />
                </Section>
              ) : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
