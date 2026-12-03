import { useMyEmergencyAlerts, useNotifications } from "@academorix/api/react";
import { router } from "expo-router";
import { Bell } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { FilterSegment, filterToolbar } from "@/src/components/bottom-toolbar/bottom-toolbar";
import { CATEGORY_SHORT } from "@/src/components/notifications/labels";
import { NotificationRow } from "@/src/components/notifications/notification-row";
import { EmergencyAlertCard } from "@/src/components/safety/emergency-alert-card";
import { LinkRow, RowGroup } from "@/src/components/safety/link-row";
import { NeedsActionList, useNeedsAction } from "@/src/components/staff/needs-action-list";
import { Empty } from "@/src/components/ui/empty";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useI18n } from "@/src/components/i18n/i18n";
import { mergeAlerts, STAFF_ALERT_CATEGORIES } from "@/src/functions/staff.function";

/**
 * Staff Inbox (spec 054 D6; board MobileStaffToday frames 3 to 5, 14, 15): a tone pool behind the
 * top, open emergency alerts to answer, the first requests under "Needs action" (the full list is
 * one tap away), then the notifications of the safeguarding, staff and account categories newest
 * first, each acknowledged inline by `NotificationRow`. Titles come from the server, which keeps
 * child names out of staff kinds: no child name is passed to a row here. Blocks arrive in order.
 */
export default function StaffInbox() {
  const { t } = useI18n();
  const emergency = useMyEmergencyAlerts();
  const [safeguarding, staff, account] = STAFF_ALERT_CATEGORIES;
  // Bottom toolbar on iOS, the SegmentedControl on Android (row 4.23): narrow the alerts to one category.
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
  const needs = useNeedsAction();
  const refresh = () =>
    Promise.all([emergency.refetch(), needs.refetch(), ...pages.map((q) => q.refetch())]);

  return (
    <>
      {filterToolbar({
        title: t("mobile.staff.inbox.filterA11y"),
        options,
        value: show,
        onChange: setShow,
      })}
      <Screen onRefresh={refresh} contentClassName="gap-4" testID="staffInbox.screen">
        <ToneGlow testID="staffInbox.glow" />
        {open.length ? (
          <Rise index={0}>
            <Section title={t("mobile.staff.inbox.emergency")}>
              <View className="gap-3">
                {open.map((a) => (
                  <EmergencyAlertCard key={a.id} alert={a} />
                ))}
              </View>
            </Section>
          </Rise>
        ) : null}
        {needs.queries.length ? (
          <Rise index={1}>
            <Section
              title={t("mobile.staff.needsAction.title")}
              pictogram="invoice"
              action={t("mobile.staff.inbox.seeAll")}
              actionTestID="staffInbox.needsAction.seeAll"
              onAction={() => router.push("/staff/needs-action")}
            >
              <NeedsActionList data={needs} limit={3} compact />
            </Section>
          </Rise>
        ) : null}
        <FilterSegment options={options} value={show} onChange={setShow} />
        <Section title={t("mobile.staff.inbox.alerts")}>
          <QueryState query={gate} title={t("mobile.queryState.title.inbox")}>
            {() => {
              const alerts = mergeAlerts(pages.map((q) => q.data?.items)).filter(
                (n) => show === "all" || n.category === show,
              );
              return alerts.length === 0 ? (
                <Empty
                  compact
                  illustration="empty-inbox"
                  title={t("mobile.staff.inbox.emptyTitle")}
                  description={t("mobile.staff.inbox.emptyBody")}
                />
              ) : (
                <View className="gap-3">
                  {alerts.map((n, i) => (
                    <Rise key={n.id} index={i}>
                      <NotificationRow n={n} />
                    </Rise>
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
