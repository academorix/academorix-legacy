import type { ChildSummary } from "@academorix/api";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { Text, View } from "react-native";

import { ProgrammeTag } from "@/components/brand/programme-tag";
import { SportSurface } from "@/components/brand/sport-surface";
import { MEMBERSHIP } from "@/components/status";
import { Avatar } from "@/components/ui/avatar";
import { Pill } from "@/components/ui/pill";
import { Eyebrow } from "@/components/ui/typography";
import { AttendanceRing } from "@/components/viz/attendance-ring";
import { primarySportKey, sportTheme } from "@/lib/sport-theme";

/** A child at a glance: who, how old, which team(s), membership state and attendance. */
export function ChildCard({ child, width }: { child: ChildSummary; width?: number }) {
  const { athlete, age, enrollments, membership, attendanceRate } = child;
  const teams = enrollments.map((e) => e.team.name).join(" · ");
  const sports = [...new Set(enrollments.map((e) => e.sportKey))];
  const m = membership ? MEMBERSHIP[membership.status] : null;
  const pct = attendanceRate === null ? null : Math.round(attendanceRate);
  // Each child carries their own sport's surface (their first team's sport); palette unchanged.
  const theme = sportTheme(primarySportKey(enrollments));
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${athlete.firstName} ${athlete.lastName}, ${age}, ${teams || "no team"}${m ? `, membership ${m.label}` : ""}${pct !== null ? `, attendance ${pct}%` : ""}`}
      onPress={() => router.push({ pathname: "/players/[id]", params: { id: athlete.id } })}
      style={width ? { width } : undefined}
      className="gap-3 overflow-hidden rounded-md border border-border bg-surface p-4"
    >
      <SportSurface pattern={theme.pattern} opacity={0.6} />
      <View className="flex-row items-center gap-3">
        <Avatar
          firstName={athlete.firstName}
          lastName={athlete.lastName}
          photoUrl={athlete.photoUrl}
          seed={athlete.id}
          size="lg"
        />
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={1} className="font-heading-semibold text-lg text-foreground">
            {athlete.firstName}
          </Text>
          <Text className="font-body text-sm text-muted">Age {age}</Text>
        </View>
      </View>
      <Text numberOfLines={1} className="font-body-medium text-sm text-foreground">
        {teams || "Not in a team yet"}
      </Text>
      {sports.length ? (
        <View className="flex-row flex-wrap gap-1.5">
          {sports.map((s) => (
            <ProgrammeTag key={s} sportKey={s} />
          ))}
        </View>
      ) : null}
      <View className="flex-row items-end justify-between">
        {m ? <Pill label={m.label} tone={m.tone} /> : <Pill label="No membership" />}
        {pct !== null ? (
          <View className="items-center gap-1">
            <AttendanceRing rate={pct} size={56} />
            <Eyebrow>Attendance</Eyebrow>
          </View>
        ) : null}
      </View>
    </PressableFeedback>
  );
}
