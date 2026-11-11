import { useMyEmergencyAlerts, useNotifications } from "@academorix/api/react";
import { router } from "expo-router";
import { Bell, Inbox } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { FilterSegment, filterToolbar } from "@/components/bottom-toolbar";
import { CATEGORY_SHORT } from "@/components/notifications/labels";
import { NotificationRow } from "@/components/notifications/notification-row";
import { EmergencyAlertCard } from "@/components/safety/emergency-alert-card";
import { LinkRow, RowGroup } from "@/components/safety/link-row";
import { Empty } from "@/components/ui/empty";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";
import { mergeAlerts, STAFF_ALERT_CATEGORIES } from "@/lib/staff";

/**
 * Staff Inbox, Alerts (spec 054 D6): open emergency alerts to answer, then the notifications of
 * the safeguarding, staff and account categories newest first, each acknowledged inline by
 * `NotificationRow`. Titles come from the server, which keeps child names out of staff kinds.
 * "Needs action" (approvals + expenses) and Messages join with row 15.12.
 */
export default function StaffInbox() {
  const { t } = useI18n();
  const emergency = useMyEmergencyAlerts();
  const [safeguarding, staff, account] = STAFF_ALERT_CATEGORIES;
  // Bottom toolbar on iOS, Pro Segment on Android (row 4.23): narrow the alerts to one category.
  const [show, setShow] = useState<"all" | (typeof STAFF_ALERT_CATEGORIES)[number]>("all");
  const options = [
    { value: "all" as const, label: t("mobile.orders.list.all") },
    ...STAFF_ALERT_CATEGORIES.map((c) => ({ value: c, label: t(CATEGORY_SHORT[c]) })),
  ];
  const pages = [
    useNotifications({ folder: "all", category: safeguarding, limit: 50 }),
    useNotifications({ folder: "all", category: staff, limit: 50 }),
    useNotifications({ folder: "all", category: account, limit: 50 }),
  ];
  // The first query not yet loaded (or failed) drives the loading / error / offline state.
  const gate = pages.find((q) => !q.isSuccess) ?? pages[0]!;
  const open = (emergency.data ?? []).filter((a) => !a.closedAt);
  const refresh = () => Promise.all([emergency.refetch(), ...pages.map((q) => q.refetch())]);

  return (
    <>
      {filterToolbar({
        title: t("mobile.staff.inbox.filterA11y"),
        options,
        value: show,
        onChange: setShow,
      })}
      <Screen onRefresh={refresh} contentClassName="gap-4" testID="staffInbox.screen">
        {open.length ? (
          <Section title={t("mobile.staff.inbox.emergency")}>
            <View className="gap-3">
              {open.map((a) => (
                <EmergencyAlertCard key={a.id} alert={a} />
              ))}
            </View>
          </Section>
        ) : null}
        <FilterSegment options={options} value={show} onChange={setShow} />
        <Section title={t("mobile.staff.inbox.alerts")}>
          <QueryState query={gate}>
            {() => {
              const alerts = mergeAlerts(pages.map((q) => q.data?.items)).filter(
                (n) => show === "all" || n.category === show,
              );
              return alerts.length === 0 ? (
                <Empty
                  icon={Inbox}
                  title={t("mobile.staff.inbox.emptyTitle")}
                  description={t("mobile.staff.inbox.emptyBody")}
                />
              ) : (
                <View className="gap-3">
                  {alerts.map((n) => (
                    <NotificationRow key={n.id} n={n} />
                  ))}
                </View>
              );
            }}
          </QueryState>
        </Section>
        <RowGroup>
          <LinkRow
            first
            testID="staffInbox.allNotifications"
            icon={Bell}
            title={t("mobile.staff.inbox.allNotifications")}
            detail={t("mobile.staff.inbox.allNotificationsHint")}
            onPress={() => router.push("/notifications")}
          />
        </RowGroup>
      </Screen>
    </>
  );
}
