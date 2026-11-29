import { View } from "react-native";

import { StatTile } from "@/src/components/ui/stat-tile";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The three numbers the desk watches (board MobileStaffDesk frame 1): here, expected and picked up
 * across today's sessions. Counts only; each counts up once.
 */
export function DeskStats({
  here,
  expected,
  pickedUp,
}: {
  here: number;
  expected: number;
  pickedUp: number;
}) {
  const { t } = useI18n();
  return (
    <View className="flex-row gap-3" testID="desk.stats">
      <StatTile
        testID="desk.stat.here"
        icon="attendance"
        label={t("mobile.frontDesk.stat.here")}
        value={here}
        count
        className="min-h-11 gap-2 rounded-lg p-3"
        labelLines={2}
        valueTestID="desk.stat.here.count"
      />
      <StatTile
        testID="desk.stat.expected"
        icon="schedule"
        label={t("mobile.frontDesk.stat.expected")}
        value={expected}
        count
        className="min-h-11 gap-2 rounded-lg p-3"
        labelLines={2}
        valueTestID="desk.stat.expected.count"
      />
      <StatTile
        testID="desk.stat.pickedUp"
        icon="guardian"
        label={t("mobile.frontDesk.stat.pickedUp")}
        value={pickedUp}
        count
        className="min-h-11 gap-2 rounded-lg p-3"
        labelLines={2}
        valueTestID="desk.stat.pickedUp.count"
      />
    </View>
  );
}
