import { CalendarDays } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { useI18n } from "@/src/components/i18n/i18n";
import type { Programme } from "@/src/functions/programme.function";

/** One shift the member is rostered on. The words arrive already localised. */
export interface MeShift {
  id: string;
  /** "09:00 to 13:00". */
  timeLabel: string;
  /** Where, or what: a venue, a desk, a team. */
  title: string;
  /** The programme of the team or session the shift belongs to; none = the academy's accent. */
  programme?: Programme;
  /** The shift is today: marked in words as well as position. */
  today?: boolean;
}

/** A day of the week with its shifts (a day without shifts is left out by the caller). */
export interface MeWeekDay {
  /** The day's date, "2026-11-17": the row's key. */
  id: string;
  /** "Mon 17 Nov". */
  label: string;
  shifts: readonly MeShift[];
}

/**
 * "Your week" (board MobileStaffMe frame 10): the days the member is rostered on, each with its
 * shifts as stripe rows (the programme of the team or session as the stripe), the time in words and
 * a "Today" chip. With no shifts it says so (frame 11, empty). Props-driven and not mounted
 * anywhere yet: the server has no shift read for the member (Operations and workforce has no
 * contract). See the item's serverGaps.
 */
export function MeWeek({ days, index = 0 }: { days: readonly MeWeekDay[]; index?: number }) {
  const { t } = useI18n();
  const shown = days.filter((d) => d.shifts.length > 0);
  return (
    <Rise index={index}>
      <Section title={t("mobile.staff.me.week.title")}>
        {shown.length === 0 ? (
          <Empty
            testID="staffMe.week.empty"
            compact
            icon={CalendarDays}
            title={t("mobile.staff.me.week.empty")}
            description={t("mobile.staff.me.week.emptyBody")}
          />
        ) : (
          <View className="gap-4" testID="staffMe.week">
            {shown.map((d) => (
              <View key={d.id} className="gap-2" testID={`staffMe.week.day.${d.id}`}>
                <Text
                  accessibilityRole="header"
                  className="px-1 font-body-semibold text-sm text-muted"
                >
                  {d.label}
                </Text>
                {d.shifts.map((s) => (
                  <StripeRow
                    key={s.id}
                    testID={`staffMe.week.shift.${s.id}`}
                    programme={s.programme}
                    title={s.title}
                    subtitle={s.timeLabel}
                    accessibilityLabel={t("mobile.staff.me.week.shiftLabel", {
                      title: s.title,
                      when: `${d.label}, ${s.timeLabel}`,
                    })}
                    trailing={
                      s.today ? (
                        <Pill label={t("mobile.staff.me.week.today")} tone="accent" />
                      ) : null
                    }
                  />
                ))}
              </View>
            ))}
          </View>
        )}
      </Section>
    </Rise>
  );
}
