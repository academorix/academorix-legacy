/*
 * @academorix/forms — one way to declare and validate a form, on every surface.
 *
 *   "@academorix/forms"          platform-agnostic core: defineForm, field kinds, error mapping
 *                                (zod issues + server ApiError.details), the react-hook-form resolver
 *   "@academorix/forms/schemas"  shared schemas: landing (waitlist / demo / DPA), branch, pickup person
 *   "@academorix/forms/web"      HeroUI v3 adapter (React DOM) + react-hook-form bindings
 *   "@academorix/forms/native"   HeroUI Native adapter (React Native) + react-hook-form bindings
 */
export {
  defineForm,
  type DefineFormInput,
  type FormDefinition,
  type FormStepDef,
  type ParseResult,
} from "./core/define-form";
export {
  FORM_ERROR,
  errorsUnder,
  pathToKey,
  serverErrorToFieldErrors,
  zodIssuesToFieldErrors,
  type FieldErrors,
  type ServerErrorLike,
} from "./core/errors";
export {
  rootOf,
  type FieldDef,
  type FieldKind,
  type FieldOption,
  type FormValuesShape,
} from "./core/fields";
export { applyServerErrors, errorAt, formResolver, toRhfErrors } from "./core/resolver";
export { fromMinorUnits, minorUnitsText, parseMinorUnits, toMinorUnits } from "./core/money";
export {
  STORED_FORM_FORMAT,
  describeSubmission,
  formFromStored,
  isVisible,
  localize,
  storedFormDefaults,
  storedFormSchema,
  type StoredField,
  type StoredForm,
  type StoredFormContext,
  type VisibleWhen,
} from "./core/stored-form";
