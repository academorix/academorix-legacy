import type { AthleteDetail } from "@academorix/api";
import { Text, View } from "react-native";

import { CountUp } from "@/src/components/ui/count-up";
import { ProgressRing } from "@/src/components/ui/progress-ring";
import { Card } from "@/src/components/ui/section";
import { useToneColour } from "@/src/components/ui/use-tone-colour";
import { Eyebrow } from "@/src/components/ui/typography";
import { useT } from "@/src/components/i18n/i18n";
import { TrendChart } from "@/src/components/viz/trend-chart";

type Recent = AthleteDetail["recent"];

/**
 * The attendance rate after each recorded session, oldest first — present and late count as
 * attended, excused sessions are left out.
 */
export function attendanceTrend(recent: Recent): number[] {
  const marks = [...recent]
    .filter((r) => r.attendance !== null && r.attendance !== "excused")
    .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt));
  let attended = 0;
  return marks.map((r, i) => {
    if (r.attendance === "present" || r.attendance === "late") attended++;
    return (attended / (i + 1)) * 100;
  });
}

/**
 * Attendance ring (fills once, the whole percent counts up once) + the trend across recent
 * sessions, written out as well as drawn. The ring wears the child's programme tone when the
 * caller knows it; without one it is the accent. Nothing recorded: the track alone and a dash.
 */
export function AttendancePanel({
  rate,
  recent,
  programme,
}: {
  rate: number | null;
  recent: Recent;
  /** A sport key or programme name for the ring's tone; none = the accent. */
  programme?: string | null;
}) {
  const t = useT();
  const colour = useToneColour(programme);
  const trend = attendanceTrend(recent);
  const attended = recent.filter(
    (r) => r.attendance === "present" || r.attendance === "late",
  ).length;
  const recorded = recent.filter((r) => r.attendance !== null && r.attendance !== "excused").length;
  const pct = rate === null ? null : Math.max(0, Math.min(100, Math.round(rate)));
  return (
    <Card className="flex-row items-center gap-4">
      <ProgressRing
        value={pct ?? 0}
        color={colour}
        size={64}
        label={t("mobile.viz.attendance")}
        valueHidden={pct === null}
        testID="progress.attendance.ring"
      >
        {pct === null ? (
          <Text className="font-display text-xl text-muted">—</Text>
        ) : (
          <View className="flex-row items-baseline">
            <CountUp value={pct} className="text-xl leading-6" />
            <Text className="font-body-bold text-xs text-muted">%</Text>
          </View>
        )}
      </ProgressRing>
      <View className="flex-1 gap-2">
        <Eyebrow>{t("mobile.viz.attendance")}</Eyebrow>
        {trend.length > 1 ? (
          <TrendChart
            values={trend}
            height={36}
            accessibilityLabel={t("mobile.viz.attendanceTrend", {
              count: trend.length,
              pct: Math.round(trend[trend.length - 1] ?? 0),
            })}
          />
        ) : null}
        {recorded === 0 ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.athleteProfile.glance.none")}
          </Text>
        ) : (
          <View
            accessible
            accessibilityLabel={t("mobile.athleteProfile.glance.a11y", { attended, recorded })}
            className="flex-row flex-wrap items-baseline gap-1.5"
          >
            <CountUp value={attended} className="text-lg leading-6" />
            <Text className="flex-shrink font-body text-sm text-muted">
              {t("mobile.athleteProfile.glance.of", { recorded })}
            </Text>
          </View>
        )}
      </View>
    </Card>
  );
}
