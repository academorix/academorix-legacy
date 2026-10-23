import type { CustomAttributeField } from "@academorix/api";
import {
  customAttributeLabel,
  type AttributeValues,
  type CustomAttributeValue,
} from "@academorix/domain";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import type { FieldValue, FormField, FormValues } from "../crud/types";
import { formatDate } from "../format";

/*
 * The academy's custom fields on an enrollment form (row 2.52b). A field's form name is
 * `cf.<key>`, so it never clashes with the flow's own values; the server re-validates every
 * answer against structure's definitions.
 */

type T = Translate<AcademorixMessageKey>;

export const fieldName = (key: string) => `cf.${key}`;

/** The form fields for `defs` (live fields for the enrollment's sport). */
export function customFormFields(
  defs: readonly CustomAttributeField[],
  locale: string,
  t: T,
  section?: string,
): FormField<FormValues>[] {
  return defs.map((d): FormField<FormValues> => {
    const base = {
      name: fieldName(d.key),
      label: customAttributeLabel(d.label, locale),
      required: d.validation.required ?? false,
      section,
    };
    switch (d.type) {
      case "number":
        return { ...base, kind: "number", min: d.validation.min, max: d.validation.max };
      case "select":
        return {
          ...base,
          kind: "select",
          options: (d.validation.options ?? []).map((o) => ({ id: o, label: o })),
        };
      case "boolean":
        // A switch is always answered; "required" means nothing more for it.
        return { ...base, required: false, kind: "switch" };
      case "date":
        return { ...base, kind: "date" };
      case "text": {
        const max = d.validation.maxLength;
        return {
          ...base,
          kind: "text",
          validate: (v) =>
            max !== undefined && typeof v === "string" && v.length > max
              ? t("console.athletes.enrollments.fieldTooLong", { max })
              : null,
        };
      }
    }
  });
}

/** Form values for `defs` from an enrollment's stored `attributes`. */
export function initialCustomValues(
  defs: readonly CustomAttributeField[],
  stored: AttributeValues,
): Record<string, FieldValue> {
  return Object.fromEntries(
    defs.map((d) => {
      const v = stored[d.key];
      return [fieldName(d.key), d.type === "boolean" ? v === true : (v ?? null)];
    }),
  );
}

/** The `customAttributes` payload from the form values; unanswered fields are left out. */
export function customValuesFrom(
  defs: readonly CustomAttributeField[],
  values: Readonly<Record<string, unknown>>,
): Record<string, CustomAttributeValue> {
  const out: Record<string, CustomAttributeValue> = {};
  for (const d of defs) {
    const v = values[fieldName(d.key)];
    if (typeof v === "boolean" || typeof v === "number") out[d.key] = v;
    else if (typeof v === "string" && v.trim() !== "") out[d.key] = v.trim();
  }
  return out;
}

/** "Kit size: M" lines for the stored answers (archived fields included, so history reads). */
export function customValueLines(
  defs: readonly CustomAttributeField[],
  stored: AttributeValues,
  locale: string,
  t: T,
): { key: string; label: string; value: string }[] {
  return defs.flatMap((d) => {
    const v = stored[d.key];
    if (v === undefined || v === "") return [];
    const value =
      typeof v === "boolean"
        ? t(v ? "console.athletes.enrollments.yes" : "console.athletes.enrollments.no")
        : d.type === "date" && typeof v === "string"
          ? formatDate(v)
          : String(v);
    return [{ key: d.key, label: customAttributeLabel(d.label, locale), value }];
  });
}
