import type { WearableSessionRow } from "@academorix/api";
import { useWearableSessions } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { ChevronRight, Link2 } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { DataNum } from "@/src/components/ui/typography";
import { ACTIVITY, weekHeading, weekKey } from "@/src/components/wearables/labels";
import { formatDistance, formatSpeed } from "@/src/components/wearables/units";
import { dayLabel, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * One athlete's imported Footbar sessions, newest first, grouped by week. A tone pool opens the
 * screen; each session is a stripe card whose numbers are plain (they never animate).
 */
export default function FootbarSessions() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useWearableSessions({ athleteId });
  return (
    <QueryState query={q} title={t("mobile.queryState.title.wearables")}>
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
            <Stack.Screen
              options={{
                title: first
                  ? t("mobile.footbar.sessions.titleNamed", { name: first })
                  : t("mobile.footbar.sessions.title"),
              }}
            />
            <ToneGlow testID="footbar.sessions.glow" />
            {sorted.length === 0 ? (
              <Empty
                illustration="empty-week"
                title={t("mobile.footbar.sessions.emptyTitle")}
                description={t("mobile.footbar.sessions.emptyDescription")}
              />
            ) : (
              [...weeks.values()].map((list, wi) => (
                <Rise key={weekKey(list[0]!.startsAt)} index={wi}>
                  <Section title={weekHeading(t, list[0]!.startsAt)}>
                    <View className="gap-2.5">
                      {list.map((r) => (
                        <SessionRow key={r.id} r={r} />
                      ))}
                    </View>
                  </Section>
                </Rise>
              ))
            )}
          </Screen>
        );
      }}
    </QueryState>
  );
}

function SessionRow({ r }: { r: WearableSessionRow }) {
  const { t } = useI18n();
  const matched = r.match.kind === "event";
  return (
    <PressableScale
      testID={`footbar.session.${r.id}`}
      accessibilityRole="button"
      accessibilityLabel={t("mobile.footbar.sessions.rowLabel", {
        title: r.title,
        when: `${dayLabel(r.startsAt)} ${time(r.startsAt)}`,
        match: matched
          ? t("mobile.footbar.sessions.matchedTo", { label: r.matchLabel })
          : t("mobile.footbar.sessions.ownTrainingLower"),
        distance: formatDistance(r.distanceM),
        sprints: r.sprintCount,
        topSpeed: formatSpeed(r.maxSprintSpeedMps),
      })}
      onPress={() => router.push({ pathname: "/footbar/session/[id]", params: { id: r.id } })}
    >
      <StripeRow
        testID={`footbar.session.${r.id}.card`}
        title={r.title}
        subtitle={`${dayLabel(r.startsAt)} · ${time(r.startsAt)} · ${t(ACTIVITY[r.activity])}`}
        trailing={<Icon as={ChevronRight} mirror size={16} color="muted" />}
      >
        <View className="flex-row flex-wrap items-center gap-2">
          {matched ? (
            <Pill label={r.matchLabel} tone="success" icon={Link2} />
          ) : (
            <Pill label={t("mobile.footbar.ownTraining")} />
          )}
        </View>
        <View className="flex-row gap-5">
          <Stat label={t("mobile.footbar.stat.distance")} value={formatDistance(r.distanceM)} />
          <Stat label={t("mobile.footbar.stat.sprints")} value={String(r.sprintCount)} />
          <Stat
            label={t("mobile.footbar.timeline.topSpeed")}
            value={formatSpeed(r.maxSprintSpeedMps)}
          />
        </View>
      </StripeRow>
    </PressableScale>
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
