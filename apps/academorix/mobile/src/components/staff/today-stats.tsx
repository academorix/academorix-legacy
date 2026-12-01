import { router } from "expo-router";
import { View } from "react-native";

import { StatTile } from "@/src/components/ui/stat-tile";
import { useI18n } from "@/src/components/i18n/i18n";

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
  const tile = "min-h-11 gap-2 rounded-lg p-3";
  return (
    <View className="flex-row gap-3" testID="staffToday.stats">
      {waiting !== undefined ? (
        <StatTile
          testID="staffToday.approvals"
          valueTestID="staffToday.approvals.count"
          icon="invoice"
          label={t("mobile.staff.today.statWaiting")}
          value={waiting}
          count
          className={tile}
          labelLines={2}
          onPress={() => router.navigate("/staff/needs-action")}
        />
      ) : null}
      <StatTile
        testID="staffToday.alerts"
        valueTestID="staffToday.alerts.count"
        icon="message"
        label={t("mobile.staff.today.statAlerts")}
        value={unread}
        count
        className={tile}
        labelLines={2}
        onPress={() => router.navigate("/staff/inbox")}
      />
      {incidents !== undefined ? (
        <StatTile
          testID="staffToday.incidents"
          valueTestID="staffToday.incidents.count"
          icon="report"
          label={t("mobile.staff.today.statIncidents")}
          value={incidents}
          count
          className={tile}
          labelLines={2}
          onPress={() => router.navigate("/staff/incidents")}
        />
      ) : null}
    </View>
  );
}
