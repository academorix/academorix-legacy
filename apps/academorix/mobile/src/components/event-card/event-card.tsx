import type { EventSummary } from "@academorix/api";
import { router } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { MapPin, Repeat } from "lucide-react-native";
import { Text, View } from "react-native";

import { dateTile, timeRange } from "@/src/functions/format.function";
import { eventCardSpoken } from "@/src/components/event-card-model/event-card-model";

import { Pictogram } from "@/src/components/brand/pictogram";
import { ConflictBanner } from "@/src/components/schedule/conflict-banner";
import { PersonAvatar } from "@/src/components/ui/person-avatar";
import { DataNum } from "@/src/components/ui/typography";
import { RsvpBar } from "@/src/components/viz/rsvp-bar";
import { PROGRAMMES, programmeOf, sportPictogram } from "@/src/functions/programme.function";
import { siblingColour } from "@/src/functions/sibling.function";

import { RSVP } from "../status/status";
import { Icon } from "../ui/icon";
import { Pill } from "../ui/pill";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";

const OUTCOME = {
  win: "mobile.event.detail.outcome.win",
  draw: "mobile.event.detail.outcome.draw",
  loss: "mobile.event.detail.outcome.loss",
} as const;

/**
 * The event row every persona uses. Wording comes from the sport registry
 * (Match vs Meet) — never from a branch on the sport's name.
 * `mode="family"` shows the caller's own children's RSVPs; `"coach"` shows counts.
 */
export function EventCard({
  summary,
  mode,
  onPress,
  selected = false,
}: {
  summary: EventSummary;
  mode: "coach" | "family" | "athlete";
  /** Overrides the default push to `/events/[id]` (tablet master/detail selects instead). */
  onPress?: () => void;
  /** Highlights the card as the one shown in a tablet detail pane. */
  selected?: boolean;
}) {
  const { t } = useI18n();
  const { event, team, rsvp, mine } = summary;
  const cfg = localizedSport(t, event.sportKey);
  const tile = dateTile(event.startsAt);
  const cancelled = event.status === "cancelled";
  const kindLabel = event.kind === "match" ? cfg.terminology.event : cfg.terminology.training;

  const programme = PROGRAMMES[programmeOf(event.sportKey)];

  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={eventCardSpoken({
        kind: kindLabel,
        title: event.title,
        team: team.name,
        sport: cfg.name,
        when: timeRange(event.startsAt, event.endsAt),
        venue: event.venue,
        cancelled: cancelled ? t("mobile.event.detail.cancelled") : null,
        result:
          !cancelled && event.result
            ? `${t(OUTCOME[event.result.outcome])} ${event.result.ours}–${event.result.theirs}`
            : null,
      })}
      accessibilityState={selected ? { selected: true } : undefined}
      onPress={
        onPress ?? (() => router.push({ pathname: "/events/[id]", params: { id: event.id } }))
      }
      className={`flex-row overflow-hidden rounded-md border bg-surface ${selected ? "border-link" : "border-border"}`}
    >
      {/* Calendar: the programme's 4px tab, neutral chrome. */}
      <View className={`w-1 ${programme.solid}`} />
      <View className="flex-1 flex-row gap-3 p-3">
        <View className="w-12 items-center gap-0.5 rounded-sm bg-surface-secondary py-2">
          <Text className="font-body-semibold text-xs uppercase text-muted">{tile.weekday}</Text>
          <DataNum className="text-xl leading-6">{tile.day}</DataNum>
          <Text className="font-body-semibold text-xs uppercase text-muted">{tile.month}</Text>
        </View>
        <View className="flex-1 gap-1">
          <View className="flex-row items-center gap-1.5">
            <Pictogram name={sportPictogram(event.sportKey)} size={16} color="muted" />
            <Text numberOfLines={1} className="flex-1 font-body-semibold text-xs text-muted">
              {kindLabel} · {team.name}
            </Text>
          </View>
          <Text
            numberOfLines={1}
            className={`${mode === "coach" ? "font-heading-bold text-lg uppercase" : "font-heading-semibold text-base"} text-foreground ${cancelled ? "line-through opacity-60" : ""}`}
          >
            {event.title}
          </Text>
          <View className="flex-row items-center gap-1">
            <Text
              className="font-body text-sm text-muted"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {timeRange(event.startsAt, event.endsAt)}
            </Text>
            <Text className="font-body text-sm text-muted">·</Text>
            <Icon as={MapPin} size={13} color="muted" />
            <Text numberOfLines={1} className="flex-1 font-body text-sm text-muted">
              {event.venue}
            </Text>
          </View>
          {summary.recurrence ? (
            <View className="flex-row items-center gap-1">
              <Icon as={Repeat} size={12} color="muted" />
              <Text numberOfLines={1} className="flex-1 font-body text-xs text-muted">
                {summary.recurrence.label}
              </Text>
            </View>
          ) : null}
          <View className="mt-1 gap-2">
            {mode === "coach" && !cancelled ? (
              <ConflictBanner compact conflicts={summary.conflicts} />
            ) : null}
            {cancelled ? (
              <Pill label={t("mobile.event.detail.cancelled")} tone="danger" />
            ) : event.result ? (
              <Pill
                label={`${t(OUTCOME[event.result.outcome])} ${event.result.ours}–${event.result.theirs}`}
                tone={
                  event.result.outcome === "win"
                    ? "success"
                    : event.result.outcome === "loss"
                      ? "danger"
                      : "neutral"
                }
              />
            ) : mode === "coach" ? (
              <RsvpBar rsvp={rsvp} legend={false} />
            ) : (
              <View className="flex-row flex-wrap gap-1.5">
                {mine.map((r) => (
                  <View key={r.athleteId} className="flex-row items-center gap-1">
                    {/* Sibling view (G11): the child's face (their PersonAvatar, never a letter: a
                        person never gets initials) in their colour's ring; the pill names them. */}
                    {mode === "family" ? (
                      <View
                        importantForAccessibility="no-hide-descendants"
                        accessibilityElementsHidden
                        className={`size-5 items-center justify-center rounded-full ${siblingColour(r.athleteId)}`}
                      >
                        <PersonAvatar
                          decorative
                          kind="athlete"
                          name={r.athlete.firstName}
                          publicId={r.athleteId}
                          size={16}
                        />
                      </View>
                    ) : null}
                    <Pill
                      label={
                        mode === "family"
                          ? `${r.athlete.firstName}: ${t(RSVP[r.status].labelKey)}`
                          : t(RSVP[r.status].labelKey)
                      }
                      tone={RSVP[r.status].tone}
                    />
                  </View>
                ))}
              </View>
            )}
            {mode === "coach" && !cancelled && !event.result ? (
              <Text className="font-body text-xs text-muted">
                {t("mobile.eventCard.rsvpCounts", {
                  going: rsvp.confirmed,
                  awaiting: rsvp.pending,
                  notGoing: rsvp.declined,
                })}
              </Text>
            ) : null}
          </View>
        </View>
      </View>
    </PressableFeedback>
  );
}
