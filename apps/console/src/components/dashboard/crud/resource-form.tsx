import type { FieldDef } from "@academorix/forms";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { FieldControl } from "@academorix/forms/web";
import { useEffect, useMemo, useState } from "react";

import { mapFieldErrors, takeFieldErrors } from "@/components/platform/errors";
import { useT } from "@/lib/i18n";
import { WithFieldHelp } from "../help/field-help";
import { availableIn, type ModuleId } from "../nav";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "../drawer";
import { EnumCombobox, TeamCombobox } from "../pickers";
import { ScopeField } from "../tenancy/scope-picker";
import type { FieldValue, FormField, FormValues } from "./types";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()-]{7,}$/;

const isEmpty = (v: FieldValue) => v === null || v === "" || (Array.isArray(v) && v.length === 0);

type T = Translate<AcademorixMessageKey>;

/** The first problem with a field, in the viewer's language; `t` is optional for non-React callers. */
export function validateField<V extends FormValues>(
  f: FormField<V>,
  values: V,
  t?: T,
): string | null {
  if (f.hidden?.(values)) return null;
  const say = (
    key: AcademorixMessageKey,
    fallback: string,
    params?: Record<string, string | number>,
  ) => (t ? t(key, params as never) : fallback);
  const v = values[f.name] ?? null;
  if (f.required && f.kind !== "switch" && isEmpty(v))
    return say("console.form.enterValue", `Enter a value for ${f.label}.`, { field: f.label });
  if (!isEmpty(v)) {
    if (f.kind === "email" && !EMAIL.test(String(v)))
      return say(
        "console.form.invalidEmail",
        "Enter a valid email address, like name@example.com.",
      );
    if (f.kind === "phone" && !PHONE.test(String(v)))
      return say("console.form.invalidPhone", "Enter a phone number with its country code.");
    if (f.kind === "number" && typeof v === "number") {
      if (f.min !== undefined && v < f.min)
        return say("console.form.min", `Must be at least ${f.min}.`, { min: f.min });
      if (f.max !== undefined && v > f.max)
        return say("console.form.max", `Must be at most ${f.max}.`, { max: f.max });
    }
    if (f.kind === "money" && typeof v === "number" && v < 0)
      return say("console.form.negativeAmount", "An amount can't be negative. Enter 0 or more.");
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
  submitLabel,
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
  // The backend's answer for fields the client rules passed; cleared per field on edit.
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const t = useT();

  useEffect(() => {
    if (isOpen) {
      setServerErrors({});
      setValues(initialValues);
      setTouched(new Set());
      setSubmitted(false);
    }
  }, [isOpen, initialValues]);

  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    for (const f of fields) {
      const msg = validateField(f, values, t);
      if (msg) e[f.name] = msg;
    }
    return e;
  }, [fields, values, t]);

  const dirty = fields.some(
    (f) => !sameValue(values[f.name] ?? null, initialValues[f.name] ?? null),
  );

  const set = (name: string, v: FieldValue) => {
    setValues((s) => ({ ...s, [name]: v }));
    setServerErrors(({ [name]: _gone, ...rest }) => rest);
  };
  const blur = (name: string) => setTouched((s) => new Set(s).add(name));
  const errorOf = (name: string) =>
    serverErrors[name] ?? (submitted || touched.has(name) ? errors[name] : undefined);

  const focusField = (name: string) =>
    document
      .querySelector<HTMLElement>(
        `[data-field="${name}"] input, [data-field="${name}"] textarea, [data-field="${name}"] button`,
      )
      ?.focus();

  const submit = async () => {
    setSubmitted(true);
    const first = fields.find((f) => errors[f.name]);
    if (first) {
      focusField(first.name);
      return;
    }
    if (!onSubmit) return;
    setBusy(true);
    try {
      if (await onSubmit(values)) onOpenChange(false);
      else {
        // The write failed and was toasted; mark the fields the backend named.
        const { mapped } = mapFieldErrors(
          takeFieldErrors(),
          fields.map((f) => f.name),
        );
        setServerErrors(mapped);
        const name = Object.keys(mapped)[0];
        if (name) focusField(name);
      }
    } finally {
      setBusy(false);
    }
  };

  const formId = `form-${title.replace(/\W+/g, "-").toLowerCase()}`;

  return (
    <OverlaySheet
      ariaLabel={title}
      isOpen={isOpen}
      size="md"
      onOpenChange={(o) => !o && onOpenChange(false)}
    >
      <ResourceDrawer
        primary={
          onSubmit
            ? { label: submitLabel ?? t("console.form.save"), form: formId, isPending: busy }
            : { label: submitLabel ?? t("console.form.save"), module }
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
        <OverlayForm
          className="grid grid-cols-1 gap-4 sm:grid-cols-2"
          id={formId}
          isDirty={dirty}
          onSubmit={() => void submit()}
        >
          {fields.map((f) => (
            <div
              key={f.name}
              className={
                f.wide ||
                f.kind === "textarea" ||
                f.kind === "multiselect" ||
                (f.kind === "scope" && f.multiple)
                  ? "sm:col-span-2"
                  : undefined
              }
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

/**
 * One coded field. Rendering lives in `@academorix/forms/web` (HeroUI v3) so the console,
 * the landing and every create flow share one set of controls; the console supplies its
 * scope-tree picker through the adapter's `scope` slot.
 */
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
  return (
    <WithFieldHelp help={f.help} label={f.label}>
      <FieldControl
        error={error}
        field={f as unknown as FieldDef<any>}
        slots={{
          // Every select / multiselect is a picker (pickers/): select-style trigger, search in the popover for long lists, sections, chips.
          select: ({ options }) =>
            f.kind === "select" && f.teams ? (
              <TeamCombobox
                description={f.description}
                errorMessage={error}
                isRequired={f.required}
                label={f.label}
                name={f.name}
                placeholder={f.placeholder}
                teams={f.teams}
                value={typeof value === "string" ? value : null}
                onBlur={onBlur}
                onChange={(v) => onChange(v as FieldValue)}
              />
            ) : (
              <EnumCombobox
                description={f.description}
                errorMessage={error}
                isRequired={f.required}
                label={f.label}
                name={f.name}
                options={options}
                placeholder={f.placeholder}
                value={typeof value === "string" ? value : null}
                onBlur={onBlur}
                onChange={(v) => onChange(v as FieldValue)}
              />
            ),
          multiselect: ({ options }) =>
            f.kind === "multiselect" && f.teams ? (
              <TeamCombobox
                description={f.description}
                errorMessage={error}
                isRequired={f.required}
                label={f.label}
                multiple
                name={f.name}
                placeholder={f.placeholder}
                teams={f.teams}
                value={Array.isArray(value) ? (value as readonly string[]) : []}
                onBlur={onBlur}
                onChange={(v) => onChange(v as FieldValue)}
              />
            ) : (
              <EnumCombobox
                description={f.description}
                errorMessage={error}
                isRequired={f.required}
                label={f.label}
                multiple
                name={f.name}
                options={options}
                placeholder={f.placeholder}
                value={Array.isArray(value) ? (value as readonly string[]) : []}
                onBlur={onBlur}
                onChange={(v) => onChange(v as FieldValue)}
              />
            ),
          scope: () =>
            f.kind === "scope" ? (
              <ScopeField
                allow={f.allow}
                description={f.description}
                errorMessage={error}
                isRequired={f.required}
                label={f.label}
                multiple={f.multiple}
                name={f.name}
                value={value as string | readonly string[] | null}
                onBlur={onBlur}
                onChange={onChange}
              />
            ) : null,
        }}
        value={value}
        onBlur={onBlur}
        onChange={(v) => onChange(v as FieldValue)}
      />
    </WithFieldHelp>
  );
}
