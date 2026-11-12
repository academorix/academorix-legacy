import type { NativeFieldSlotProps } from "@academorix/forms/native";
import {
  fromDate,
  getLocalTimeZone,
  parseDateTime,
  toCalendarDateTime,
} from "@internationalized/date";
import { Button, Description, FieldError, Label, TextField } from "heroui-native";
import { DateTimePicker } from "heroui-native-pro";
import { CalendarPlus, X } from "lucide-react-native";
import { View } from "react-native";

import { GoalDateField } from "@/components/goals/goal-date-field";
import { Icon } from "@/components/ui/icon";
import { useI18n } from "@/lib/i18n";

/*
 * The forms `date` slot for `date` / `datetime` fields. Values stay what the form definitions
 * validate — "YYYY-MM-DD" for a date, an ISO string for a date-time — built from the picked
 * LOCAL calendar day (never `toISOString()` on a date, which can shift a day).
 * A date uses the HeroUI Pro calendar (`GoalDateField`, row 4.34 D); a date-time uses the Pro
 * `DateTimePicker` (day + time wheels in a bottom sheet), both in the app theme on both
 * platforms. An optional field starts empty with "Add date" and can be cleared.
 */

const pad = (n: number) => String(n).padStart(2, "0");
const toIsoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function parse(value: unknown, withTime: boolean): Date | null {
  if (typeof value !== "string" || !value) return null;
  if (!withTime && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    return new Date(y, m - 1, d, 12);
  }
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t);
}

/** A picked instant as the picker's local wall-clock option (`YYYY-MM-DDTHH:mm:ss`). */
const toLocalOption = (d: Date, label: string) => ({
  value: toCalendarDateTime(fromDate(d, getLocalTimeZone())).toString(),
  label,
});

export function NativeDateField({
  field: f,
  value,
  error,
  onChange,
  onBlur,
}: NativeFieldSlotProps) {
  const { locale, t } = useI18n();
  const withTime = f.kind === "datetime";
  const date = parse(value, withTime);
  const emit = (d: Date) => {
    onChange(withTime ? d.toISOString() : toIsoDay(d));
    onBlur();
  };
  const formatter = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    ...(withTime ? { timeStyle: "short" as const } : {}),
  });
  const shown = date ? formatter.format(date) : null;

  return (
    <TextField isInvalid={Boolean(error)} isRequired={f.required}>
      {/* A picked date's Pro field carries its own label. */}
      {withTime || date === null ? <Label>{f.label}</Label> : null}
      <View className="min-h-12 flex-row items-end gap-2">
        {date === null ? (
          <Button
            variant="secondary"
            size="sm"
            onPress={() => emit(new Date())}
            accessibilityLabel={t("mobile.dateField.addA11y", { label: f.label })}
          >
            <Icon as={CalendarPlus} size={16} />
            <Button.Label className="font-body-semibold">{t("mobile.dateField.add")}</Button.Label>
          </Button>
        ) : !withTime ? (
          <View className="flex-1">
            <GoalDateField
              label={f.label}
              value={toIsoDay(date)}
              onChange={(day) => {
                onChange(day);
                onBlur();
              }}
            />
          </View>
        ) : (
          <DateTimePicker
            value={toLocalOption(date, shown ?? "")}
            onValueChange={(o) => {
              if (o) emit(parseDateTime(o.value).toDate(getLocalTimeZone()));
            }}
            isInvalid={Boolean(error)}
            locale={locale}
            formatDateTime={(d) => formatter.format(d.toDate(getLocalTimeZone()))}
            className="flex-1"
          >
            <DateTimePicker.Select>
              <DateTimePicker.Trigger
                accessibilityLabel={t("mobile.dateField.changeA11y", {
                  label: f.label,
                  value: shown ?? "",
                })}
              >
                <DateTimePicker.Value className="font-body-semibold text-base text-foreground" />
                <DateTimePicker.TriggerIndicator />
              </DateTimePicker.Trigger>
              <DateTimePicker.Portal>
                <DateTimePicker.Overlay />
                <DateTimePicker.Content presentation="bottom-sheet">
                  <DateTimePicker.Wheel />
                </DateTimePicker.Content>
              </DateTimePicker.Portal>
            </DateTimePicker.Select>
          </DateTimePicker>
        )}
        {date !== null && !f.required ? (
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            onPress={() => {
              onChange("");
              onBlur();
            }}
            accessibilityLabel={t("mobile.dateField.clearA11y", { label: f.label })}
          >
            <Icon as={X} size={16} color="muted" />
          </Button>
        ) : null}
      </View>
      {f.description ? <Description>{f.description}</Description> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </TextField>
  );
}
