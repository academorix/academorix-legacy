import type { EptsTimelineView, WearableSessionDetail } from "@academorix/api";
import { useWearableSession } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { ChevronRight, Hourglass, Link2 } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { CountUp } from "@/src/components/ui/count-up";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { DataNum } from "@/src/components/ui/typography";
import { SpeedMeter } from "@/src/components/viz/speed-meter";
import { ACTIVITY } from "@/src/components/wearables/labels";
import { SplitsChart } from "@/src/components/wearables/splits-chart";
import {
  formatDistance,
  formatDuration,
  formatPercent,
  formatSpeed,
} from "@/src/components/wearables/units";
import { longDate, time, timeRange } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

const PHASE: Record<string, AcademorixMessageKey> = {
  beg: "mobile.footbar.phase.beg",
  ht: "mobile.footbar.phase.ht",
  pp: "mobile.footbar.phase.pp",
  end: "mobile.footbar.phase.end",
};

/**
 * One imported Footbar session: header, stat grid, 5-minute splits and — when a coach has
 * already fetched it from the console — the match timeline. Mobile never triggers the paid
 * EPTS fetch. A poster opens it (activity, title); counts (sprints, shots, passes) count up once,
 * every other figure is plain; sections arrive in order.
 */
export default function FootbarSession() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useWearableSession(id as Id<"wearableSession">);
  return (
    <QueryState query={q} title={t("mobile.queryState.title.wearables")}>
      {(d) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: "" }} />
          <ToneGlow testID="footbar.session.glow" />
          <HeroPoster
            index={0}
            testID="footbar.session.poster"
            eyebrow={t(ACTIVITY[d.activity])}
            title={d.title}
          />
          <Rise index={1}>
            <Header d={d} />
          </Rise>
          <Rise index={2}>
            <Stats d={d} />
          </Rise>
          <Rise index={3}>
            <Section title={t("mobile.footbar.session.splitsTitle")}>
              <Card>
                {d.metrics.splits.length ? (
                  <SplitsChart splits={d.metrics.splits} />
                ) : (
                  <Empty compact pictogram="report" title={t("mobile.footbar.session.noSplits")} />
                )}
              </Card>
            </Section>
          </Rise>
          {d.epts ? (
            <Rise index={4}>
              <Timeline epts={d.epts} />
            </Rise>
          ) : null}
        </Screen>
      )}
    </QueryState>
  );
}

function Header({ d }: { d: WearableSessionDetail }) {
  const { t } = useI18n();
  const ev = d.matchedEvent;
  return (
    <Card className="gap-3">
      <Text className="font-body text-sm text-muted">
        {d.athleteName} · {longDate(d.startsAt)} · {timeRange(d.startsAt, d.endsAt)}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        <Pill label={t(ACTIVITY[d.activity])} />
        {d.position ? <Pill label={d.position} /> : null}
        {ev ? (
          <Pill label={d.matchLabel} tone="success" icon={Link2} />
        ) : (
          <Pill label={t("mobile.footbar.ownTraining")} />
        )}
      </View>
      {ev ? (
        <PressableScale
          testID="footbar.session.event"
          accessibilityRole="button"
          accessibilityLabel={t("mobile.footbar.session.openEvent", {
            title: ev.title,
            team: ev.teamName,
          })}
          onPress={() => router.push({ pathname: "/events/[id]", params: { id: ev.id } })}
          className="min-h-11 flex-row items-center justify-between rounded-md bg-surface-secondary px-3 py-2.5"
        >
          <Text numberOfLines={1} className="flex-1 font-body text-sm text-foreground">
            {ev.teamName} · {ev.title}
          </Text>
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </PressableScale>
      ) : null}
    </Card>
  );
}

function Stats({ d }: { d: WearableSessionDetail }) {
  const { t } = useI18n();
  const m = d.metrics;
  const items: { label: string; value: string; count?: number }[] = [
    { label: t("mobile.footbar.stat.distance"), value: formatDistance(m.distanceM) },
    {
      label: t("mobile.footbar.stat.duration"),
      value: formatDuration(m.playingTimeS ?? m.durationS),
    },
    { label: t("mobile.footbar.stat.hsrPlus"), value: formatDistance(m.hsrPlusM) },
    { label: t("mobile.footbar.stat.sprints"), value: String(m.sprintCount), count: m.sprintCount },
    { label: t("mobile.footbar.stat.topSprint"), value: formatSpeed(m.maxSprintSpeedMps) },
    { label: t("mobile.footbar.stat.avgSprint"), value: formatSpeed(m.avgSprintSpeedMps) },
    { label: t("mobile.footbar.stat.shots"), value: String(m.shotCount), count: m.shotCount },
    { label: t("mobile.footbar.stat.hardestShot"), value: formatSpeed(m.maxShotSpeedMps) },
    { label: t("mobile.footbar.stat.passes"), value: String(m.passCount), count: m.passCount },
    { label: t("mobile.footbar.stat.activity"), value: formatPercent(m.activityPct) },
  ];
  if (d.activity === "match" && m.rating !== null)
    items.push({
      label: t("mobile.footbar.stat.rating"),
      value: t("mobile.footbar.stat.ratingValue", { rating: m.rating.toFixed(1) }),
    });
  return (
    <Section title={t("mobile.footbar.session.stats")}>
      <View className="flex-row flex-wrap overflow-hidden rounded-md border border-border bg-surface">
        {items.map((s) => (
          <View
            key={s.label}
            accessible
            accessibilityLabel={t("mobile.footbar.session.statLabel", {
              label: s.label,
              value: s.value,
            })}
            className="w-1/2 gap-0.5 border-b border-border px-4 py-3"
          >
            <Text className="font-body text-xs text-muted">{s.label}</Text>
            {s.count !== undefined ? (
              <CountUp value={s.count} className="text-xl leading-6" />
            ) : (
              <DataNum className="text-lg">{s.value}</DataNum>
            )}
          </View>
        ))}
      </View>
    </Section>
  );
}

function Timeline({ epts }: { epts: EptsTimelineView }) {
  const { t } = useI18n();
  if (epts.status === "preparing" || !epts.summary)
    return (
      <Section title={t("mobile.footbar.timeline.title")}>
        <View className="flex-row items-center gap-2 px-1">
          <Icon as={Hourglass} size={16} color="muted" />
          <Text className="font-body text-sm text-muted">
            {t("mobile.footbar.timeline.preparing")}
          </Text>
        </View>
      </Section>
    );
  const s = epts.summary;
  const longest = Math.max(1, ...s.speedBands.map((b) => b.seconds));
  return (
    <Section title={t("mobile.footbar.timeline.title")}>
      <Card className="gap-4">
        <View className="gap-2.5">
          {s.speedBands.map((b) => (
            <View
              key={b.key}
              accessible
              accessibilityLabel={t("mobile.footbar.timeline.bandLabel", {
                label: b.label,
                duration: formatDuration(b.seconds),
                distance: formatDistance(b.meters),
              })}
              className="flex-row items-center gap-3"
            >
              <Text numberOfLines={1} className="w-24 font-body text-sm text-foreground">
                {b.label}
              </Text>
              <View className="flex-1">
                <SpeedMeter value={b.seconds / longest} height={8} />
              </View>
              <DataNum className="w-14 text-end text-sm">{formatDuration(b.seconds)}</DataNum>
            </View>
          ))}
        </View>
        <View className="flex-row gap-6">
          <Mini label={t("mobile.footbar.timeline.topSpeed")} value={formatSpeed(s.maxSpeedMps)} />
          <Mini label={t("mobile.footbar.timeline.hardAcc")} value={String(s.highAccCount)} />
          <Mini label={t("mobile.footbar.timeline.hardStops")} value={String(s.highDecCount)} />
        </View>
        {s.phases.length ? (
          <View className="gap-1.5">
            <Text className="font-body-semibold text-sm text-foreground">
              {t("mobile.footbar.timeline.phases")}
            </Text>
            {s.phases.map((p) => (
              <View key={`${p.phase}-${p.at}`} className="flex-row justify-between">
                <Text className="font-body text-sm text-foreground">
                  {PHASE[p.phase] ? t(PHASE[p.phase]!) : p.phase}
                </Text>
                <DataNum className="text-sm text-muted">{time(p.at)}</DataNum>
              </View>
            ))}
          </View>
        ) : null}
        {s.shots.length ? (
          <View className="gap-1.5">
            <Text className="font-body-semibold text-sm text-foreground">
              {t("mobile.footbar.timeline.shots", { count: s.shots.length })}
            </Text>
            {s.shots.map((sh, i) => (
              <View key={`${sh.at}-${i}`} className="flex-row justify-between">
                <DataNum className="text-sm text-muted">{time(sh.at)}</DataNum>
                <DataNum className="text-sm">{formatSpeed(sh.speedMps)}</DataNum>
              </View>
            ))}
          </View>
        ) : null}
        <Text className="font-body text-xs text-muted">
          {t("mobile.footbar.timeline.requestedBy", { name: epts.requestedBy })}
        </Text>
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
