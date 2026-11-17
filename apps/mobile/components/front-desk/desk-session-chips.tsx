import type { ReceptionSession } from "@academorix/api";
import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { time } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";

/**
 * Which session the desk is on, when there is more than one today: a tab per session with the
 * team and the start time. The chosen one carries a tick as well as the accent edge, so the choice
 * is never colour alone.
 */
export function DeskSessionChips({
  sessions,
  currentId,
  onPick,
}: {
  sessions: readonly ReceptionSession[];
  currentId: string;
  onPick: (eventId: string) => void;
}) {
  const { t } = useI18n();
  return (
    <View accessibilityRole="tablist" className="flex-row flex-wrap gap-2" testID="desk.sessions">
      {sessions.map((s) => {
        const on = s.eventId === currentId;
        return (
          <PressableScale
            key={s.eventId}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t("mobile.frontDesk.sessionChipLabel", {
              title: s.title,
              team: s.teamName,
              time: time(s.startsAt),
            })}
            testID={`desk.session.${s.eventId}`}
            onPress={() => {
              void Haptics.selectionAsync();
              onPick(s.eventId);
            }}
            className={`min-h-11 flex-row items-center gap-2 rounded-md border px-3 py-2 ${on ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}
          >
            {on ? <Icon as={Check} size={16} color="foreground" /> : null}
            <View>
              <Text className="font-body-semibold text-sm text-foreground">{s.teamName}</Text>
              <Text className="font-body text-xs text-muted">{time(s.startsAt)}</Text>
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}
