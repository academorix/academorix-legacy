import type { StudioPlayer } from "@academorix/api";
import { View } from "react-native";

import { Pill } from "@/components/ui/pill";

/** RSVP / availability / eligibility for a squad member — words + icon, never colour alone. */
export function PlayerStatus({ p }: { p: StudioPlayer }) {
  return (
    <View className="flex-row flex-wrap gap-1">
      {p.availability === "unavailable" ? (
        <Pill label={p.availabilityNote ?? "Unavailable"} tone="danger" />
      ) : null}
      {p.availability === "doubtful" ? (
        <Pill label={p.availabilityNote ?? "Doubtful"} tone="warning" />
      ) : null}
      {p.eligibility === "ineligible" ? <Pill label="Ineligible" tone="danger" /> : null}
      {p.eligibility === "action_needed" ? <Pill label="Documents due" tone="warning" /> : null}
      {p.rsvp === "confirmed" ? <Pill label="Going" tone="success" /> : null}
      {p.rsvp === "pending" ? <Pill label="No reply" /> : null}
    </View>
  );
}
