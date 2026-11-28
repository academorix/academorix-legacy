import { Description, FieldError, Label, TextField } from "heroui-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { formFieldInvalid } from "./form-field-model";

export type DateFieldProps = {
  /** The label above the picker. */
  label: string;
  /**
   * Leaves the label out when the picker draws its own (the HeroUI Pro `DatePicker` with a
   * `Label` inside). The picker's trigger then carries the accessible name.
   */
  hideLabel?: boolean;
  /** The error words. A non-empty text makes the field invalid and is shown as a `FieldError`. */
  error?: string | null;
  /** Overrides the invalid state. */
  invalid?: boolean;
  /** A line under the picker. */
  description?: string;
  /** Shows the required marker the HeroUI field draws. */
  required?: boolean;
  disabled?: boolean;
  testID?: string;
  /** Classes of the field wrapper. */
  className?: string;
  /**
   * The picker itself and its accessories: the HeroUI Pro `DatePicker` / `DateTimePicker`, an
   * "Add date" button, a clear button. Laid out in one row, at least 48 high.
   */
  children: ReactNode;
};

/**
 * The kit's frame for a date or date-time picker: the same HeroUI `TextField` wrapper, label,
 * description and error as `FormField`, with a picker slot in place of the text input. The picker,
 * what the value means and when it changes stay with the caller (dates never pass through
 * `toISOString()` on a calendar day); this piece decides only the markup and the field state.
 */
export function DateField({
  label,
  hideLabel = false,
  error,
  invalid,
  description,
  required,
  disabled,
  testID,
  className,
  children,
}: DateFieldProps) {
  const isInvalid = formFieldInvalid(error, invalid);
  return (
    <TextField
      className={className}
      isInvalid={isInvalid}
      isRequired={required}
      isDisabled={disabled}
      testID={testID}
    >
      {hideLabel ? null : <Label>{label}</Label>}
      <View className="min-h-12 flex-row items-end gap-2">{children}</View>
      {description ? <Description>{description}</Description> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </TextField>
  );
}
