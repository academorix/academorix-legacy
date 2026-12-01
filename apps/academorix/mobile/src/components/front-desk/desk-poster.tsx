import type { ReceptionSession } from "@academorix/api";

import { useNow } from "@/src/components/coach/use-now";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { timeRange, weekdayDayMonth } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The Desk poster (kit: hero poster; board MobileStaffDesk frame 1): the session the desk is on, in
 * the session's programme tone, with its time and venue over the team's name. The one accent
 * action of the screen lives here: check in everyone present, shown only while somebody can still
 * be checked in. With no session today the poster says so, in the academy tone. Names of children
 * never sit on the poster, only the team and the counts.
 */
export function DeskPoster({
  session,
  checkInCount,
  onCheckInAll,
  index,
}: {
  /** The session the desk is on; null when there is none to check in today. */
  session: ReceptionSession | null;
  /** How many athletes "check in all" would cover (0 hides the action). */
  checkInCount: number;
  onCheckInAll: () => void;
  index: number;
}) {
  const { t } = useI18n();
  const now = useNow(60_000);
  if (!session)
    return (
      <HeroPoster
        testID="desk.poster"
        index={index}
        eyebrow={weekdayDayMonth(now)}
        title={t("mobile.frontDesk.emptyTitle")}
      />
    );
  return (
    <HeroPoster
      testID="desk.poster"
      index={index}
      programme={session.sportKey}
      eyebrow={`${timeRange(session.startsAt, session.endsAt)} · ${session.venue}`}
      title={session.teamName}
      {...(checkInCount > 0
        ? {
            action: {
              label: t("mobile.desk.board.checkInAllCount", { count: checkInCount }),
              accessibilityLabel: t("mobile.desk.board.checkInAll"),
              testID: "desk.checkInAll",
              onPress: onCheckInAll,
            },
          }
        : {})}
    />
  );
}
