import type { EventSummary } from "@academorix/api";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { sessionRowSpoken } from "@/src/components/coach/session-row-model";
import { ConflictBanner } from "@/src/components/schedule/conflict-banner";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { DataNum } from "@/src/components/ui/typography";
import { RsvpBar } from "@/src/components/viz/rsvp-bar";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { dateTile, timeRange } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf } from "@/src/functions/programme.function";

const OUTCOME = {
  win: "mobile.event.detail.outcome.win",
  draw: "mobile.event.detail.outcome.draw",
  loss: "mobile.event.detail.outcome.loss",
} as const;

/**
 * One session on the coach's Today and schedule: the programme stripe on the start edge, the date
 * tile, the title, the team, the time and the venue; a cancelled or played session says so in a
 * word and an icon on the end side, and an open one shows the replies as a bar with the counts
 * written out below it. Opens the event (or selects it into the tablet detail pane through
 * `onPress`). The bar and the counts sit under the row, outside its press target.
 */
export function CoachSessionRow({
  summary,
  onPress,
  selected = false,
}: {
  summary: EventSummary;
  /** Overrides the default push to `/events/[id]` (tablet master/detail selects instead). */
  onPress?: () => void;
  selected?: boolean;
}) {
  const { t } = useI18n();
  const { event, team, rsvp } = summary;
  const cfg = localizedSport(t, event.sportKey);
  const kindLabel = event.kind === "match" ? cfg.terminology.event : cfg.terminology.training;
  const cancelled = event.status === "cancelled";
  const tile = dateTile(event.startsAt);
  const when = timeRange(event.startsAt, event.endsAt);
  const result = event.result;

  const status = cancelled ? (
    <Pill label={t("mobile.event.detail.cancelled")} tone="danger" />
  ) : result ? (
    <Pill
      label={`${t(OUTCOME[result.outcome])} ${result.ours}–${result.theirs}`}
      tone={result.outcome === "win" ? "success" : result.outcome === "loss" ? "danger" : "neutral"}
    />
  ) : (
    <Icon as={ChevronRight} mirror size={18} color="muted" />
  );

  return (
    <StripeRow
      testID={`coach.session.${event.id}`}
      programme={programmeOf(event.sportKey)}
      title={event.title}
      subtitle={`${team.name} · ${when} · ${event.venue}`}
      subtitleLines={2}
      selected={selected}
      accessibilityLabel={sessionRowSpoken({
        kind: kindLabel,
        title: event.title,
        team: team.name,
        sport: cfg.name,
        when,
        venue: event.venue,
        cancelled: cancelled ? t("mobile.event.detail.cancelled") : null,
        result: result
          ? t("mobile.event.detail.resultA11y", {
              outcome: t(OUTCOME[result.outcome]),
              ours: result.ours,
              theirs: result.theirs,
              hasOpponent: event.opponent ? "yes" : "no",
              opponent: event.opponent ?? "",
            })
          : null,
      })}
      accessibilityHint={t("mobile.schedule.row.openHint")}
      onPress={
        onPress ?? (() => router.push({ pathname: "/events/[id]", params: { id: event.id } }))
      }
      leading={
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="w-11 items-center gap-0.5 rounded-sm bg-surface-secondary py-1.5"
        >
          <Text className="font-body-semibold text-[10px] uppercase text-muted">
            {tile.weekday}
          </Text>
          <DataNum className="text-lg leading-6">{tile.day}</DataNum>
          <Text className="font-body-semibold text-[10px] uppercase text-muted">{tile.month}</Text>
        </View>
      }
      trailing={status}
      footer={
        !cancelled && !result ? (
          <View className="gap-2">
            <ConflictBanner compact conflicts={summary.conflicts} />
            <RsvpBar rsvp={rsvp} legend={false} />
            <Text className="font-body text-xs text-muted">
              {t("mobile.eventCard.rsvpCounts", {
                going: rsvp.confirmed,
                awaiting: rsvp.pending,
                notGoing: rsvp.declined,
              })}
            </Text>
          </View>
        ) : undefined
      }
    />
  );
}
