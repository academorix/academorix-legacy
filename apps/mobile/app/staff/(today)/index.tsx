import { useAdminIncidents, useNotificationCounts } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Bell, ClipboardList } from "lucide-react-native";

import { AcademyHeader } from "@/components/brand/academy-header";
import { FrontDeskEntry } from "@/components/front-desk/front-desk-entry";
import { SnapshotCards } from "@/components/reports/snapshot-cards";
import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { weekdayDayMonth } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useModuleOn } from "@/lib/modules";
import { useSignedIn } from "@/lib/session";
import { openIncidentCount, workspaceProfiles } from "@/lib/staff";

/**
 * Staff Today (spec 054 D5): the academy header with the scope chip, unread alerts, open
 * incidents (manager, the same rule as the Incidents tab), the owner snapshot (`reports.view`)
 * and the front-desk entry (`reception.checkin`). Each block renders only for those the server's
 * grants allow; only counts show here, never a child's name. Approvals join with the Inbox
 * "Needs action" slice (row 15.12).
 */
export default function StaffToday() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { me } = useSignedIn();
  const unread = useNotificationCounts().data?.unread ?? 0;
  const incidentsOn = useModuleOn("incidents");
  const showIncidents = incidentsOn && workspaceProfiles(me).has("manager");
  const incidents = useAdminIncidents(showIncidents);
  const open = showIncidents && incidents.data ? openIncidentCount(incidents.data) : null;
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
          {open !== null ? (
            <LinkRow
              testID="staffToday.incidents"
              icon={ClipboardList}
              title={t("mobile.staff.today.incidents")}
              detail={
                open
                  ? t("mobile.staff.today.incidentsOpen", { count: open })
                  : t("mobile.staff.today.incidentsNone")
              }
              onPress={() => router.navigate("/staff/incidents")}
            />
          ) : null}
        </RowGroup>
      </Section>
      <SnapshotCards />
      <FrontDeskEntry />
    </Screen>
  );
}
