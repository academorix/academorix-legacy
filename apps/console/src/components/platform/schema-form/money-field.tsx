import { currencyExponent } from "@academorix/domain";
import { Description, FieldError, Label, NumberField } from "@heroui/react";

import { moneyShown, moneyStored } from "./schema-form-model";

/*
 * An amount in a SchemaForm: the HeroUI NumberField shows the currency and edits major units;
 * the form holds integer minor units, converted with `toMinorUnits` / `fromMinorUnits` in the
 * model, never a float (AGENTS.md rule 3). Nothing is added across currencies here.
 */
export function MoneyField({
  name,
  label,
  hideLabel,
  currency,
  value,
  description,
  errorMessage,
  isRequired,
  onChange,
  onBlur,
}: {
  name: string;
  label: string;
  hideLabel?: boolean;
  /** ISO code: the field's own currency. */
  currency: string;
  /** Integer minor units, or null when empty. */
  value: unknown;
  description?: string;
  errorMessage?: string;
  isRequired?: boolean;
  /** Integer minor units, or null when the person clears it. */
  onChange: (minor: number | null) => void;
  onBlur: () => void;
}) {
  return (
    <NumberField
      className="w-full"
      formatOptions={{ style: "currency", currency }}
      isInvalid={Boolean(errorMessage)}
      isRequired={isRequired}
      minValue={0}
      name={name}
      step={1 / 10 ** currencyExponent(currency)}
      value={moneyShown(value, currency)}
      onBlur={onBlur}
      onChange={(major) => onChange(moneyStored(major, currency))}
    >
      <Label className={hideLabel ? "sr-only" : undefined}>{label}</Label>
      <NumberField.Group>
        <NumberField.Input className="w-full" />
      </NumberField.Group>
      {description ? <Description>{description}</Description> : null}
      <FieldError>{errorMessage}</FieldError>
    </NumberField>
  );
}
