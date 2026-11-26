import { Controller, type Control, type FieldValues } from "react-hook-form";

import type { FieldDef } from "../core/fields";
import { errorAt } from "../core/resolver";
import { NativeFieldControl, type NativeFieldSlots, type NativeFieldValue } from "./field-control";

/**
 * One field bound to react-hook-form. Screens lay fields out themselves (a row of two dates,
 * a switch that reveals chips), so this is per field rather than a whole-form grid.
 * `showError` = false keeps a field's message out of the UI (a sheet that shows one
 * form-level message instead).
 */
export function NativeFormField<V extends FieldValues>({
  control,
  field: f,
  slots,
  className,
  showError = true,
}: {
  control: Control<V, any, any>;
  field: FieldDef<any>;
  slots?: NativeFieldSlots;
  className?: string;
  showError?: boolean;
}) {
  return (
    <Controller
      control={control}
      name={f.name as never}
      render={({ field, formState }) => (
        <NativeFieldControl
          className={className}
          error={showError ? errorAt(formState.errors, f.name) : undefined}
          field={f}
          slots={slots}
          value={(field.value ?? null) as NativeFieldValue}
          onBlur={field.onBlur}
          onChange={field.onChange}
        />
      )}
    />
  );
}
