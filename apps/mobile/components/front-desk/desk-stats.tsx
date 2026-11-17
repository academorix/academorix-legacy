import { Text, View } from "react-native";

import { Pictogram, type PictoName } from "@/components/brand/pictogram";
import { CountUp } from "@/components/ui/count-up";
import { useI18n } from "@/lib/i18n";

/** One counted tile: a pictogram, the number counting up once, its word. Information, not a control. */
function Tile({
  testID,
  icon,
  label,
  count,
}: {
  testID: string;
  icon: PictoName;
  label: string;
  count: number;
}) {
  return (
    <View
      accessible
      accessibilityLabel={`${count} ${label}`}
      testID={testID}
      className="min-h-11 flex-1 gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <Pictogram name={icon} size={20} color="muted" />
      <CountUp value={count} className="text-3xl leading-9" testID={`${testID}.count`} />
      <Text numberOfLines={2} className="font-body text-xs text-muted">
        {label}
      </Text>
    </View>
  );
}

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
      <Tile
        testID="desk.stat.here"
        icon="attendance"
        label={t("mobile.frontDesk.stat.here")}
        count={here}
      />
      <Tile
        testID="desk.stat.expected"
        icon="schedule"
        label={t("mobile.frontDesk.stat.expected")}
        count={expected}
      />
      <Tile
        testID="desk.stat.pickedUp"
        icon="guardian"
        label={t("mobile.frontDesk.stat.pickedUp")}
        count={pickedUp}
      />
    </View>
  );
}
