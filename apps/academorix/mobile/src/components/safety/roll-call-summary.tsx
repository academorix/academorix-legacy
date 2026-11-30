/*
 * The roll-call count: how many of everyone have answered, a two-part bar (safe, needs help), and
 * three pills with words and icons, plus a fourth when the alert could not reach someone (ACA-2251:
 * "not delivered", counted apart from "waiting"). The number and the bar do not animate (an
 * emergency screen is calm and live: the poll just moves the figures); the progress value is also
 * read out.
 */
import type { EmergencyBroadcastView } from "@academorix/api";
import { BellOff, Clock, LifeBuoy } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pill } from "@/src/components/ui/pill";
import { DataNum } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";

export function RollCallSummary({
  rollCall: rc,
  safeCount,
  waitingCount,
  undeliveredCount,
  live,
}: {
  rollCall: EmergencyBroadcastView["rollCall"];
  safeCount: number;
  /** Not answered and not "not delivered" (those have their own pill). */
  waitingCount: number;
  undeliveredCount: number;
  live: boolean;
}) {
  const { t } = useI18n();
  // An alert that reached nobody is not "100% answered": say so (an empty audience reads as unknown).
  const nobody = rc.total === 0;
  const pct = Math.round(rc.rate * 100);
  return (
    <View
      testID="rollCall.summary"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t("mobile.safety.rollCall.progressA11y", {
        answered: rc.acknowledged,
        total: rc.total,
        needHelp: rc.needHelp,
        pending: rc.pending.length,
      })}
      accessibilityValue={{ min: 0, max: Math.max(rc.total, 1), now: rc.acknowledged }}
      className="gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <View className="flex-row items-end justify-between">
        <DataNum className="text-4xl leading-[44px]">
          {rc.acknowledged}
          <Text className="font-body text-lg text-muted">/{rc.total}</Text>
        </DataNum>
        <Text
          testID={nobody ? "rollCall.nobody" : undefined}
          className={`font-body-semibold text-sm ${nobody ? "text-danger" : "text-muted"}`}
        >
          {nobody
            ? t("mobile.safety.rollCall.noRecipients")
            : t("mobile.safety.rollCall.answeredPct", { pct })}
        </Text>
      </View>
      <View className="h-2.5 flex-row overflow-hidden rounded-full bg-surface-secondary">
        <View
          className="bg-success"
          style={{ width: `${rc.total ? (safeCount / rc.total) * 100 : 0}%` }}
        />
        <View
          className="bg-danger"
          style={{ width: `${rc.total ? (rc.needHelp / rc.total) * 100 : 0}%` }}
        />
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Pill
          rowHeight
          label={t("mobile.safety.rollCall.safeCount", { count: safeCount })}
          tone="success"
        />
        <Pill
          rowHeight
          label={t("mobile.safety.rollCall.needHelpCount", { count: rc.needHelp })}
          tone={rc.needHelp ? "danger" : "neutral"}
          icon={rc.needHelp ? undefined : LifeBuoy}
        />
        <Pill
          rowHeight
          label={t("mobile.safety.rollCall.waitingCount", { count: waitingCount })}
          tone={waitingCount ? "warning" : "neutral"}
          icon={Clock}
        />
        {undeliveredCount ? (
          <Pill
            rowHeight
            label={t("mobile.safety.rollCall.notDeliveredCount", { count: undeliveredCount })}
            tone="warning"
            icon={BellOff}
          />
        ) : null}
      </View>
      {live ? (
        <Text className="font-body text-xs text-muted">{t("mobile.safety.rollCall.liveNote")}</Text>
      ) : null}
    </View>
  );
}
