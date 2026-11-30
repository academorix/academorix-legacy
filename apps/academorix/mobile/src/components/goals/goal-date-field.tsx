import { Label } from "heroui-native";
import { Calendar, DatePicker } from "heroui-native-pro";

import { useI18n } from "@/src/components/i18n/i18n";

import { toCalendarDay } from "./calendar-day";
import { isoDay } from "./labels";

/**
 * A date (YYYY-MM-DD) for the goal sheets on the HeroUI Pro `DatePicker`: the chosen day as the
 * trigger, a month calendar in a dialog (never a second sheet on top of a sheet), bounded by
 * `minimumDate` / `maximumDate`. The picker works in calendar-only dates, so the value is the
 * picked day itself — never `toISOString()`. Props are unchanged from the native-picker version
 * (`goal-form`, `goal-sheets` call it).
 */
export function GoalDateField({
  label,
  value,
  onChange,
  minimumDate,
  maximumDate,
}: {
  label: string;
  value: string;
  onChange: (isoDate: string) => void;
  minimumDate?: string;
  maximumDate?: string;
}) {
  const { t, format, locale } = useI18n();
  const shown = format.date(isoDay(value), "medium");
  return (
    <DatePicker
      value={{ value, label: shown }}
      onValueChange={(o) => {
        if (o) onChange(o.value.slice(0, 10));
      }}
      locale={locale}
      formatDate={(d) => format.date(isoDay(d.toString()), "medium")}
      className="gap-2"
    >
      <Label>{label}</Label>
      <DatePicker.Select presentation="dialog">
        <DatePicker.Trigger
          accessibilityLabel={t("mobile.goals.form.dateA11y", { label, date: shown })}
          className="self-start"
        >
          <DatePicker.Value className="font-body-semibold text-base text-foreground" />
          <DatePicker.TriggerIndicator />
        </DatePicker.Trigger>
        <DatePicker.Portal>
          <DatePicker.Overlay />
          <DatePicker.Content presentation="dialog">
            <DatePicker.Calendar
              accessibilityLabel={t("mobile.dateField.pickA11y", { label })}
              minValue={toCalendarDay(minimumDate)}
              maxValue={toCalendarDay(maximumDate)}
            >
              <Calendar.Header>
                <Calendar.Heading />
                <Calendar.NavButton
                  slot="previous"
                  accessibilityLabel={t("mobile.dateField.previousMonth")}
                />
                <Calendar.NavButton
                  slot="next"
                  accessibilityLabel={t("mobile.dateField.nextMonth")}
                />
              </Calendar.Header>
              <Calendar.Grid>
                <Calendar.GridHeader>
                  {(day) => <Calendar.HeaderCell day={day} />}
                </Calendar.GridHeader>
                <Calendar.GridBody>{(date) => <Calendar.Cell date={date} />}</Calendar.GridBody>
              </Calendar.Grid>
            </DatePicker.Calendar>
          </DatePicker.Content>
        </DatePicker.Portal>
      </DatePicker.Select>
    </DatePicker>
  );
}
