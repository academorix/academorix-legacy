import { currencyExponent } from "@academorix/domain";
import {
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
import type { ReactNode } from "react";

import type { FieldDef, FieldOption } from "../core/fields";

/** A value a web control edits. Money is integer minor units; a file is a storage ref. */
export type WebFieldValue = string | number | boolean | readonly string[] | null;

export interface FieldSlotProps {
  field: FieldDef<any>;
  value: WebFieldValue;
  error?: string;
  onChange: (v: WebFieldValue) => void;
  onBlur: () => void;
}

/** App-supplied renderers for the kinds a package can't own (a scope tree, an uploader). */
export interface WebFieldSlots {
  scope?: (props: FieldSlotProps) => ReactNode;
  fileRef?: (props: FieldSlotProps) => ReactNode;
}

export interface FieldControlProps {
  field: FieldDef<any>;
  value: WebFieldValue;
  error?: string;
  onChange: (v: WebFieldValue) => void;
  onBlur: () => void;
  slots?: WebFieldSlots;
}

function SelectControl({
  f,
  options,
  value,
  invalid,
  help,
  err,
  onChange,
  onBlur,
}: {
  f: FieldDef<any>;
  options: readonly FieldOption[];
  value: WebFieldValue;
  invalid: boolean;
  help: ReactNode;
  err: ReactNode;
  onChange: (v: WebFieldValue) => void;
  onBlur: () => void;
}) {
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
      <Label className={f.hideLabel ? "sr-only" : undefined}>{f.label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      {help}
      {err}
      <Select.Popover>
        <ListBox>
          {options.map((o) => (
            <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
              {o.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

/**
 * One coded field, rendered with HeroUI v3 (React Aria underneath: labels, descriptions and
 * errors are wired for assistive tech). Controlled: the caller owns value, error and blur —
 * a CreateFlow step, a react-hook-form Controller (`FormFields`), or a page's own state.
 */
export function FieldControl({
  field: f,
  value,
  error,
  onChange,
  onBlur,
  slots,
}: FieldControlProps) {
  const invalid = Boolean(error);
  const help = f.description ? <Description>{f.description}</Description> : null;
  const err = <FieldError>{error}</FieldError>;
  const labelCls = f.hideLabel ? "sr-only" : undefined;

  switch (f.kind) {
    case "text":
    case "email":
    case "phone":
      return (
        <TextField
          autoComplete={f.autoComplete}
          className="w-full"
          isInvalid={invalid}
          isRequired={f.required}
          name={f.name}
          type={f.kind === "phone" ? "tel" : f.kind}
          value={typeof value === "string" ? value : ""}
          onBlur={onBlur}
          onChange={onChange}
        >
          <Label className={labelCls}>{f.label}</Label>
          <Input className="w-full" maxLength={f.maxLength} placeholder={f.placeholder} />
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
          <Label className={labelCls}>{f.label}</Label>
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
          <Label className={labelCls}>{f.label}</Label>
          <TextArea
            className="w-full"
            maxLength={f.maxLength}
            placeholder={f.placeholder}
            rows={4}
          />
          {help}
          {err}
        </TextField>
      );
    case "select":
      return (
        <SelectControl
          err={err}
          f={f}
          help={help}
          invalid={invalid}
          options={f.options}
          value={value}
          onBlur={onBlur}
          onChange={onChange}
        />
      );
    case "scope":
      if (slots?.scope) return <>{slots.scope({ field: f, value, error, onChange, onBlur })}</>;
      return (
        <SelectControl
          err={err}
          f={f}
          help={help}
          invalid={invalid}
          options={f.options ?? []}
          value={value}
          onBlur={onBlur}
          onChange={onChange}
        />
      );
    case "file-ref":
      if (slots?.fileRef) return <>{slots.fileRef({ field: f, value, error, onChange, onBlur })}</>;
      // No uploader supplied: show the stored reference read-only (never a public URL).
      return (
        <TextField
          className="w-full"
          isInvalid={invalid}
          isReadOnly
          name={f.name}
          value={typeof value === "string" ? value : ""}
        >
          <Label className={labelCls}>{f.label}</Label>
          <Input className="w-full" placeholder="No file" />
          {help}
          {err}
        </TextField>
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
          <Label className={labelCls}>{f.label}</Label>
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
          <Label className={labelCls}>{f.label}</Label>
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
          <Label className={labelCls}>{f.label}</Label>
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
          <Label className={labelCls}>{f.label}</Label>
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
            <Label className={labelCls}>{f.label}</Label>
            {help}
          </Switch.Content>
        </Switch>
      );
  }
}
