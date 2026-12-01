import {
  Calendar,
  DateField,
  DatePicker,
  Description,
  FieldError,
  Radio,
  RadioGroup,
  TextArea,
  TextField,
  TimeField,
} from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { FieldLabel } from "@/components/field-label/field-label";

/*
 * Form fields of the Oversight sheets, on HeroUI parts (ui.md §3): a calendar day, a time of day,
 * a counted text and choice cards. Never a browser date or time input. The day and the time are
 * read as the strings the contract carries ("2026-11-24", "10:00").
 */

/** A calendar day: typed segments and a calendar popover. Answers "YYYY-MM-DD", or "" when cleared. */
export function DayField({
  label,
  onChange,
  description,
  errorMessage,
  isRequired,
}: {
  label: string;
  onChange: (value: string) => void;
  description?: ReactNode;
  errorMessage?: ReactNode;
  isRequired?: boolean;
}) {
  return (
    <DatePicker
      className="w-full"
      isInvalid={Boolean(errorMessage)}
      isRequired={isRequired}
      onChange={(d) => onChange(d ? d.toString().slice(0, 10) : "")}
    >
      <FieldLabel optional={!isRequired}>{label}</FieldLabel>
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
      <DatePicker.Popover offset={4} placement="bottom start">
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

const two = (n: number) => String(n).padStart(2, "0");

/** A time of day in 24 hours. Answers "HH:MM", or "" while a segment is empty. */
export function ClockField({
  label,
  onChange,
  description,
  errorMessage,
  isRequired,
}: {
  label: string;
  onChange: (value: string) => void;
  description?: ReactNode;
  errorMessage?: ReactNode;
  isRequired?: boolean;
}) {
  return (
    <TimeField
      className="w-full"
      granularity="minute"
      hourCycle={24}
      isInvalid={Boolean(errorMessage)}
      isRequired={isRequired}
      onChange={(t) => onChange(t ? `${two(t.hour)}:${two(t.minute)}` : "")}
    >
      <FieldLabel optional={!isRequired}>{label}</FieldLabel>
      <TimeField.Group fullWidth>
        <TimeField.Input>{(segment) => <TimeField.Segment segment={segment} />}</TimeField.Input>
      </TimeField.Group>
      {description ? <Description>{description}</Description> : null}
      {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}
    </TimeField>
  );
}

/** A longer text with its length counted against the limit. */
export function CountedText({
  label,
  value,
  onChange,
  max,
  counter,
  description,
  errorMessage,
  rows = 5,
  isRequired = true,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  /** "185 of 500 characters", from the catalogue. */
  counter: string;
  description?: ReactNode;
  errorMessage?: ReactNode;
  rows?: number;
  isRequired?: boolean;
}) {
  return (
    <TextField
      fullWidth
      className="w-full"
      isRequired={isRequired}
      isInvalid={Boolean(errorMessage)}
      value={value}
      onChange={onChange}
    >
      <FieldLabel optional={!isRequired}>{label}</FieldLabel>
      <TextArea fullWidth className="text-base sm:text-sm" maxLength={max} rows={rows} />
      <Description>
        {description ? <span className="block">{description}</span> : null}
        <span aria-live="polite">{counter}</span>
      </Description>
      {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}
    </TextField>
  );
}

export interface ChoiceOption<T extends string> {
  id: T;
  label: string;
  /** The one-line consequence under the label. */
  description?: string;
}

/**
 * One choice from a short fixed set, each with what it means (design canvas, CcInspectionPlan
 * "Kind of inspection"): a HeroUI radio group drawn as cards. The dot and the border say which
 * one is chosen; arrows move, the group is one tab stop.
 */
export function ChoiceCards<T extends string>({
  label,
  options,
  value,
  onChange,
  columns = 1,
  isOptional = false,
}: {
  label: string;
  options: readonly ChoiceOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  columns?: 1 | 2 | 3;
  /** The choice may be left unmade: the label says "(optional)". */
  isOptional?: boolean;
}) {
  return (
    <RadioGroup
      className="w-full"
      value={value ?? ""}
      variant="secondary"
      onChange={(v) => {
        const next = options.find((o) => o.id === v);
        if (next) onChange(next.id);
      }}
    >
      <FieldLabel optional={isOptional}>{label}</FieldLabel>
      <div
        className={clsx(
          "grid w-full gap-2",
          columns === 2 && "sm:grid-cols-2",
          columns === 3 && "grid-cols-3",
        )}
      >
        {options.map((o) => (
          <Radio key={o.id} className="mt-0! min-w-0" value={o.id}>
            <Radio.Content className="flex w-full items-start gap-2.5 rounded-surface border border-separator p-3 data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-foreground data-[selected=true]:bg-surface-secondary">
              <Radio.Control className="mt-1">
                <Radio.Indicator />
              </Radio.Control>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{o.label}</span>
                {o.description ? (
                  <span className="block text-xs text-muted">{o.description}</span>
                ) : null}
              </span>
            </Radio.Content>
          </Radio>
        ))}
      </div>
    </RadioGroup>
  );
}
