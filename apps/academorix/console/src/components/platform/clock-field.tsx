import { Time } from "@internationalized/date";
import { Description, FieldError, Label, TimeField } from "@heroui/react";
import type { ReactNode } from "react";

import { formatClockValue, parseClockValue } from "./clock-field-model";

/*
 * ClockField — the one time-of-day field (apps/academorix/docs/src/internal/standards/ui.md; backlog S12). HeroUI TimeField
 * with hour and minute segments in the reader's locale, reading and writing the "HH:MM" string
 * the API stores. Screens use this, never a text box with "21:00" as a placeholder, `type="time"`
 * or TimeField directly, so the implementation changes in this one file.
 */
export function ClockField({
  label,
  value,
  onChange,
  description,
  errorMessage,
  isDisabled,
  isRequired,
  isInvalid,
  className,
  name,
  hideLabel,
}: {
  label: ReactNode;
  /** Keep the label for screen readers only (a row whose heading already says it). */
  hideLabel?: boolean;
  /** "HH:MM", or "" when empty. */
  value: string;
  /** "HH:MM", or "" when the person clears a segment. */
  onChange: (value: string) => void;
  description?: ReactNode;
  errorMessage?: ReactNode;
  isDisabled?: boolean;
  isRequired?: boolean;
  isInvalid?: boolean;
  className?: string;
  name?: string;
}) {
  const clock = parseClockValue(value);
  return (
    <TimeField
      className={className}
      granularity="minute"
      isDisabled={isDisabled}
      isInvalid={isInvalid ?? (value !== "" && clock === null)}
      isRequired={isRequired}
      name={name}
      value={clock ? new Time(clock.hour, clock.minute) : null}
      onChange={(t) => onChange(t ? formatClockValue({ hour: t.hour, minute: t.minute }) : "")}
    >
      <Label className={hideLabel ? "sr-only" : undefined}>{label}</Label>
      <TimeField.Group>
        <TimeField.Input>{(segment) => <TimeField.Segment segment={segment} />}</TimeField.Input>
      </TimeField.Group>
      {description ? <Description>{description}</Description> : null}
      {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}
    </TimeField>
  );
}
