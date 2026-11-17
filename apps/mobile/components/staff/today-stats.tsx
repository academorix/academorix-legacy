import { router } from "expo-router";
import { Skeleton } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram, type PictoName } from "@/components/brand/pictogram";
import { tileLabel } from "@/components/staff/today-model";
import { CountUp } from "@/components/ui/count-up";
import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { useI18n } from "@/lib/i18n";

/**
 * One counted tile of Staff Today: a pictogram, the number counting up once, its word, and a
 * chevron so it reads as a way in. A tile whose count is still loading shows a skeleton (null);
 * once there it counts up. Counts only: no name of a child is ever on this screen.
 */
function StatTile({
  testID,
  icon,
  label,
  count,
  onPress,
}: {
  testID: string;
  icon: PictoName;
  label: string;
  /** null while loading. */
  count: number | null;
  onPress: () => void;
}) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={tileLabel(count, label)}
      onPress={onPress}
      className="min-h-11 flex-1 gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <View className="flex-row items-center justify-between">
        <Pictogram name={icon} size={20} color="muted" />
        <Icon as={ChevronRight} mirror size={14} color="muted" />
      </View>
      {count === null ? (
        <Skeleton className="h-9 w-12 rounded-md" />
      ) : (
        <CountUp value={count} className="text-3xl leading-9" testID={`${testID}.count`} />
      )}
      <Text numberOfLines={2} className="font-body text-xs text-muted">
        {label}
      </Text>
    </PressableScale>
  );
}

/**
 * The three things a staff member looks at first, as counted tiles (board MobileStaffToday frame
 * 1): requests waiting for a decision, unread alerts and open incidents. A tile appears only
 * for what the member's grants and the academy's modules allow (`null` hides it; the incidents
 * tile follows the same rule as the Incidents tab).
 */
export function TodayStats({
  waiting,
  unread,
  incidents,
}: {
  /** Requests to decide; `undefined` when the academy's approvals and expenses are off for the member. */
  waiting: number | null | undefined;
  unread: number | null;
  /** Open incidents; `undefined` when the member does not manage incidents. */
  incidents: number | null | undefined;
}) {
  const { t } = useI18n();
  return (
    <View className="flex-row gap-3" testID="staffToday.stats">
      {waiting !== undefined ? (
        <StatTile
          testID="staffToday.approvals"
          icon="invoice"
          label={t("mobile.staff.today.statWaiting")}
          count={waiting}
          onPress={() => router.navigate("/staff/needs-action")}
        />
      ) : null}
      <StatTile
        testID="staffToday.alerts"
        icon="message"
        label={t("mobile.staff.today.statAlerts")}
        count={unread}
        onPress={() => router.navigate("/staff/inbox")}
      />
      {incidents !== undefined ? (
        <StatTile
          testID="staffToday.incidents"
          icon="report"
          label={t("mobile.staff.today.statIncidents")}
          count={incidents}
          onPress={() => router.navigate("/staff/incidents")}
        />
      ) : null}
    </View>
  );
}
