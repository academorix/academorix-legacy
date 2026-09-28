
import { currencyExponent } from "@academorix/domain";
import {
  Button,
  Calendar,
  Checkbox,
  CheckboxGroup,
  DateField,
  DatePicker,
  Description,
  FieldError,
  Input,
  Label,
  ListBox,
  NumberField,
  Select,
  Switch,
  TextArea,
  TextField,
} from "@heroui/react";
import { parseDate } from "@internationalized/date";
import { useEffect, useMemo, useState } from "react";

import { availableIn, type ModuleId } from "../nav";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import type { FieldValue, FormField, FormValues } from "./types";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()-]{7,}$/;

const isEmpty = (v: FieldValue) => v === null || v === "" || (Array.isArray(v) && v.length === 0);

export function validateField<V extends FormValues>(f: FormField<V>, values: V): string | null {
  if (f.hidden?.(values)) return null;
  const v = values[f.name] ?? null;
  if (f.required && f.kind !== "switch" && isEmpty(v)) return `Enter ${f.label.toLowerCase()}.`;
  if (!isEmpty(v)) {
    if (f.kind === "email" && !EMAIL.test(String(v))) return "Enter a valid email address.";
    if (f.kind === "phone" && !PHONE.test(String(v)))
      return "Enter a phone number with country code.";
    if (f.kind === "number" && typeof v === "number") {
      if (f.min !== undefined && v < f.min) return `Must be at least ${f.min}.`;
      if (f.max !== undefined && v > f.max) return `Must be at most ${f.max}.`;
    }
    if (f.kind === "money" && typeof v === "number" && v < 0) return "Amount can't be negative.";
  }
  return f.validate?.(v, values) ?? null;
}

export const sameValue = (a: FieldValue, b: FieldValue) =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((x, i) => x === b[i])
    : a === b;

/**
 * Page-local edit form in a md drawer (a bottom sheet below 900px), built from a coded
 * field list. Inline validation on blur and on submit, focus moves to the first error,
 * and closing with unsaved changes asks first (the drawer layer's guard). Without
 * `onSubmit` the form is a preview: fields work, saving is gated with "Available in M#".
 * Creates use CreateFlow (flows/) instead.
 */
export function ResourceForm<V extends FormValues>({
  isOpen,
  onOpenChange,
  title,
  subtitle,
  fields,
  initialValues,
  onSubmit,
  submitLabel = "Save",
  module,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  fields: readonly FormField<V>[];
  initialValues: V;
  /** Resolve true to close (the kit's `useResource` handlers already toast). */
  onSubmit?: (values: V) => Promise<boolean>;
  submitLabel?: string;
  module: ModuleId;
}) {
  const [values, setValues] = useState<V>(initialValues);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setValues(initialValues);
      setTouched(new Set());
      setSubmitted(false);
    }
  }, [isOpen, initialValues]);

  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    for (const f of fields) {
      const msg = validateField(f, values);
      if (msg) e[f.name] = msg;
    }
    return e;
  }, [fields, values]);

  const dirty = fields.some((f) => !sameValue(values[f.name] ?? null, initialValues[f.name] ?? null));

  const set = (name: string, v: FieldValue) => setValues((s) => ({ ...s, [name]: v }));
  const blur = (name: string) => setTouched((t) => new Set(t).add(name));
  const errorOf = (name: string) => (submitted || touched.has(name) ? errors[name] : undefined);

  const submit = async () => {
    setSubmitted(true);
    const first = fields.find((f) => errors[f.name]);
    if (first) {
      document
        .querySelector<HTMLElement>(
          `[data-field="${first.name}"] input, [data-field="${first.name}"] textarea, [data-field="${first.name}"] button`,
        )
        ?.focus();
      return;
    }
    if (!onSubmit) return;
    setBusy(true);
    try {
      if (await onSubmit(values)) onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  const formId = `form-${title.replace(/\W+/g, "-").toLowerCase()}`;

  return (
    <OverlaySheet ariaLabel={title} isOpen={isOpen} size="md" onOpenChange={(o) => !o && onOpenChange(false)}>
      <ResourceDrawer
        primary={
          onSubmit ? { label: submitLabel, form: formId, isPending: busy } : { label: submitLabel, module }
        }
        subtitle={subtitle}
        title={title}
      >
        {!onSubmit ? (
          <p className="type-small mb-4 rounded-md bg-surface-secondary px-3 py-2 text-muted">
            Preview of the fields — saving is {availableIn(module).toLowerCase()}.
          </p>
        ) : null}
        {/* The layer asks "Discard unsaved changes?" on close while this form is dirty. */}
        <OverlayForm className="grid grid-cols-1 gap-4 sm:grid-cols-2" id={formId} isDirty={dirty} onSubmit={() => void submit()}>
          {fields.map((f) => (
            <div
              key={f.name}
              className={f.wide || f.kind === "textarea" || f.kind === "multiselect" ? "sm:col-span-2" : undefined}
              data-field={f.name}
            >
              <Field
                error={errorOf(f.name)}
                field={f}
                value={values[f.name] ?? null}
                onBlur={() => blur(f.name)}
                onChange={(v) => set(f.name, v)}
              />
            </div>
          ))}
        </OverlayForm>
      </ResourceDrawer>
    </OverlaySheet>
  );
}

export function Field<V extends FormValues>({
  field: f,
  value,
  error,
  onChange,
  onBlur,
}: {
  field: FormField<V>;
  value: FieldValue;
  error?: string;
  onChange: (v: FieldValue) => void;
  onBlur: () => void;
}) {
  const invalid = Boolean(error);
  const help = f.description ? <Description>{f.description}</Description> : null;
  const err = <FieldError>{error}</FieldError>;

  switch (f.kind) {
    case "text":
    case "email":
    case "phone":
      return (
        <TextField
          className="w-full"
          isInvalid={invalid}
          isRequired={f.required}
          name={f.name}
          type={f.kind === "phone" ? "tel" : f.kind}
          value={typeof value === "string" ? value : ""}
          onBlur={onBlur}
          onChange={onChange}
        >
          <Label>{f.label}</Label>
          <Input className="w-full" placeholder={f.placeholder} />
          {help}
          {err}
        </TextField>
      );
    case "datetime":
      return (
        <TextField
          className="w-full"
          isInvalid={invalid}
          isRequired={f.required}
          name={f.name}
          type="datetime-local"
          value={typeof value === "string" ? value : ""}
          onBlur={onBlur}
          onChange={onChange}
        >
          <Label>{f.label}</Label>
          <Input className="w-full" />
          {help}
          {err}
        </TextField>
      );
    case "textarea":
      return (
        <TextField
          className="w-full"
          isInvalid={invalid}
          isRequired={f.required}
          name={f.name}
          value={typeof value === "string" ? value : ""}
          onBlur={onBlur}
          onChange={onChange}
        >
          <Label>{f.label}</Label>
          <TextArea className="w-full" placeholder={f.placeholder} rows={4} />
          {help}
          {err}
        </TextField>
      );
    case "select":
      return (
        <Select
          className="w-full"
          isInvalid={invalid}
          isRequired={f.required}
          name={f.name}
          placeholder={f.placeholder ?? "Choose…"}
          value={typeof value === "string" && value ? value : null}
          onBlur={onBlur}
          onChange={(k) => onChange(k === null ? null : String(k))}
        >
          <Label>{f.label}</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          {help}
          {err}
          <Select.Popover>
            <ListBox>
              {f.options.map((o) => (
                <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
                  {o.label}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      );
    case "multiselect":
      return (
        <CheckboxGroup
          isInvalid={invalid}
          isRequired={f.required}
          name={f.name}
          value={Array.isArray(value) ? [...value] : []}
          onBlur={onBlur}
          onChange={(v) => onChange(v)}
        >
          <Label>{f.label}</Label>
          {help}
          <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {f.options.map((o) => (
              <Checkbox key={o.id} value={o.id}>
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  {o.label}
                </Checkbox.Content>
              </Checkbox>
            ))}
          </div>
          {err}
        </CheckboxGroup>
      );
    case "date": {
      let parsed = null;
      try {
        parsed = typeof value === "string" && value ? parseDate(value) : null;
      } catch {
        parsed = null;
      }
      return (
        <DatePicker
          className="w-full"
          isInvalid={invalid}
          isRequired={f.required}
          name={f.name}
          value={parsed}
          onBlur={onBlur}
          onChange={(d) => onChange(d ? d.toString() : null)}
        >
          <Label>{f.label}</Label>
          <DateField.Group fullWidth>
            <DateField.Input>
              {(segment) => <DateField.Segment segment={segment} />}
            </DateField.Input>
            <DateField.Suffix>
              <DatePicker.Trigger>
                <DatePicker.TriggerIndicator />
              </DatePicker.Trigger>
            </DateField.Suffix>
          </DateField.Group>
          {help}
          {err}
          <DatePicker.Popover>
            <Calendar aria-label={f.label}>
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
    case "number":
      return (
        <NumberField
          className="w-full"
          isInvalid={invalid}
          isRequired={f.required}
          maxValue={f.max}
          minValue={f.min}
          name={f.name}
          value={typeof value === "number" ? value : NaN}
          onBlur={onBlur}
          onChange={(n) => onChange(Number.isNaN(n) ? null : n)}
        >
          <Label>{f.label}</Label>
          <NumberField.Group>
            <NumberField.DecrementButton />
            <NumberField.Input className="w-full" />
            <NumberField.IncrementButton />
          </NumberField.Group>
          {help}
          {err}
        </NumberField>
      );
    case "money": {
      const exp = currencyExponent(f.currency);
      return (
        <NumberField
          className="w-full"
          formatOptions={{ style: "currency", currency: f.currency }}
          isInvalid={invalid}
          isRequired={f.required}
          minValue={0}
          name={f.name}
          step={1 / 10 ** exp}
          value={typeof value === "number" ? value / 10 ** exp : NaN}
          onBlur={onBlur}
          // Stored as integer minor units — never a float.
          onChange={(n) => onChange(Number.isNaN(n) ? null : Math.round(n * 10 ** exp))}
        >
          <Label>{f.label}</Label>
          <NumberField.Group>
            <NumberField.Input className="w-full" />
          </NumberField.Group>
          {help}
          {err}
        </NumberField>
      );
    }
    case "switch":
      return (
        <Switch
          isSelected={value === true}
          name={f.name}
          onBlur={onBlur}
          onChange={(on) => onChange(on)}
        >
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Content>
            <Label>{f.label}</Label>
            {help}
          </Switch.Content>
        </Switch>
      );
  }
}
