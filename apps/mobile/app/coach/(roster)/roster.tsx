import type { TeamSummary } from "@academorix/api";
import { useMyTeams } from "@academorix/api/react";
import { sport } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, MapPin } from "lucide-react-native";
import { Text, View } from "react-native";

import { COACH_ROLE, LEVEL } from "@/components/coach/labels";
import { Pictogram } from "@/components/brand/pictogram";
import { ProgrammeTag } from "@/components/brand/programme-tag";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { DataNum } from "@/components/ui/typography";
import { SpeedMeter } from "@/components/viz/speed-meter";
import { dayLabel, time } from "@/lib/format";
import { sportPictogram } from "@/lib/programme";

function TeamCard({ s }: { s: TeamSummary }) {
  const { team } = s;
  const cfg = sport(team.sportKey);
  const next = s.nextEvent;
  const nextKind = next
    ? next.event.kind === "match"
      ? cfg.terminology.event
      : cfg.terminology.training
    : null;
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${team.name}, ${cfg.name}, ${team.ageGroup}, ${s.athleteCount} of ${team.capacity} athletes`}
      onPress={() => router.push({ pathname: "/teams/[id]", params: { id: team.id } })}
      className="gap-3 rounded-md border border-border bg-surface p-4"
    >
      <View className="flex-row items-center gap-3">
        <View className="size-12 items-center justify-center rounded-md bg-surface-secondary">
          <Pictogram name={sportPictogram(team.sportKey)} size={32} />
        </View>
        <View className="flex-1">
          <Text numberOfLines={1} className="font-heading-semibold text-lg text-foreground">
            {team.name}
          </Text>
          <Text className="font-body text-sm text-muted">
            {cfg.name} · {team.ageGroup} · {LEVEL[team.level]}
          </Text>
        </View>
        <Icon as={ChevronRight} size={18} color="muted" />
      </View>

      <View className="flex-row flex-wrap items-center gap-1.5">
        <ProgrammeTag sportKey={team.sportKey} />
        <Pill label={COACH_ROLE[s.role]} tone={s.role === "head_coach" ? "accent" : "neutral"} />
        {team.status === "archived" ? <Pill label="Archived" /> : null}
      </View>

      <View className="gap-1.5">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-1.5">
            <Pictogram name="athlete" size={16} color="muted" />
            <DataNum className="text-sm">
              {s.athleteCount}/{team.capacity}
            </DataNum>
            <Text className="font-body text-sm text-muted">
              {cfg.terminology.squad.toLowerCase()}
            </Text>
          </View>
          <View className="flex-row items-center gap-1">
            <Icon as={MapPin} size={13} color="muted" />
            <Text className="font-body text-xs text-muted">{s.branchName}</Text>
          </View>
        </View>
        <SpeedMeter
          value={team.capacity > 0 ? s.athleteCount / team.capacity : 0}
          accessibilityLabel={`${s.athleteCount} of ${team.capacity} places filled`}
        />
      </View>

      <View className="flex-row items-center gap-2 rounded-sm bg-surface-secondary px-3 py-2.5">
        <Pictogram name="session" size={16} color="muted" />
        {next ? (
          <Text numberOfLines={1} className="flex-1 font-body text-sm text-foreground">
            <Text className="font-body-semibold">{nextKind}</Text> · {dayLabel(next.event.startsAt)}{" "}
            {time(next.event.startsAt)} · {next.event.title}
          </Text>
        ) : (
          <Text className="flex-1 font-body text-sm text-muted">Nothing scheduled</Text>
        )}
      </View>
    </PressableFeedback>
  );
}

/** Roster — the teams (squads) this coach is assigned to; each opens its roster. */
export default function CoachRoster() {
  const q = useMyTeams();
  return (
    <QueryState query={q}>
      {(teams) =>
        teams.length ? (
          <Screen onRefresh={q.refetch}>
            <View className="gap-3">
              {teams.map((s) => (
                <TeamCard key={s.team.id} s={s} />
              ))}
            </View>
          </Screen>
        ) : (
          <Empty
            illustration="team-pennant"
            title="No teams yet"
            description="When you're assigned to a team it will appear here."
          />
        )
      }
    </QueryState>
  );
}
