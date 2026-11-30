import { useFrontDeskToday } from "@academorix/api/react";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { LinkButton } from "heroui-native";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Section } from "@/src/components/ui/section";
import { StatTile } from "@/src/components/ui/stat-tile";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useRouteOn } from "@/src/functions/modules.function";

/**
 * The academy's day in counts (spec 054 Requirement 4.1 to 4.4, D5): sessions today, children
 * expected and arrived, and the invoices already overdue, from the one counts read the front desk
 * already serves (`useFrontDeskToday`). Numbers only, never a child's name. A zero says so in
 * words (4.3); offline the last answer stays with the time it was fetched (4.4). Shown only to
 * `reception.checkin` holders where the front desk module is on; the overdue tile only when the
 * server sent `paymentsDue` (it is null for a caller who cannot take payments). The server re-checks
 * the read; the check-in screens behind the tiles are the existing front desk.
 */
export function TodayAcademy() {
  return useRouteOn("/front-desk") ? <TodayAcademyBody /> : null;
}

function TodayAcademyBody() {
  const { t } = useI18n();
  const allowed = useCan("reception.checkin");
  const online = useIsOnline();
  const today = useFrontDeskToday(allowed);
  if (!allowed) return null;
  const d = today.data;
  const open = () => router.push("/front-desk");
  const tile = "min-h-11 gap-2 rounded-lg p-3";
  return (
    <Section title={t("mobile.staff.today.academy.title")} pictogram="schedule">
      <View className="gap-3" testID="staffToday.academy">
        {/* A failed first read shows its words and the retry, not tiles that look like they still load. */}
        <View className={`flex-row gap-3 ${today.isError && !d ? "hidden" : ""}`}>
          <StatTile
            testID="staffToday.academy.sessions"
            valueTestID="staffToday.academy.sessions.count"
            icon="schedule"
            label={t("mobile.staff.today.academy.sessions")}
            value={d ? d.sessions : null}
            count
            className={tile}
            labelLines={2}
            onPress={open}
          />
          <StatTile
            testID="staffToday.academy.expected"
            valueTestID="staffToday.academy.expected.count"
            icon="attendance"
            label={t("mobile.staff.today.academy.expected")}
            value={d ? d.expected : null}
            count
            className={tile}
            labelLines={2}
            onPress={open}
          />
          <StatTile
            testID="staffToday.academy.arrived"
            valueTestID="staffToday.academy.arrived.count"
            icon="attendance"
            label={t("mobile.staff.today.academy.arrived")}
            value={d ? d.checkedIn : null}
            count
            className={tile}
            labelLines={2}
            onPress={open}
          />
        </View>
        {d?.paymentsDue ? (
          <StatTile
            testID="staffToday.academy.overdue"
            valueTestID="staffToday.academy.overdue.count"
            icon="invoice"
            label={t("mobile.staff.today.academy.overdue")}
            value={d.paymentsDue.overdue}
            count
            className={tile}
          />
        ) : null}
        {d && d.sessions === 0 ? (
          <Empty
            compact
            pictogram="schedule"
            testID="staffToday.academy.none"
            title={t("mobile.staff.today.academy.noSessions")}
          />
        ) : null}
        {d && d.sessions > 0 && d.expected === 0 ? (
          <Text className="font-body text-sm text-muted" testID="staffToday.academy.noneExpected">
            {t("mobile.staff.today.academy.noneExpected")}
          </Text>
        ) : null}
        {d?.paymentsDue && d.paymentsDue.overdue === 0 ? (
          <Text className="font-body text-sm text-muted" testID="staffToday.academy.noneOverdue">
            {t("mobile.staff.today.academy.noneOverdue")}
          </Text>
        ) : null}
        {today.isError && !d ? (
          <View testID="staffToday.academy.failed" className="gap-1">
            <Text className="font-body text-sm text-muted">
              {t("mobile.staff.today.academy.failed")}
            </Text>
            <LinkButton
              size="sm"
              testID="staffToday.academy.retry"
              accessibilityLabel={t("mobile.queryState.retry")}
              onPress={() => void today.refetch()}
              className="h-auto min-h-11 min-w-11 self-start px-0"
            >
              <LinkButton.Label className="font-body-semibold text-sm text-link">
                {t("mobile.queryState.retry")}
              </LinkButton.Label>
            </LinkButton>
          </View>
        ) : null}
        {(!online || today.isError) && today.dataUpdatedAt > 0 ? (
          <Text className="font-body text-xs text-muted" testID="staffToday.academy.updated">
            {t("mobile.staff.today.academy.updated", {
              time: time(new Date(today.dataUpdatedAt).toISOString()),
            })}
          </Text>
        ) : null}
      </View>
    </Section>
  );
}
