import type { ReceptionSession } from "@academorix/api";
import { useThemeColor } from "heroui-native";
import { ToggleButton, ToggleButtonGroup } from "heroui-native-pro";
import { Check } from "lucide-react-native";
import { View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * Which session the desk is on, when there is more than one today: a tab per session with the
 * team and the start time, on HeroUI Pro `ToggleButtonGroup` (single, detached, one always on).
 * The chosen one carries a tick as well as the lit tint, so the choice is never colour alone.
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
  const [tint] = useThemeColor(["accent-soft-foreground"]);
  return (
    <ToggleButtonGroup
      selectionMode="single"
      isDetached
      disallowEmptySelection
      selectedKeys={[currentId]}
      onSelectionChange={(keys: Iterable<unknown>) => {
        const next = [...keys][0];
        if (next === undefined || String(next) === currentId) return;
        void Haptics.selectionAsync();
        onPick(String(next));
      }}
      accessibilityRole="tablist"
      className="flex-row flex-wrap gap-2"
      testID="desk.sessions"
    >
      {sessions.map((s) => {
        const on = s.eventId === currentId;
        return (
          <ToggleButton
            key={s.eventId}
            id={s.eventId}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t("mobile.frontDesk.sessionChipLabel", {
              title: s.title,
              team: s.teamName,
              time: time(s.startsAt),
            })}
            testID={`desk.session.${s.eventId}`}
            className="h-auto min-h-11 gap-2 py-2"
          >
            {on ? <Icon as={Check} size={16} rawColor={tint} strokeWidth={2.5} /> : null}
            <View>
              <ToggleButton.Label className="font-body-semibold text-sm">
                {s.teamName}
              </ToggleButton.Label>
              <ToggleButton.Label className="font-body text-xs">
                {time(s.startsAt)}
              </ToggleButton.Label>
            </View>
          </ToggleButton>
        );
      })}
    </ToggleButtonGroup>
  );
}
