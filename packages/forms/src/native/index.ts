/*
 * @academorix/forms/native — the HeroUI Native adapter (React Native + Uniwind): the mobile app.
 *
 * Apps get react-hook-form through this entry (one copy, the package's), bound to a form
 * definition by `useZodForm`.
 */
export {
  NativeFieldControl,
  type NativeChipProps,
  type NativeFieldControlProps,
  type NativeFieldSlotProps,
  type NativeFieldSlots,
  type NativeFieldValue,
} from "./field-control";
export { NativeFormField } from "./form-field";
export { useZodForm, type UseZodFormOptions } from "../react/use-zod-form";
export { Controller, useController, useFormState, useWatch } from "react-hook-form";
export type { Control, UseFormReturn } from "react-hook-form";
