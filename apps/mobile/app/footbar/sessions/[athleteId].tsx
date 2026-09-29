import type { WearableSessionRow } from "@academorix/api";
import { useWearableSessions } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, Link2 } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { ACTIVITY, weekHeading, weekKey } from "@/components/wearables/labels";
import { formatDistance, formatSpeed } from "@/components/wearables/units";
import { dayLabel, time } from "@/lib/format";

/** One athlete's imported Footbar sessions, newest first, grouped by week. */
export default function FootbarSessions() {
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useWearableSessions({ athleteId });
  return (
    <QueryState query={q}>
      {(rows) => {
        const first = rows[0]?.athleteName.split(" ")[0];
        const sorted = [...rows].sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
        const weeks = new Map<string, WearableSessionRow[]>();
        for (const r of sorted) {
          const k = weekKey(r.startsAt);
          weeks.set(k, [...(weeks.get(k) ?? []), r]);
        }
        return (
          <Screen onRefresh={q.refetch}>
            <Stack.Screen options={{ title: first ? `${first}'s sessions` : "Footbar sessions" }} />
            {sorted.length === 0 ? (
              <Empty
                illustration="empty-week"
                title="No sessions yet"
                description="Sessions appear here after the next Footbar sync."
              />
            ) : (
              [...weeks.values()].map((list) => (
                <Section key={weekKey(list[0]!.startsAt)} title={weekHeading(list[0]!.startsAt)}>
                  <View className="overflow-hidden rounded-md border border-border bg-surface">
                    {list.map((r, i) => (
                      <SessionRow key={r.id} r={r} first={i === 0} />
                    ))}
                  </View>
                </Section>
              ))
            )}
          </Screen>
        );
      }}
    </QueryState>
  );
}

function SessionRow({ r, first }: { r: WearableSessionRow; first: boolean }) {
  const matched = r.match.kind === "event";
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${r.title}, ${dayLabel(r.startsAt)} ${time(r.startsAt)}, ${matched ? `matched to ${r.matchLabel}` : "own training"}. ${formatDistance(r.distanceM)}, ${r.sprintCount} sprints, top speed ${formatSpeed(r.maxSprintSpeedMps)}`}
      onPress={() => router.push({ pathname: "/footbar/session/[id]", params: { id: r.id } })}
      className={`gap-2 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <View className="flex-row items-center gap-2">
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
            {r.title}
          </Text>
          <Text className="font-body text-xs text-muted">
            {dayLabel(r.startsAt)} · {time(r.startsAt)} · {ACTIVITY[r.activity]}
          </Text>
        </View>
        <Icon as={ChevronRight} mirror size={16} color="muted" />
      </View>
      <View className="flex-row flex-wrap items-center gap-2">
        {matched ? (
          <Pill label={r.matchLabel} tone="success" icon={Link2} />
        ) : (
          <Pill label="Own training" />
        )}
      </View>
      <View className="flex-row gap-5">
        <Stat label="Distance" value={formatDistance(r.distanceM)} />
        <Stat label="Sprints" value={String(r.sprintCount)} />
        <Stat label="Top speed" value={formatSpeed(r.maxSprintSpeedMps)} />
      </View>
    </PressableFeedback>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="gap-0.5">
      <Text className="font-body text-xs text-muted">{label}</Text>
      <DataNum className="text-sm">{value}</DataNum>
    </View>
  );
}
