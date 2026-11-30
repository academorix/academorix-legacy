import type { EventSummary } from "@academorix/api";
import { router } from "expo-router";
import { View } from "react-native";

import { Pictogram } from "@/src/components/brand/pictogram";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { AvatarGroup } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { RSVP } from "@/src/components/status/status";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { timeRange } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { programmeOf, sportPictogram } from "@/src/functions/programme.function";

const OUTCOME = {
  win: "mobile.event.detail.outcome.win",
  draw: "mobile.event.detail.outcome.draw",
  loss: "mobile.event.detail.outcome.loss",
} as const;

/**
 * One session on a family or athlete agenda: the programme stripe on the start edge, the faces of
 * the children (or the athlete) it is for, the title, the time and the venue, and one status chip
 * on the end side. The chip is words and an icon, never colour alone; with several children
 * who answered differently it counts the ones going and the row's spoken label names each answer.
 * Opens the event; the quick reply buttons (if any are still open) are drawn by the caller below.
 */
export function SessionRow({
  summary,
  mode,
}: {
  summary: EventSummary;
  mode: "family" | "athlete";
}) {
  const { t } = useI18n();
  const { event, team, mine } = summary;
  const cfg = localizedSport(t, event.sportKey);
  const kindLabel = event.kind === "match" ? cfg.terminology.event : cfg.terminology.training;
  const cancelled = event.status === "cancelled";
  const when = timeRange(event.startsAt, event.endsAt);

  let status: { label: string; tone: Tone } | null = null;
  if (cancelled) status = { label: t("mobile.event.detail.cancelled"), tone: "danger" };
  else if (event.result)
    status = {
      label: `${t(OUTCOME[event.result.outcome])} ${event.result.ours}–${event.result.theirs}`,
      tone:
        event.result.outcome === "win"
          ? "success"
          : event.result.outcome === "loss"
            ? "danger"
            : "neutral",
    };
  else if (mine.length === 1) {
    const s = RSVP[mine[0]!.status];
    status = { label: t(s.labelKey), tone: s.tone };
  } else if (mine.length > 1) {
    const first = mine[0]!.status;
    if (mine.every((r) => r.status === first)) {
      const s = RSVP[first];
      status = { label: t(s.labelKey), tone: s.tone };
    } else {
      const going = mine.filter((r) => r.status === "confirmed").length;
      status = {
        label: t("mobile.schedule.row.someGoing", { going, total: mine.length }),
        tone: mine.some((r) => r.status === "pending") ? "warning" : "neutral",
      };
    }
  }

  const answers =
    mode === "family" && mine.length > 0
      ? mine.map((r) => `${r.athlete.firstName}: ${t(RSVP[r.status].labelKey)}`).join(", ")
      : status?.label;
  const spoken = [kindLabel, event.title, team.name, when, event.venue, answers]
    .filter(Boolean)
    .join(", ");

  return (
    <StripeRow
      testID={`schedule.session.${event.id}`}
      programme={programmeOf(event.sportKey)}
      title={event.title}
      subtitle={`${when} · ${event.venue}`}
      accessibilityLabel={spoken}
      accessibilityHint={t("mobile.schedule.row.openHint")}
      onPress={() => router.push({ pathname: "/events/[id]", params: { id: event.id } })}
      leading={
        mine.length > 0 ? (
          <AvatarGroup
            size="sm"
            max={3}
            people={mine.map((r) => ({
              id: r.athleteId,
              kind: "athlete" as const,
              firstName: r.athlete.firstName,
              lastName: r.athlete.lastName,
              photoUrl: r.athlete.photoUrl,
              seed: r.athlete.id,
              sportKey: event.sportKey,
            }))}
          />
        ) : (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="size-8 items-center justify-center"
          >
            <Pictogram name={sportPictogram(event.sportKey)} size={24} color="muted" />
          </View>
        )
      }
      trailing={status ? <Pill label={status.label} tone={status.tone} /> : undefined}
    />
  );
}
