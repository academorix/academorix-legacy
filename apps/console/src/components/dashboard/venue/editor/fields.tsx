import { Input, Label, NumberField, TextField } from "@heroui/react";
import { useEffect, useState } from "react";

/*
 * Small fields of the editor's aside: a number typed in metres (HeroUI NumberField, committed on Enter or
 * blur, so one edit is one history step) and a name that is committed when the person leaves it (so a
 * trailing space can be typed on the way to the next word).
 */

export function MetreField({
  label,
  value,
  onChange,
  min,
  max,
  step = 0.5,
  isDisabled,
  testId,
  unit,
  hideLabel,
}: {
  label: string;
  hideLabel?: boolean;
  value: number;
  onChange(v: number): void;
  min?: number;
  max?: number;
  step?: number;
  isDisabled?: boolean;
  testId?: string;
  unit?: string;
}) {
  return (
    <NumberField
      className="min-w-0"
      data-testid={testId}
      formatOptions={{
        maximumFractionDigits: 2,
        ...(unit ? { style: "unit", unit, unitDisplay: "narrow" } : {}),
      }}
      isDisabled={isDisabled}
      maxValue={max}
      minValue={min}
      step={step}
      value={value}
      onChange={(v) => {
        if (!Number.isNaN(v)) onChange(v);
      }}
    >
      <Label className={hideLabel ? "sr-only" : undefined}>{label}</Label>
      <NumberField.Group>
        <NumberField.DecrementButton />
        <NumberField.Input className="w-full tabular-nums" />
        <NumberField.IncrementButton />
      </NumberField.Group>
    </NumberField>
  );
}

export function NameField({
  label,
  value,
  onCommit,
  maxLength = 80,
  testId,
  hideLabel,
}: {
  label: string;
  hideLabel?: boolean;
  value: string;
  onCommit(v: string): void;
  maxLength?: number;
  testId?: string;
}) {
  const [text, setText] = useState(value);
  // oxlint-disable-next-line react/set-state-in-effect -- a value changed elsewhere (undo, another field) replaces the text being typed
  useEffect(() => setText(value), [value]);
  const commit = () => {
    const next = text.trim();
    if (next && next !== value) onCommit(next);
    else setText(value);
  };
  return (
    <TextField className="min-w-0" maxLength={maxLength} value={text} onChange={setText}>
      <Label className={hideLabel ? "sr-only" : undefined}>{label}</Label>
      <Input
        data-testid={testId}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
    </TextField>
  );
}
