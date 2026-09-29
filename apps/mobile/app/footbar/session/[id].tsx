import type { EptsTimelineView, WearableSessionDetail } from "@academorix/api";
import { useWearableSession } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, Hourglass, Link2 } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum, Title } from "@/components/ui/typography";
import { SpeedMeter } from "@/components/viz/speed-meter";
import { ACTIVITY } from "@/components/wearables/labels";
import { SplitsChart } from "@/components/wearables/splits-chart";
import {
  formatDistance,
  formatDuration,
  formatPercent,
  formatSpeed,
} from "@/components/wearables/units";
import { longDate, time, timeRange } from "@/lib/format";

const PHASE: Record<string, string> = {
  beg: "Kick-off",
  ht: "Half-time",
  pp: "Second half",
  end: "Full time",
};

/**
 * One imported Footbar session: header, stat grid, 5-minute splits and — when a coach has
 * already fetched it from the console — the match timeline. Mobile never triggers the paid
 * EPTS fetch.
 */
export default function FootbarSession() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useWearableSession(id as Id<"wearableSession">);
  return (
    <QueryState query={q}>
      {(d) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: "" }} />
          <Header d={d} />
          <Stats d={d} />
          <Section title="Distance every 5 minutes">
            <Card>
              {d.metrics.splits.length ? (
                <SplitsChart splits={d.metrics.splits} />
              ) : (
                <Text className="font-body text-sm text-muted">No splits for this session.</Text>
              )}
            </Card>
          </Section>
          {d.epts ? <Timeline epts={d.epts} /> : null}
        </Screen>
      )}
    </QueryState>
  );
}

function Header({ d }: { d: WearableSessionDetail }) {
  const ev = d.matchedEvent;
  return (
    <Card className="gap-3">
      <View className="gap-1">
        <Title className="text-2xl leading-7">{d.title}</Title>
        <Text className="font-body text-sm text-muted">
          {d.athleteName} · {longDate(d.startsAt)} · {timeRange(d.startsAt, d.endsAt)}
        </Text>
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Pill label={ACTIVITY[d.activity]} />
        {d.position ? <Pill label={d.position} /> : null}
        {ev ? (
          <Pill label={d.matchLabel} tone="success" icon={Link2} />
        ) : (
          <Pill label="Own training" />
        )}
      </View>
      {ev ? (
        <PressableFeedback
          accessibilityRole="button"
          accessibilityLabel={`Open ${ev.title}, ${ev.teamName}`}
          onPress={() => router.push({ pathname: "/events/[id]", params: { id: ev.id } })}
          className="flex-row items-center justify-between rounded-md bg-surface-secondary px-3 py-2.5"
        >
          <Text numberOfLines={1} className="flex-1 font-body text-sm text-foreground">
            {ev.teamName} · {ev.title}
          </Text>
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </PressableFeedback>
      ) : null}
    </Card>
  );
}

function Stats({ d }: { d: WearableSessionDetail }) {
  const m = d.metrics;
  const items: { label: string; value: string }[] = [
    { label: "Distance", value: formatDistance(m.distanceM) },
    { label: "Duration", value: formatDuration(m.playingTimeS ?? m.durationS) },
    { label: "HSR+", value: formatDistance(m.hsrPlusM) },
    { label: "Sprints", value: String(m.sprintCount) },
    { label: "Top sprint", value: formatSpeed(m.maxSprintSpeedMps) },
    { label: "Avg sprint", value: formatSpeed(m.avgSprintSpeedMps) },
    { label: "Shots", value: String(m.shotCount) },
    { label: "Hardest shot", value: formatSpeed(m.maxShotSpeedMps) },
    { label: "Passes", value: String(m.passCount) },
    { label: "Activity", value: formatPercent(m.activityPct) },
  ];
  if (d.activity === "match" && m.rating !== null)
    items.push({ label: "Rating", value: `${m.rating.toFixed(1)} / 5` });
  return (
    <Section title="Stats">
      <View className="flex-row flex-wrap overflow-hidden rounded-md border border-border bg-surface">
        {items.map((s) => (
          <View
            key={s.label}
            accessible
            accessibilityLabel={`${s.label}: ${s.value}`}
            className="w-1/2 gap-0.5 border-b border-border px-4 py-3"
          >
            <Text className="font-body text-xs text-muted">{s.label}</Text>
            <DataNum className="text-lg">{s.value}</DataNum>
          </View>
        ))}
      </View>
    </Section>
  );
}

function Timeline({ epts }: { epts: EptsTimelineView }) {
  if (epts.status === "preparing" || !epts.summary)
    return (
      <Section title="Match timeline">
        <View className="flex-row items-center gap-2 px-1">
          <Icon as={Hourglass} size={16} color="muted" />
          <Text className="font-body text-sm text-muted">Footbar is preparing the timeline.</Text>
        </View>
      </Section>
    );
  const s = epts.summary;
  const longest = Math.max(1, ...s.speedBands.map((b) => b.seconds));
  return (
    <Section title="Match timeline">
      <Card className="gap-4">
        <View className="gap-2.5">
          {s.speedBands.map((b) => (
            <View
              key={b.key}
              accessible
              accessibilityLabel={`${b.label}: ${formatDuration(b.seconds)}, ${formatDistance(b.meters)}`}
              className="flex-row items-center gap-3"
            >
              <Text numberOfLines={1} className="w-24 font-body text-sm text-foreground">
                {b.label}
              </Text>
              <View className="flex-1">
                <SpeedMeter value={b.seconds / longest} height={8} />
              </View>
              <DataNum className="w-14 text-right text-sm">{formatDuration(b.seconds)}</DataNum>
            </View>
          ))}
        </View>
        <View className="flex-row gap-6">
          <Mini label="Top speed" value={formatSpeed(s.maxSpeedMps)} />
          <Mini label="Hard accelerations" value={String(s.highAccCount)} />
          <Mini label="Hard stops" value={String(s.highDecCount)} />
        </View>
        {s.phases.length ? (
          <View className="gap-1.5">
            <Text className="font-body-semibold text-sm text-foreground">Phases</Text>
            {s.phases.map((p) => (
              <View key={`${p.phase}-${p.at}`} className="flex-row justify-between">
                <Text className="font-body text-sm text-foreground">
                  {PHASE[p.phase] ?? p.phase}
                </Text>
                <DataNum className="text-sm text-muted">{time(p.at)}</DataNum>
              </View>
            ))}
          </View>
        ) : null}
        {s.shots.length ? (
          <View className="gap-1.5">
            <Text className="font-body-semibold text-sm text-foreground">
              Shots · {s.shots.length}
            </Text>
            {s.shots.map((sh, i) => (
              <View key={`${sh.at}-${i}`} className="flex-row justify-between">
                <DataNum className="text-sm text-muted">{time(sh.at)}</DataNum>
                <DataNum className="text-sm">{formatSpeed(sh.speedMps)}</DataNum>
              </View>
            ))}
          </View>
        ) : null}
        <Text className="font-body text-xs text-muted">Requested by {epts.requestedBy}</Text>
      </Card>
    </Section>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <View className="gap-0.5">
      <Text className="font-body text-xs text-muted">{label}</Text>
      <DataNum className="text-base">{value}</DataNum>
    </View>
  );
}
