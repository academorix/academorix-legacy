/*
 * The top of one incident report: the child's face, their name, what kind of incident it was and
 * where it stands. Calm: no poster, no tone pool. Kind and status are pills with words (status
 * also carries an icon), the place and time are text.
 */
import type { IncidentView } from "@academorix/api";
import { Text, View } from "react-native";

import { INCIDENT_KIND_KEYS } from "@/src/components/safety/domain-labels";
import { INCIDENT_STATUS, splitName } from "@/src/components/safety/labels";
import { Pill } from "@/src/components/ui/pill";
import { Face } from "@/src/components/ui/staff-avatar";
import { Title } from "@/src/components/ui/typography";
import { dayLabel, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

export function IncidentHeader({ incident: i }: { incident: IncidentView }) {
  const { t } = useI18n();
  const { firstName, lastName } = splitName(i.athleteName);
  return (
    <View testID="incident.header" className="gap-3">
      <View className="flex-row items-center gap-3">
        <Face
          kind="athlete"
          size="lg"
          firstName={firstName}
          lastName={lastName}
          seed={i.athleteId}
        />
        <View className="min-w-0 flex-1 gap-2">
          <Title numberOfLines={2}>{i.athleteName}</Title>
          <View className="flex-row flex-wrap gap-2">
            <Pill label={t(INCIDENT_KIND_KEYS[i.kind])} tone="accent" rowHeight />
            <Pill
              label={t(INCIDENT_STATUS[i.status].labelKey)}
              tone={INCIDENT_STATUS[i.status].tone}
              rowHeight
            />
          </View>
        </View>
      </View>
      <Text className="font-body text-sm text-muted">
        {dayLabel(i.occurredAt)} {time(i.occurredAt)} · {i.location}
        {i.eventTitle ? ` · ${i.eventTitle}` : ""}
      </Text>
    </View>
  );
}
