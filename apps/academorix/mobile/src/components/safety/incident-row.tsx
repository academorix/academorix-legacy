/*
 * One incident report in the list: the child's face, what happened and when, and the status word.
 * A calm row (no programme stripe, no motion beyond the shared press feedback). The whole row is
 * the one target. Status is a pill with an icon and a word, never colour alone.
 */
import type { IncidentView } from "@academorix/api";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { INCIDENT_KIND_KEYS } from "@/src/components/safety/domain-labels";
import { INCIDENT_STATUS, splitName } from "@/src/components/safety/labels";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Face } from "@/src/components/ui/staff-avatar";
import { dayLabel, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

export function IncidentRow({ incident: i }: { incident: IncidentView }) {
  const { t } = useI18n();
  const st = INCIDENT_STATUS[i.status];
  const { firstName, lastName } = splitName(i.athleteName);
  const status =
    i.status === "awaiting_sign_off" && !i.canSignOff
      ? t("mobile.safety.incidents.awaitingGuardian")
      : t(st.labelKey);
  const detail = [
    `${dayLabel(i.occurredAt)} ${time(i.occurredAt)}`,
    i.eventTitle,
    i.rtp && !i.rtp.status.cleared ? t("mobile.safety.incidents.rtpInProgress") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const title = `${t(INCIDENT_KIND_KEYS[i.kind])} · ${i.athleteName}`;
  return (
    <PressableScale
      testID={`incidents.item.${i.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${detail}, ${status}`}
      onPress={() => router.push({ pathname: "/safety/incident/[id]", params: { id: i.id } })}
      className="min-h-16 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3"
    >
      <Face
        kind="athlete"
        size="base"
        firstName={firstName}
        lastName={lastName}
        seed={i.athleteId}
      />
      <View className="min-w-0 flex-1 gap-1">
        <Text numberOfLines={2} className="font-body-semibold text-base text-foreground">
          {title}
        </Text>
        <Text numberOfLines={2} className="font-body text-sm text-muted">
          {detail}
        </Text>
        <View className="flex-row">
          <Pill label={status} tone={st.tone} rowHeight />
        </View>
      </View>
      <Icon as={ChevronRight} mirror size={16} color="muted" />
    </PressableScale>
  );
}
