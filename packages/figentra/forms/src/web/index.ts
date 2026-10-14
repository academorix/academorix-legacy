/*
 * @academorix/forms/web — the HeroUI v3 adapter (React DOM): the console and the landing.
 *
 * Apps get react-hook-form through this entry (one copy, the package's), bound to a form
 * definition by `useZodForm`.
 */
export {
  FieldControl,
  type FieldControlProps,
  type FieldSlotProps,
  type WebFieldSlots,
  type WebFieldValue,
} from "./field-control";
export { FormFields, focusFirstError } from "./form-fields";
export { useZodForm, type UseZodFormOptions } from "../react/use-zod-form";
export { Controller, useController, useFormState, useWatch } from "react-hook-form";
export type { Control, UseFormReturn } from "react-hook-form";
