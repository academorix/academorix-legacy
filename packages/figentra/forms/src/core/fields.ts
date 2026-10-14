/*
 * Coded field definitions. A form is data + components in code — never a runtime schema
 * engine: the field list says how each value is entered, the zod schema says what is valid.
 */

/** Values are plain JSON-ish data; money is integer minor units, a file is a storage ref. */
export type FormValuesShape = Record<string, unknown>;

export interface FieldOption {
  id: string;
  label: string;
  /** A muted second line in the picker. */
  description?: string;
  /** Section header the option sits under (web ComboBox). */
  group?: string;
}

export type FieldKind =
  | "text"
  | "email"
  | "phone"
  | "textarea"
  | "number"
  | "money"
  | "date"
  | "datetime"
  | "select"
  | "multiselect"
  | "switch"
  | "file-ref"
  | "scope";

interface FieldBase<V extends FormValuesShape> {
  name: keyof V & string;
  label: string;
  description?: string;
  placeholder?: string;
  /** Shows the required marker. What is actually required is the schema's decision. */
  required?: boolean;
  /** Span both columns of a two-column grid (web). */
  wide?: boolean;
  /** Hide the field — and drop its errors — for these values. */
  hidden?: (values: V) => boolean;
  /** Keep the label for assistive tech only (a chip row under a switch that explains it). */
  hideLabel?: boolean;
  maxLength?: number;
  autoComplete?: string;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
}

export type FieldDef<V extends FormValuesShape = FormValuesShape> = FieldBase<V> &
  (
    | { kind: "text" | "email" | "phone" | "textarea" | "date" | "datetime" | "switch" }
    | { kind: "select" | "multiselect"; options: readonly FieldOption[] }
    | { kind: "number"; min?: number; max?: number }
    /** Entered in major units, stored as integer minor units of `currency` — never a float. */
    | { kind: "money"; currency: string }
    /**
     * An object-storage reference (never a public URL). The app renders the uploader through
     * the adapter's `fileRef` slot; the default shows the current ref only.
     */
    | { kind: "file-ref"; accept?: readonly string[] }
    /**
     * A scope-tree node id. The app renders its picker through the adapter's `scope` slot
     * (a tenancy switcher, a branch list); `options` is the fallback select.
     */
    | { kind: "scope"; options?: readonly FieldOption[] }
  );

/** The top-level field a (possibly nested) error path belongs to: `guardians.0.email` → `guardians`. */
export const rootOf = (path: string) => path.split(".")[0] ?? path;
