import type { TeamSummary } from "@academorix/api";
import { router } from "expo-router";
import { ChevronRight, MapPin } from "lucide-react-native";
import { PressableFeedback } from "heroui-native";
import { Text, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { Pictogram } from "@/src/components/brand/pictogram";
import { ProgrammeTag } from "@/src/components/brand/programme-tag";
import { programmeTone } from "@/src/components/brand/programme-tone";
import { COACH_ROLE_KEY, LEVEL_KEY } from "@/src/components/coach/labels";
import { CountUp } from "@/src/components/ui/count-up";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { SpeedBars } from "@/src/components/ui/speed-bars";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { dayLabel, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf, sportPictogram } from "@/src/functions/programme.function";

/**
 * One team on the coach's Roster tab (kit: stripe row): the programme stripe on the start edge,
 * the sport tile, the team name with its sport, age group and level, and the places filled as a
 * number that counts up once. The role, branch, a bar of places filled and the next session sit
 * under the row, outside its press target (the next session is its own target, to the session).
 * The row opens the team, or selects it into the tablet detail pane through `onPress`. The server
 * sends the counts; nothing is worked out here beyond the fill.
 */
export function RosterTeamRow({
  s,
  onPress,
  selected = false,
}: {
  s: TeamSummary;
  /** Tablet master/detail: select into the detail pane instead of pushing the team route. */
  onPress?: () => void;
  selected?: boolean;
}) {
  const { t } = useI18n();
  const { team } = s;
  const cfg = localizedSport(t, team.sportKey);
  const tone = programmeTone(team.sportKey);
  const fill = useCSSVariable(tone.colorVar);
  const next = s.nextEvent;
  const nextKind = next
    ? next.event.kind === "match"
      ? cfg.terminology.event
      : cfg.terminology.training
    : null;
  const percent = team.capacity > 0 ? (s.athleteCount / team.capacity) * 100 : 0;
  const nextWhen = next ? `${dayLabel(next.event.startsAt)} ${time(next.event.startsAt)}` : "";

  return (
    <StripeRow
      testID={`roster.team.${team.id}`}
      programme={programmeOf(team.sportKey)}
      title={team.name}
      subtitle={`${cfg.name} · ${team.ageGroup} · ${t(LEVEL_KEY[team.level])}`}
      subtitleLines={2}
      selected={selected}
      accessibilityLabel={t("mobile.coach.roster.cardA11y", {
        team: team.name,
        sport: cfg.name,
        ageGroup: team.ageGroup,
        count: s.athleteCount,
        capacity: team.capacity,
      })}
      accessibilityHint={t("mobile.coach.roster.openHint")}
      onPress={onPress ?? (() => router.push({ pathname: "/teams/[id]", params: { id: team.id } }))}
      leading={
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className={`size-12 items-center justify-center rounded-md ${tone.soft}`}
        >
          <Pictogram name={sportPictogram(team.sportKey)} size={32} />
        </View>
      }
      trailing={
        <View className="flex-row items-center gap-1.5">
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="flex-row items-baseline gap-0.5"
          >
            <CountUp value={s.athleteCount} className="text-2xl" />
            <Text className="font-body-semibold text-sm text-muted">{`/${team.capacity}`}</Text>
          </View>
          <Icon as={ChevronRight} mirror size={18} color="muted" />
        </View>
      }
      footer={
        <View className="gap-3">
          <View className="flex-row flex-wrap items-center gap-1.5">
            <ProgrammeTag sportKey={team.sportKey} />
            <Pill
              rowHeight
              label={t(COACH_ROLE_KEY[s.role])}
              tone={s.role === "head_coach" ? "accent" : "neutral"}
            />
            {team.status === "archived" ? (
              <Pill rowHeight label={t("mobile.coach.roster.archived")} />
            ) : null}
            <View className="flex-row items-center gap-1">
              <Icon as={MapPin} size={13} color="muted" />
              <Text className="font-body text-xs text-muted">{s.branchName}</Text>
            </View>
          </View>
          <SpeedBars
            testID={`roster.team.${team.id}.places`}
            value={percent}
            {...(typeof fill === "string" ? { color: fill } : {})}
            label={t("mobile.coach.roster.placesFilled", {
              count: s.athleteCount,
              capacity: team.capacity,
            })}
          />
          {next ? (
            <PressableFeedback
              testID={`roster.team.${team.id}.next`}
              accessibilityRole="button"
              accessibilityLabel={t("mobile.coach.roster.nextA11y", {
                kind: nextKind ?? "",
                title: next.event.title,
                when: nextWhen,
              })}
              onPress={() =>
                router.push({ pathname: "/events/[id]", params: { id: next.event.id } })
              }
              className="min-h-11 flex-row items-center gap-2 overflow-hidden rounded-sm bg-surface-secondary px-3"
            >
              <PressableFeedback.Highlight />
              <Pictogram name="session" size={16} color="muted" />
              <Text numberOfLines={2} className="flex-1 font-body text-sm text-foreground">
                <Text className="font-body-semibold">{nextKind}</Text>
                {` · ${nextWhen} · ${next.event.title}`}
              </Text>
              <Icon as={ChevronRight} mirror size={16} color="muted" />
            </PressableFeedback>
          ) : (
            <View className="min-h-11 flex-row items-center gap-2 rounded-sm bg-surface-secondary px-3">
              <Pictogram name="session" size={16} color="muted" />
              <Text className="flex-1 font-body text-sm text-muted">
                {t("mobile.coach.roster.nothingScheduled")}
              </Text>
            </View>
          )}
        </View>
      }
    />
  );
}
