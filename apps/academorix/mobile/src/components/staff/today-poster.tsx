import { router } from "expo-router";

import { posterHeadline } from "@/src/components/staff/today-model";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { weekdayDayMonth } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The Staff Today poster (kit: hero poster, board MobileStaffToday frames 1 and 2): the day over
 * a count of what is waiting for the member. Counts only, never a name: the poster says how many
 * requests wait, or how many alerts are unread, or that the member is all caught up. The one
 * accent action opens the list the count is about. Academy-wide, so it takes the accent tone.
 *
 * `waiting` is null while the requests load (the poster says it is checking, with no action) and
 * `hasRequests` is false where the academy's approvals and expenses are not on for the member.
 */
export function TodayPoster({
  waiting,
  hasRequests,
  unread,
  now,
  index,
}: {
  waiting: number | null;
  hasRequests: boolean;
  unread: number | null;
  /** The current time (the screen's clock), for the day in the eyebrow. */
  now: Date;
  index: number;
}) {
  const { t } = useI18n();
  const eyebrow = weekdayDayMonth(now);
  const headline = posterHeadline({ hasRequests, waiting, unread });
  if (headline === "checking")
    return (
      <HeroPoster
        testID="staffToday.poster"
        index={index}
        eyebrow={eyebrow}
        title={t("mobile.staff.today.poster.checking")}
      />
    );
  if (headline === "waiting")
    return (
      <HeroPoster
        testID="staffToday.poster"
        index={index}
        eyebrow={eyebrow}
        title={t("mobile.staff.today.poster.waiting", { count: waiting })}
        action={{
          label: t("mobile.staff.today.poster.review"),
          testID: "staffToday.review",
          onPress: () => router.navigate("/staff/needs-action"),
        }}
      />
    );
  if (headline === "alerts")
    return (
      <HeroPoster
        testID="staffToday.poster"
        index={index}
        eyebrow={eyebrow}
        title={t("mobile.staff.today.alertsUnread", { count: unread })}
        action={{
          label: t("mobile.staff.today.poster.openInbox"),
          testID: "staffToday.openInbox",
          onPress: () => router.navigate("/staff/inbox"),
        }}
      />
    );
  return (
    <HeroPoster
      testID="staffToday.poster"
      index={index}
      eyebrow={eyebrow}
      title={t("mobile.staff.today.alertsNone")}
    />
  );
}
