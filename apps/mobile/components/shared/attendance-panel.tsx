import type { AthleteDetail } from "@academorix/api";
import { Text, View } from "react-native";

import { Card } from "@/components/ui/section";
import { Eyebrow } from "@/components/ui/typography";
import { AttendanceRing } from "@/components/viz/attendance-ring";
import { Sparkline } from "@/components/viz/sparkline";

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
  const trend = attendanceTrend(recent);
  const attended = recent.filter(
    (r) => r.attendance === "present" || r.attendance === "late",
  ).length;
  const recorded = recent.filter((r) => r.attendance !== null && r.attendance !== "excused").length;
  return (
    <Card className="flex-row items-center gap-4">
      <AttendanceRing rate={rate} size={76} />
      <View className="flex-1 gap-2">
        <Eyebrow>Attendance</Eyebrow>
        {trend.length > 1 ? (
          <Sparkline
            values={trend}
            height={36}
            accessibilityLabel={`Attendance across the last ${trend.length} sessions, now ${Math.round(trend[trend.length - 1] ?? 0)} percent`}
          />
        ) : null}
        <Text className="font-body text-sm text-muted">
          {recorded === 0
            ? "No sessions recorded yet."
            : `Attended ${attended} of the last ${recorded} sessions.`}
        </Text>
      </View>
    </Card>
  );
}
