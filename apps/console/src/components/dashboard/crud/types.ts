import type { ScopeNode } from "@academorix/domain";
import type { ReactNode } from "react";

import type { FieldHelpRef } from "../help/registry";
import type { TeamPickerTeam } from "../pickers/team-combobox";

/*
 * The CRUD kit's coded resource contract. Each console page declares its own
 * columns, filters, actions and form fields in code — there is no runtime schema.
 */

/** A table column. `value` feeds sort, search and CSV; `cell` renders it (defaults to `value`). */
export interface ResourceColumn<T> {
  id: string;
  header: string;
  value?: (row: T) => string | number | null | undefined;
  cell?: (row: T) => ReactNode;
  /** Defaults to true for columns with a value. Set `sortable: false` for columns where order is meaningless (actions, avatars). */
  sortable?: boolean;
  align?: "start" | "end";
  width?: number;
  minWidth?: number;
  /** The row header and the card title on small screens. Exactly one column should set it. */
  isPrimary?: boolean;
  /** May a person rename the column in the customizer? Defaults to true. */
  renamable?: boolean;
  /** Can the column be hidden from the Columns menu? Defaults to true (never for the primary). */
  hideable?: boolean;
  defaultHidden?: boolean;
  /** Slot in the stacked card view (below md). Defaults: primary → title, else hidden. */
  card?: "subtitle" | "field" | "status";
  /** Leave the column out of CSV exports (e.g. an avatar). */
  csv?: false;
}

export interface FilterOption {
  id: string;
  label: string;
}

/**
 * A single-choice column filter. With `match` the table filters client-side; with
 * `value` + `onChange` the page owns the value (e.g. a server-side query parameter).
 */
export interface ResourceFilter<T> {
  id: string;
  label: string;
  allLabel: string;
  options: readonly FilterOption[];
  match?: (row: T, value: string) => boolean;
  value?: string;
  onChange?: (value: string) => void;
}

export interface ConfirmSpec {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "default";
  /** Not yet: Confirm is disabled and shows `waitingLabel` (with a spinner) instead of its label. */
  waiting?: boolean;
  waitingLabel?: string;
}

/** A per-row action. An action without a handler is not shown. */
export interface RowAction<T> {
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: "danger";
  onAction: (row: T) => void | Promise<unknown>;
  /** Ask first (destructive actions). */
  confirm?: (row: T) => ConfirmSpec;
  /** Hide the action for rows where this returns false (e.g. a refund on an unpaid invoice). Absent = always shown. */
  isAvailable?: (row: T) => boolean;
}

/** A bulk action on the selection. An action without a handler is not shown. */
export interface BulkAction<T> {
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: "danger";
  onAction: (rows: readonly T[]) => void | Promise<unknown>;
  confirm?: (rows: readonly T[]) => ConfirmSpec;
}

/** Form values are plain JSON-ish scalars; money is integer minor units. */
export type FieldValue = string | number | boolean | readonly string[] | null;
export type FormValues = Record<string, FieldValue>;

interface FieldBase<V extends FormValues> {
  name: keyof V & string;
  label: string;
  description?: string;
  placeholder?: string;
  required?: boolean;
  /** Extra rule; return an error message or null. */
  validate?: (value: FieldValue, values: V) => string | null;
  /** Span both columns of the form grid. */
  wide?: boolean;
  /** Hide (and skip validating) the field for these values — e.g. "Team" only when scope = team. */
  hidden?: (values: V) => boolean;
  /** An ⓘ beside the label with `help.field.<flow>.<field>` — `fieldHelp(…)` from ../help. */
  help?: FieldHelpRef;
  /** Group heading: a field whose `section` differs from the previous field starts a new group. */
  section?: string;
}

export type FormField<V extends FormValues = FormValues> = FieldBase<V> &
  (
    | { kind: "text" | "email" | "phone" | "textarea" | "date" | "datetime" | "switch" }
    | {
        kind: "select" | "multiselect";
        options: readonly FilterOption[];
        /** A team field: renders the TeamPicker (avatar, sport, age group) over these teams. */
        teams?: readonly TeamPickerTeam[];
      }
    | { kind: "number"; min?: number; max?: number }
    /** Entered in major units, stored as integer minor units of `currency`. */
    | { kind: "money"; currency: string }
    /**
     * A node of the tenant's scope tree through `ScopePicker` (value: scope id), or several
     * (`multiple`, value: scope ids). `allow` narrows which nodes may be picked.
     */
    | { kind: "scope"; allow?: (node: ScopeNode) => boolean; multiple?: boolean }
  );
