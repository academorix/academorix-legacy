import type { AthleteDetail } from "@academorix/api";
import { Text, View } from "react-native";

import { Card } from "@/components/ui/section";
import { Eyebrow } from "@/components/ui/typography";
import { useT } from "@/lib/i18n";
import { AttendanceRing } from "@/components/viz/attendance-ring";
import { TrendChart } from "@/components/viz/trend-chart";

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

/** Attendance ring + the trend across recent sessions, written out as well as drawn. */
export function AttendancePanel({ rate, recent }: { rate: number | null; recent: Recent }) {
  const t = useT();
  const trend = attendanceTrend(recent);
  const attended = recent.filter(
    (r) => r.attendance === "present" || r.attendance === "late",
  ).length;
  const recorded = recent.filter((r) => r.attendance !== null && r.attendance !== "excused").length;
  return (
    <Card className="flex-row items-center gap-4">
      <AttendanceRing rate={rate} size={76} />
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
        {/* MOB-031: the ring is the all-time rate, this line the recent list; never "none" next to a rate. */}
        {recorded === 0 && rate !== null ? null : (
          <Text className="font-body text-sm text-muted">
            {recorded === 0
              ? t("mobile.attendance.panel.none")
              : t("mobile.attendance.panel.summary", { attended, recorded })}
          </Text>
        )}
      </View>
    </Card>
  );
}
