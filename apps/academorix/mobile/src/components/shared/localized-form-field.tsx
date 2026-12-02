import type { FieldDef, FieldOption, FormValuesShape } from "@academorix/forms";
import {
  Controller,
  NativeFieldControl,
  type Control,
  type NativeFieldSlots,
  type NativeFieldValue,
} from "@academorix/forms/native";
import { useMarkFallback } from "@academorix/i18n/native";

import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey, T } from "@/src/types/message.type";
import { validationMessage } from "@/src/functions/validation-messages.function";

/*
 * `@academorix/forms` definitions carry their labels, placeholders, hints and validation sentences
 * in English (the package also serves the web console). This renders a field with the catalog's
 * words instead: copy is looked up by form + field name, option labels by option id, and the error
 * sentence goes through `validationMessage`. Text that is not in the table (option labels the
 * screen already localised, e.g. relationships) is passed through untouched.
 */

type Copy = {
  lbl?: AcademorixMessageKey;
  hint?: AcademorixMessageKey;
  help?: AcademorixMessageKey;
  /** Option id -> catalog key, for the fixed options the form itself defines. */
  options?: Record<string, AcademorixMessageKey>;
};

export type LocalizedForm = "pickup" | "register";

const COPY: Record<LocalizedForm, Record<string, Copy>> = {
  pickup: {
    name: {
      lbl: "mobile.forms.pickup.name.label",
      hint: "mobile.forms.pickup.name.placeholder",
    },
    relationship: { lbl: "mobile.forms.pickup.relationship.label" },
    phone: {
      lbl: "mobile.forms.pickup.phone.label",
      hint: "mobile.forms.pickup.phone.placeholder",
      help: "mobile.forms.pickup.phone.description",
    },
    validFrom: { lbl: "mobile.forms.pickup.validFrom.label" },
    validUntil: {
      lbl: "mobile.forms.pickup.validUntil.label",
      hint: "mobile.forms.pickup.validUntil.placeholder",
    },
    anyDay: {
      lbl: "mobile.forms.pickup.anyDay.label",
      help: "mobile.forms.pickup.anyDay.description",
    },
    days: { lbl: "mobile.forms.pickup.days.label" },
  },
  register: {
    child: {
      lbl: "mobile.forms.register.child.label",
      options: { new: "mobile.forms.register.child.new" },
    },
    firstName: { lbl: "mobile.forms.register.firstName.label" },
    lastName: { lbl: "mobile.forms.register.lastName.label" },
    dateOfBirth: { lbl: "mobile.forms.register.dateOfBirth.label" },
    gender: {
      lbl: "mobile.forms.register.gender.label",
      options: {
        female: "mobile.forms.register.gender.female",
        male: "mobile.forms.register.gender.male",
      },
    },
    sportKey: { lbl: "mobile.forms.register.sportKey.label" },
    teamId: {
      lbl: "mobile.forms.register.teamId.label",
      help: "mobile.forms.register.teamId.description",
      options: { "": "mobile.forms.register.teamId.any" },
    },
    message: {
      lbl: "mobile.forms.register.message.label",
      hint: "mobile.forms.register.message.placeholder",
    },
    marketingConsent: {
      lbl: "mobile.forms.register.marketingConsent.label",
      help: "mobile.forms.register.marketingConsent.description",
    },
  },
};

/** A field definition with its copy in the user's language. */
export function localizeField<V extends FormValuesShape>(
  t: T,
  form: LocalizedForm | undefined,
  f: FieldDef<V>,
): FieldDef<V> {
  const copy = form ? COPY[form][f.name] : undefined;
  if (!copy) return f;
  const out = { ...f } as FieldDef<V> & { options?: readonly FieldOption[] };
  if (copy.lbl) out.label = t(copy.lbl);
  if (copy.hint) out.placeholder = t(copy.hint);
  if (copy.help) out.description = t(copy.help);
  if (copy.options && "options" in f && f.options)
    out.options = f.options.map((o) => {
      const key = copy.options?.[o.id];
      return key ? { ...o, label: t(key) } : o;
    });
  return out;
}

function errorAt(errors: unknown, path: string): string | undefined {
  let node: unknown = errors;
  for (const p of path.split(".")) {
    if (!node || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[p];
  }
  const msg =
    node && typeof node === "object" ? (node as { message?: unknown }).message : undefined;
  return typeof msg === "string" ? msg : undefined;
}

/** `NativeFormField`, with the field copy and the error sentence in the user's language. */
export function LocalizedFormField<
  V extends FormValuesShape,
  F extends FormValuesShape,
  TContext,
  TOutput extends FormValuesShape,
>({
  control,
  field: f,
  form,
  slots,
  className,
  showError = true,
}: {
  control: Control<V, TContext, TOutput>;
  field: FieldDef<F>;
  /** Omitted for an academy-authored form, whose copy is already in the document's languages. */
  form?: LocalizedForm;
  slots?: NativeFieldSlots;
  className?: string;
  showError?: boolean;
}) {
  const { t } = useI18n();
  const mark = useMarkFallback();
  const field = localizeField(t, form, f);
  // ACA-3020: a label or help line in the approved English (a consent text, legal-fallback.keys) is
  // drawn marked with its language, driven by the key; accessible names keep the plain string.
  const copy = form ? COPY[form][f.name] : undefined;
  const text = (s: string, part: "label" | "description") => {
    const key = part === "label" ? copy?.lbl : copy?.help;
    return key ? mark(key, s) : s;
  };
  return (
    <Controller
      control={control}
      name={f.name as never}
      render={({ field: rhf, formState }) => (
        <NativeFieldControl
          className={className}
          error={
            showError
              ? (validationMessage(t, errorAt(formState.errors, f.name)) ?? undefined)
              : undefined
          }
          // The control only renders the field; its value-typed callbacks stay with the form.
          field={field as FieldDef}
          slots={{ ...slots, text }}
          value={(rhf.value ?? null) as NativeFieldValue}
          onBlur={rhf.onBlur}
          onChange={rhf.onChange}
        />
      )}
    />
  );
}
