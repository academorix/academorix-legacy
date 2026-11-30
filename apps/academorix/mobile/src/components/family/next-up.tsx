import type { EventSummary } from "@academorix/api";
import { View } from "react-native";

import { EventCard } from "@/src/components/event-card/event-card";

import { RsvpActions, rsvpOpen } from "./rsvp-actions";

/**
 * An EventCard plus inline quick-RSVP buttons for any of the caller's own
 * invitations still awaiting a reply. Once answered, changes happen on the event screen.
 */
export function NextUp({
  summary,
  mode,
  selfAthleteId,
  emphasis = "neutral",
}: {
  summary: EventSummary;
  mode: "family" | "athlete";
  selfAthleteId?: string | null;
  /** "primary": the first pending reply's "Going" is the screen's one volt action. */
  emphasis?: "primary" | "neutral";
}) {
  const pending = rsvpOpen(summary.event) ? summary.mine.filter((r) => r.status === "pending") : [];
  return (
    <View className="gap-2">
      <EventCard summary={summary} mode={mode} />
      {pending.map((r, i) => (
        <RsvpActions
          key={r.athleteId}
          eventId={summary.event.id}
          rsvp={r}
          self={r.athleteId === selfAthleteId}
          size="md"
          emphasis={i === 0 ? emphasis : "neutral"}
        />
      ))}
    </View>
  );
}
