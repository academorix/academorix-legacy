import { useNotificationCounts } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Bell } from "lucide-react-native";

import { AcademyHeader } from "@/components/brand/academy-header";
import { FrontDeskEntry } from "@/components/front-desk/front-desk-entry";
import { SnapshotCards } from "@/components/reports/snapshot-cards";
import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { weekdayDayMonth } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/**
 * Staff Today (spec 054 D5, first slice): the academy header with the scope chip, unread alerts,
 * the owner snapshot (`reports.view`) and the front-desk entry (`reception.checkin`). Each block
 * renders only for those the server's grants allow; approvals and open incidents join with the
 * Inbox and Incidents slices.
 */
export default function StaffToday() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const unread = useNotificationCounts().data?.unread ?? 0;
  return (
    <Screen onRefresh={() => qc.refetchQueries({ type: "active" })}>
      <AcademyHeader title={t("mobile.tab.today")} subtitle={weekdayDayMonth(new Date())} />
      <Section title={t("mobile.staff.today.attention")}>
        <RowGroup>
          <LinkRow
            first
            testID="staffToday.alerts"
            icon={Bell}
            title={t("mobile.staff.today.alerts")}
            detail={
              unread
                ? t("mobile.staff.today.alertsUnread", { count: unread })
                : t("mobile.staff.today.alertsNone")
            }
            onPress={() => router.navigate("/staff/inbox")}
          />
        </RowGroup>
      </Section>
      <SnapshotCards />
      <FrontDeskEntry />
    </Screen>
  );
}
