import { parseDate, type CalendarDate } from "@internationalized/date";
import { Calendar, DateField, DatePicker, Description, FieldError, Label } from "@heroui/react";
import type { ReactNode } from "react";

/*
 * DayField — the one calendar-day field outside the form kit (apps/academorix/docs/src/internal/standards/ui.md; backlog S12).
 * HeroUI DatePicker (typed segments plus a calendar popover), reading and writing the
 * "YYYY-MM-DD" string the API stores. Same anatomy as the form kit's `kind: "date"` field. Screens
 * use this, never `<Input type="date">` or DatePicker directly, so the implementation changes in
 * this one file.
 */

/** "2026-11-11" → a calendar date; empty or malformed → null. */
function toDate(value: string | null | undefined): CalendarDate | null {
  if (!value) return null;
  try {
    return parseDate(value);
  } catch {
    return null;
  }
}

export function DayField({
  label,
  value,
  onChange,
  description,
  errorMessage,
  isDisabled,
  isRequired,
  isInvalid,
  minValue,
  maxValue,
  className,
  name,
}: {
  label: string;
  /** "YYYY-MM-DD", or "" when empty. */
  value: string;
  /** "YYYY-MM-DD", or "" when cleared. */
  onChange: (value: string) => void;
  description?: ReactNode;
  errorMessage?: ReactNode;
  isDisabled?: boolean;
  isRequired?: boolean;
  isInvalid?: boolean;
  /** Earliest day allowed, "YYYY-MM-DD". */
  minValue?: string;
  /** Latest day allowed, "YYYY-MM-DD". */
  maxValue?: string;
  className?: string;
  name?: string;
}) {
  return (
    <DatePicker
      className={className ?? "w-full"}
      isDisabled={isDisabled}
      isInvalid={isInvalid}
      isRequired={isRequired}
      maxValue={toDate(maxValue)}
      minValue={toDate(minValue)}
      name={name}
      value={toDate(value)}
      onChange={(d) => onChange(d ? d.toString() : "")}
    >
      <Label>{label}</Label>
      <DateField.Group fullWidth>
        <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
        <DateField.Suffix>
          <DatePicker.Trigger>
            <DatePicker.TriggerIndicator />
          </DatePicker.Trigger>
        </DateField.Suffix>
      </DateField.Group>
      {description ? <Description>{description}</Description> : null}
      {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}
      <DatePicker.Popover>
        <Calendar aria-label={label}>
          <Calendar.Header>
            <Calendar.YearPickerTrigger>
              <Calendar.YearPickerTriggerHeading />
              <Calendar.YearPickerTriggerIndicator />
            </Calendar.YearPickerTrigger>
            <Calendar.NavButton slot="previous" />
            <Calendar.NavButton slot="next" />
          </Calendar.Header>
          <Calendar.Grid>
            <Calendar.GridHeader>
              {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
            </Calendar.GridHeader>
            <Calendar.GridBody>{(date) => <Calendar.Cell date={date} />}</Calendar.GridBody>
          </Calendar.Grid>
          <Calendar.YearPickerGrid>
            <Calendar.YearPickerGridBody>
              {({ year }) => <Calendar.YearPickerCell year={year} />}
            </Calendar.YearPickerGridBody>
          </Calendar.YearPickerGrid>
        </Calendar>
      </DatePicker.Popover>
    </DatePicker>
  );
}
