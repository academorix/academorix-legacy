import type { StudioPlayer } from "@academorix/api";
import { View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { useT } from "@/lib/i18n";

/** RSVP / availability / eligibility for a squad member — words + icon, never colour alone. */
export function PlayerStatus({ p }: { p: StudioPlayer }) {
  const t = useT();
  return (
    <View className="flex-row flex-wrap gap-1">
      {p.availability === "unavailable" ? (
        <Pill
          label={p.availabilityNote ?? t("mobile.studio.playerStatus.unavailable")}
          tone="danger"
        />
      ) : null}
      {p.availability === "doubtful" ? (
        <Pill
          label={p.availabilityNote ?? t("mobile.studio.playerStatus.doubtful")}
          tone="warning"
        />
      ) : null}
      {p.eligibility === "ineligible" ? (
        <Pill label={t("mobile.studio.playerStatus.ineligible")} tone="danger" />
      ) : null}
      {p.eligibility === "action_needed" ? (
        <Pill label={t("mobile.studio.playerStatus.documentsDue")} tone="warning" />
      ) : null}
      {p.rsvp === "confirmed" ? (
        <Pill label={t("mobile.labels.rsvp.confirmed")} tone="success" />
      ) : null}
      {p.rsvp === "pending" ? <Pill label={t("mobile.studio.playerStatus.noReply")} /> : null}
    </View>
  );
}
