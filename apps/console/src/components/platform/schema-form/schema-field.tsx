import type { FileRef } from "@academorix/api";
import { FieldControl, type WebFieldValue } from "@academorix/forms/web";
import { CircleExclamation } from "@gravity-ui/icons";
import type { FocusEvent } from "react";

import { ClockField } from "@/components/platform/clock-field";
import { DayField } from "@/components/platform/day-field";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import { ScopeField } from "@/components/dashboard/tenancy/scope-picker";
import { EntityCombobox, EnumCombobox, TeamCombobox } from "@/components/dashboard/pickers";
import { useT } from "@/components/i18n/i18n";

import { MoneyField } from "./money-field";
import {
  idsValue,
  idValue,
  isOptional,
  joinDayTime,
  optionsOf,
  splitDayTime,
  textValue,
  widgetOf,
  type AnyField,
  type FieldBinding,
} from "./schema-form-model";

/*
 * SchemaField — one field of a `defineForm` definition, drawn with the console's own parts and
 * nothing hand-built:
 *
 *   text email phone textarea number switch   the form package's HeroUI field control
 *   money                                      MoneyField (integer minor units)
 *   date / datetime / time of day              DayField, DayField + ClockField, ClockField
 *   select / multiselect                       EnumCombobox (fixed lists), or the EntityCombobox /
 *                                              TeamCombobox a binding asks for (records, teams)
 *   scope                                      ScopeField (one node, or several)
 *   file-ref                                   FileDropzone (a binding gives the upload purpose)
 *
 * Controlled: the form owns value, error and blur. An optional field says "(optional)" after its
 * label (ui.md 5g.6); a required one passes `isRequired` so assistive tech announces it.
 */
export function SchemaField({
  field,
  binding,
  value,
  error,
  onChange,
  onBlur,
  onBusyChange,
}: {
  field: AnyField;
  binding?: FieldBinding;
  value: unknown;
  error?: string;
  onChange: (value: unknown) => void;
  onBlur: () => void;
  /** An upload is in flight: the form holds its submit until it is not. */
  onBusyChange?: (busy: boolean) => void;
}) {
  const t = useT();
  const widget = widgetOf(field, binding);
  const label = isOptional(field)
    ? t("console.schemaForm.optional", { label: field.label })
    : field.label;
  const picker = {
    label,
    hideLabel: field.hideLabel,
    description: field.description,
    placeholder: field.placeholder,
    errorMessage: error,
    isRequired: field.required,
    name: field.name,
    clearable: !field.required,
    onBlur,
  };
  const options = optionsOf(field);
  // Focus leaving the whole group (not moving between its segments) counts as a blur.
  const leave = (e: FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget)) onBlur();
  };

  switch (widget) {
    case "money":
      return field.kind === "money" ? (
        <MoneyField
          currency={field.currency}
          description={field.description}
          errorMessage={error}
          hideLabel={field.hideLabel}
          isRequired={field.required}
          label={label}
          name={field.name}
          value={value}
          onBlur={onBlur}
          onChange={onChange}
        />
      ) : null;

    case "day":
      return (
        <div onBlur={leave}>
          <DayField
            description={field.description}
            errorMessage={error}
            isInvalid={Boolean(error)}
            isRequired={field.required}
            label={label}
            name={field.name}
            value={textValue(value)}
            onChange={(day) => onChange(day || null)}
          />
        </div>
      );

    case "clock":
      return (
        <div onBlur={leave}>
          <ClockField
            description={field.description}
            errorMessage={error}
            hideLabel={field.hideLabel}
            isInvalid={error ? true : undefined}
            isRequired={field.required}
            label={label}
            name={field.name}
            value={textValue(value)}
            onChange={(clock) => onChange(clock || null)}
          />
        </div>
      );

    case "daytime": {
      const { day, time } = splitDayTime(value);
      const timeLabel = t("console.schemaForm.timeOf", { label: field.label });
      return (
        <div
          aria-label={field.label}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2"
          role="group"
          onBlur={leave}
        >
          <DayField
            description={field.description}
            errorMessage={error}
            isInvalid={Boolean(error)}
            isRequired={field.required}
            label={label}
            name={field.name}
            value={day}
            onChange={(d) => onChange(joinDayTime(d, time))}
          />
          <ClockField
            isInvalid={error ? true : undefined}
            isRequired={field.required}
            label={
              isOptional(field) ? t("console.schemaForm.optional", { label: timeLabel }) : timeLabel
            }
            value={time}
            onChange={(c) => onChange(joinDayTime(day, c))}
          />
        </div>
      );
    }

    case "enum":
      return (
        <EnumCombobox
          {...picker}
          options={options}
          value={idValue(value)}
          onChange={(id) => onChange(id)}
        />
      );
    case "enumMulti":
      return (
        <EnumCombobox
          {...picker}
          multiple
          options={options}
          value={idsValue(value)}
          onChange={(ids) => onChange(ids)}
        />
      );

    case "entity":
    case "entityMulti": {
      const b = binding?.as === "entity" ? binding : undefined;
      const entity = {
        ...picker,
        options: b?.options,
        load: b?.load,
        selectedOptions: b?.selectedOptions,
        emptyLabel: b?.emptyLabel,
        isLoading: b?.isLoading,
      };
      return widget === "entity" ? (
        <EntityCombobox {...entity} value={idValue(value)} onChange={(id) => onChange(id)} />
      ) : (
        <EntityCombobox
          {...entity}
          multiple
          value={idsValue(value)}
          onChange={(ids) => onChange(ids)}
        />
      );
    }

    case "team":
    case "teamMulti": {
      const teams = binding?.as === "team" ? binding.teams : [];
      return widget === "team" ? (
        <TeamCombobox
          {...picker}
          teams={teams}
          value={idValue(value)}
          onChange={(id) => onChange(id)}
        />
      ) : (
        <TeamCombobox
          {...picker}
          multiple
          teams={teams}
          value={idsValue(value)}
          onChange={(ids) => onChange(ids)}
        />
      );
    }

    case "scope":
    case "scopeMulti": {
      const b = binding?.as === "scope" ? binding : undefined;
      return (
        <ScopeField
          allow={b?.allow}
          description={field.description}
          errorMessage={error}
          isRequired={field.required}
          label={label}
          multiple={widget === "scopeMulti"}
          name={field.name}
          value={widget === "scopeMulti" ? idsValue(value) : idValue(value)}
          onBlur={onBlur}
          onChange={(v) => onChange(v)}
        />
      );
    }

    case "file":
      if (binding?.as === "file")
        return (
          <div className="flex flex-col gap-1.5">
            <FileDropzone
              accept={binding.accept}
              description={field.description}
              isRequired={field.required}
              label={label}
              maxSizeBytes={binding.maxSizeBytes}
              purpose={binding.purpose}
              value={(value ?? null) as FileRef | null}
              onBusyChange={onBusyChange}
              onChange={(ref) => {
                onChange(ref);
                onBlur();
              }}
            />
            {error ? (
              <p className="type-small flex items-center gap-1.5 text-danger" role="alert">
                <CircleExclamation aria-hidden className="size-4 shrink-0" />
                {error}
              </p>
            ) : null}
          </div>
        );
    // A file field with no binding has no upload purpose; the package shows the stored ref only.
    // falls through
    default:
      return (
        <FieldControl
          error={error}
          field={{ ...field, label } as AnyField}
          value={(value ?? null) as WebFieldValue}
          onBlur={onBlur}
          onChange={(v) => onChange(v)}
        />
      );
  }
}
