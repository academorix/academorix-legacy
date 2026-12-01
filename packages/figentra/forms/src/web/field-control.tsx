import { currencyExponent } from "@academorix/domain";
import {
  Calendar,
  DateField,
  DatePicker,
  Description,
  FieldError,
  Input,
  ComboBox,
  Header,
  Label,
  ListBox,
  NumberField,
  Switch,
  Tag,
  TagGroup,
  TextArea,
  TextField,
} from "@heroui/react";
import { parseDate } from "@internationalized/date";
import type { ReactNode } from "react";

import type { FieldDef, FieldOption } from "../core/fields";

/** A value a web control edits. Money is integer minor units; a file is a storage ref. */
export type WebFieldValue = string | number | boolean | readonly string[] | null;

export interface FieldSlotProps {
  field: FieldDef<never>;
  value: WebFieldValue;
  error?: string;
  onChange: (v: WebFieldValue) => void;
  onBlur: () => void;
}

/** App-supplied renderers for the kinds a package can't own (a scope tree, an uploader). */
export interface WebFieldSlots {
  scope?: (props: FieldSlotProps) => ReactNode;
  fileRef?: (props: FieldSlotProps) => ReactNode;
  /** The app's own picker for `select` (the console's EnumCombobox). Default: a ComboBox. */
  select?: (props: FieldSlotProps & { options: readonly FieldOption[] }) => ReactNode;
  /** The app's own picker for `multiselect`. Default: a multiple ComboBox with chips. */
  multiselect?: (props: FieldSlotProps & { options: readonly FieldOption[] }) => ReactNode;
  /**
   * Draws a field's label or description where the words show (the console marks one shown in the
   * approved English with its language, ACA-3020; the phone's `NativeFieldSlots.text`). Accessible
   * names (`aria-label`) keep the plain string.
   */
  text?: (text: string, part: "label" | "description") => ReactNode;
}

export interface FieldControlProps {
  field: FieldDef<never>;
  value: WebFieldValue;
  error?: string;
  onChange: (v: WebFieldValue) => void;
  onBlur: () => void;
  slots?: WebFieldSlots;
}

function optionItems(options: readonly FieldOption[]) {
  const groups: { title: string | null; items: FieldOption[] }[] = [];
  for (const o of options) {
    const title = o.group ?? null;
    const g = groups.find((x) => x.title === title);
    if (g) g.items.push(o);
    else groups.push({ title, items: [o] });
  }
  const item = (o: FieldOption) => (
    <ListBox.Item key={o.id} id={o.id} textValue={o.label}>
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{o.label}</span>
        {o.description ? (
          <span className="truncate text-xs opacity-70">{o.description}</span>
        ) : null}
      </span>
      <ListBox.ItemIndicator />
    </ListBox.Item>
  );
  return groups.map((g) =>
    g.title ? (
      <ListBox.Section key={g.title}>
        <Header>{g.title}</Header>
        {g.items.map(item)}
      </ListBox.Section>
    ) : (
      g.items.map(item)
    ),
  );
}

/** `select` / `multiselect`: a HeroUI ComboBox (type to filter), never a raw Select. */
function ComboControl({
  f,
  options,
  value,
  multiple,
  invalid,
  help,
  err,
  labelText,
  onChange,
  onBlur,
}: {
  f: FieldDef<never>;
  options: readonly FieldOption[];
  value: WebFieldValue;
  multiple: boolean;
  invalid: boolean;
  help: ReactNode;
  err: ReactNode;
  /** The label as drawn (`WebFieldSlots.text`). */
  labelText: ReactNode;
  onChange: (v: WebFieldValue) => void;
  onBlur: () => void;
}) {
  const label = <Label className={f.hideLabel ? "sr-only" : undefined}>{labelText}</Label>;
  const input = (
    <ComboBox.InputGroup>
      <Input className="w-full" placeholder={f.placeholder ?? "Choose…"} />
      <ComboBox.Trigger />
    </ComboBox.InputGroup>
  );
  const list = (
    <ComboBox.Popover>
      <ListBox renderEmptyState={() => <p className="px-3 py-2 text-sm opacity-70">No matches</p>}>
        {optionItems(options)}
      </ListBox>
    </ComboBox.Popover>
  );
  if (multiple) {
    const picked = Array.isArray(value) ? value : [];
    return (
      <div className="flex w-full flex-col gap-1.5">
        <ComboBox<object, "multiple">
          fullWidth
          isInvalid={invalid}
          isRequired={f.required}
          name={f.name}
          selectionMode="multiple"
          value={[...picked]}
          onBlur={onBlur}
          onChange={(keys) => onChange((keys as readonly (string | number)[]).map(String))}
        >
          {label}
          {input}
          {help}
          {err}
          {list}
        </ComboBox>
        {picked.length ? (
          <TagGroup
            aria-label={`${f.label}: selected`}
            size="sm"
            onRemove={(keys) => onChange(picked.filter((id) => !keys.has(id)))}
          >
            <TagGroup.List>
              {picked.map((id) => {
                const o = options.find((x) => x.id === id);
                return (
                  <Tag key={id} id={id} textValue={o?.label ?? id}>
                    {o?.label ?? id}
                    <Tag.RemoveButton aria-label={`Remove ${o?.label ?? id}`} />
                  </Tag>
                );
              })}
            </TagGroup.List>
          </TagGroup>
        ) : null}
      </div>
    );
  }
  return (
    <ComboBox
      fullWidth
      isInvalid={invalid}
      isRequired={f.required}
      name={f.name}
      value={typeof value === "string" && value ? value : null}
      onBlur={onBlur}
      onChange={(k) => onChange(k === null || k === undefined ? null : String(k))}
    >
      {label}
      {input}
      {help}
      {err}
      {list}
    </ComboBox>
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
  const show = (text: string, part: "label" | "description"): ReactNode =>
    slots?.text ? slots.text(text, part) : text;
  const help = f.description ? (
    <Description>{show(f.description, "description")}</Description>
  ) : null;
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
          <Label className={labelCls}>{show(f.label, "label")}</Label>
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
          <Label className={labelCls}>{show(f.label, "label")}</Label>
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
          <Label className={labelCls}>{show(f.label, "label")}</Label>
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
      if (slots?.select)
        return (
          <>{slots.select({ field: f, value, error, onChange, onBlur, options: f.options })}</>
        );
      return (
        <ComboControl
          err={err}
          f={f}
          help={help}
          invalid={invalid}
          labelText={show(f.label, "label")}
          multiple={false}
          options={f.options}
          value={value}
          onBlur={onBlur}
          onChange={onChange}
        />
      );
    case "scope":
      if (slots?.scope) return <>{slots.scope({ field: f, value, error, onChange, onBlur })}</>;
      return (
        <ComboControl
          err={err}
          f={f}
          help={help}
          invalid={invalid}
          labelText={show(f.label, "label")}
          multiple={false}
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
          <Label className={labelCls}>{show(f.label, "label")}</Label>
          <Input className="w-full" placeholder="No file" />
          {help}
          {err}
        </TextField>
      );
    case "multiselect":
      if (slots?.multiselect)
        return (
          <>{slots.multiselect({ field: f, value, error, onChange, onBlur, options: f.options })}</>
        );
      return (
        <ComboControl
          err={err}
          f={f}
          help={help}
          invalid={invalid}
          labelText={show(f.label, "label")}
          multiple
          options={f.options}
          value={value}
          onBlur={onBlur}
          onChange={onChange}
        />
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
          <Label className={labelCls}>{show(f.label, "label")}</Label>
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
          <Label className={labelCls}>{show(f.label, "label")}</Label>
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
          <Label className={labelCls}>{show(f.label, "label")}</Label>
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
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label className={labelCls}>{show(f.label, "label")}</Label>
            {help}
          </Switch.Content>
        </Switch>
      );
  }
}
