import { useEmergencyBroadcast } from "@academorix/api/react";
import type { EmergencyKind } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { Callout } from "@/src/components/safety/callout";
import { RollCallPeople } from "@/src/components/safety/roll-call-people";
import { RollCallSummary } from "@/src/components/safety/roll-call-summary";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

const KIND: Record<EmergencyKind, AcademorixMessageKey> = {
  weather: "mobile.safety.kind.emergency.weather",
  lightning: "mobile.safety.kind.emergency.lightning",
  facility: "mobile.safety.kind.emergency.facility",
  security: "mobile.safety.kind.emergency.security",
  other: "mobile.safety.kind.emergency.other",
};

/**
 * Live emergency roll-call (polls every 5s): progress, need-help first, then who the alert could
 * not reach (ACA-2251: "Not delivered" with the reason, so staff phone them), then who hasn't
 * answered, safe, and reached another way. Closing (and confirming the not-delivered) is in the
 * console; this app has no close action. Calm: the figures update in place, nothing animates.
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
          const reached = b.recipients.filter((r) => r.ack?.status === "reached");
          // Not delivered (server's answer) is shown on its own; the rest of "not answered" below.
          const undelivered = rc.pending.filter((r) => r.delivery === "not_delivered");
          const waiting = rc.pending.filter((r) => r.delivery !== "not_delivered");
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

              <RollCallSummary
                rollCall={rc}
                safeCount={safe.length}
                waitingCount={waiting.length}
                undeliveredCount={undelivered.length}
                live={!b.closedAt}
              />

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

              {undelivered.length ? (
                <Section
                  title={t("mobile.safety.rollCall.notDeliveredSection", {
                    count: undelivered.length,
                  })}
                >
                  <Callout
                    tone="warning"
                    title={t("mobile.safety.rollCall.notDeliveredTitle", {
                      count: undelivered.length,
                    })}
                  >
                    {t("mobile.safety.rollCall.notDeliveredHint")}
                  </Callout>
                  <RollCallPeople people={undelivered} kind="undelivered" />
                </Section>
              ) : null}

              <Section
                title={t("mobile.safety.rollCall.notAnsweredSection", { count: waiting.length })}
              >
                {waiting.length ? (
                  <RollCallPeople people={waiting} kind="pending" />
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

              {reached.length ? (
                <Section
                  title={t("mobile.safety.rollCall.reachedSection", { count: reached.length })}
                >
                  <RollCallPeople people={reached} kind="reached" />
                </Section>
              ) : null}
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
