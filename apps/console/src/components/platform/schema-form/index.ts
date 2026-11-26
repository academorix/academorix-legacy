/*
 * SchemaForm: render a `defineForm` definition (`@academorix/forms`) with the console's own parts.
 * Not yet re-exported from `@/components/platform` (see the wiring note); import from here.
 */
export { SchemaField } from "./schema-field";
export {
  SchemaForm,
  type SchemaFormOutput,
  type SchemaFormProps,
  type SchemaFormState,
} from "./schema-form";
export type { FieldBinding, FieldBindings } from "./schema-form-model";
