import { useAdminIncidents, useNotificationCounts } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";

import { AcademyHeader } from "@/src/components/brand/academy-header";
import { FrontDeskEntry } from "@/src/components/front-desk/front-desk-entry";
import { PushPrimerCard } from "@/src/components/notifications/push-primer-card";
import { SnapshotCards } from "@/src/components/reports/snapshot-cards";
import { useNow } from "@/src/components/coach/use-now";
import { HandoverEntry } from "@/src/components/staff/handover-entry";
import { NeedsActionList, useNeedsAction } from "@/src/components/staff/needs-action-list";
import { showIncidentsTile, staffTodayModel } from "@/src/components/staff/today-model";
import { TodayAcademy } from "@/src/components/staff/today-academy";
import { TodayPoster } from "@/src/components/staff/today-poster";
import { TodayStats } from "@/src/components/staff/today-stats";
import { OfflineBanner } from "@/src/components/ui/offline-banner";
import { Rise } from "@/src/components/ui/rise";
import { Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { weekdayDayMonth } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import { useSignedIn } from "@/src/components/session/session";
import { workspaceProfiles } from "@/src/functions/staff.function";

/**
 * Staff Today (spec 054 D5; board MobileStaffToday frames 1, 2 and 9 to 13): the academy header
 * with the scope chip, a poster saying how many requests wait, counted tiles for requests, unread
 * alerts and open incidents (manager, the same rule as the Incidents tab), the first requests
 * to decide, the shift handover (ACA-1507: one waiting to be read, or a shift to hand over; behind
 * `workforce.handover`), the owner snapshot (`reports.view`) and the front-desk entry (`reception.checkin`).
 * Each block renders only for those the server's grants and the academy's modules allow; only
 * counts show here, never a child's name. Loading, offline, failed and all-clear states are the
 * list's own (skeleton, offline, retry, "nothing is waiting"). Blocks arrive in order.
 */
export default function StaffToday() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const now = useNow(60_000);
  const { me } = useSignedIn();
  const unread = useNotificationCounts().data?.unread ?? null;
  const incidentsOn = useModuleOn("incidents");
  const showIncidents = showIncidentsTile(incidentsOn, workspaceProfiles(me).has("manager"));
  const incidents = useAdminIncidents(showIncidents);
  const needs = useNeedsAction();
  const m = staffTodayModel({
    requestQueries: needs.queries.length,
    requestsLoading: needs.loading,
    requestCount: needs.items.length,
    showIncidents,
    incidents: incidents.data,
    unread,
  });
  return (
    <Screen onRefresh={() => qc.refetchQueries({ type: "active" })} testID="staffToday.screen">
      <Rise index={0}>
        <AcademyHeader title={t("mobile.tab.today")} subtitle={weekdayDayMonth(now)} />
      </Rise>
      <OfflineBanner />
      <PushPrimerCard />
      <TodayPoster
        waiting={m.waiting ?? null}
        hasRequests={m.hasRequests}
        unread={unread}
        now={now}
        index={1}
      />
      <Rise index={2}>
        <TodayStats waiting={m.waiting} unread={unread} incidents={m.incidents} />
      </Rise>
      {m.hasRequests ? (
        <Rise index={3}>
          <Section
            title={t("mobile.staff.needsAction.title")}
            pictogram="invoice"
            action={t("mobile.staff.inbox.seeAll")}
            actionTestID="staffToday.needsAction.seeAll"
            onAction={() => router.navigate("/staff/needs-action")}
          >
            <NeedsActionList data={needs} limit={3} compact />
          </Section>
        </Rise>
      ) : null}
      <HandoverEntry index={4} />
      <TodayAcademy />
      <SnapshotCards />
      <FrontDeskEntry />
    </Screen>
  );
}
