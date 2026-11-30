import type { StudioPlayer } from "@academorix/api";
import { View } from "react-native";

import { eligibilityPills } from "@/src/components/athlete-profile/labels";
import { Pill } from "@/src/components/ui/pill";
import { useT } from "@/src/components/i18n/i18n";

/** Whether `PlayerStatus` would draw anything (an eligible, available player with no reply data draws nothing). */
export function playerHasStatus(p: StudioPlayer): boolean {
  return (
    p.availability === "unavailable" ||
    p.availability === "doubtful" ||
    (!!p.eligibility && p.eligibility !== "eligible") ||
    p.rsvp === "confirmed" ||
    p.rsvp === "pending"
  );
}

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
      {/* Eligibility and attention are separate pills (spec 051 D9); an eligible player shows none. */}
      {p.eligibility && p.eligibility !== "eligible"
        ? eligibilityPills(p.eligibility).map((e) => (
            <Pill key={e.labelKey} label={t(e.labelKey)} tone={e.tone} />
          ))
        : null}
      {p.rsvp === "confirmed" ? (
        <Pill label={t("mobile.labels.rsvp.confirmed")} tone="success" />
      ) : null}
      {p.rsvp === "pending" ? <Pill label={t("mobile.studio.playerStatus.noReply")} /> : null}
    </View>
  );
}
