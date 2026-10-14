import { Controller, useWatch, type Control, type FieldValues } from "react-hook-form";

import type { FieldDef } from "../core/fields";
import { errorAt } from "../core/resolver";
import { FieldControl, type WebFieldSlots, type WebFieldValue } from "./field-control";

/**
 * A react-hook-form bound grid of fields (two columns from `sm`; `wide`, textarea and
 * multiselect span both). Each field sits in `[data-field=<name>]`, so `focusFirstError`
 * can move focus to the first one that needs attention. Hidden fields are skipped.
 */
export function FormFields<V extends FieldValues>({
  control,
  fields,
  slots,
  className = "grid grid-cols-1 gap-4 sm:grid-cols-2",
}: {
  control: Control<V, any, any>;
  fields: readonly FieldDef<any>[];
  slots?: WebFieldSlots;
  className?: string;
}) {
  const values = useWatch({ control }) as V;
  return (
    <div className={className}>
      {fields
        .filter((f) => !f.hidden?.(values))
        .map((f) => (
          <div
            key={f.name}
            className={
              f.wide || f.kind === "textarea" || f.kind === "multiselect"
                ? "sm:col-span-2"
                : undefined
            }
            data-field={f.name}
          >
            <Controller
              control={control}
              name={f.name as never}
              render={({ field, formState }) => (
                <FieldControl
                  error={errorAt(formState.errors, f.name)}
                  field={f}
                  slots={slots}
                  value={(field.value ?? null) as WebFieldValue}
                  onBlur={field.onBlur}
                  onChange={field.onChange}
                />
              )}
            />
          </div>
        ))}
    </div>
  );
}

/** Focus the first field in `root` whose path has an error (use after a failed submit). */
export function focusFirstError(root: ParentNode, paths: readonly string[]) {
  for (const p of paths) {
    const name = p.split(".")[0];
    const el = root.querySelector<HTMLElement>(
      `[data-field="${name}"] input, [data-field="${name}"] textarea, [data-field="${name}"] button`,
    );
    if (el) {
      el.focus();
      return;
    }
  }
}
