import type { ScopeNode } from "@academorix/domain";
import type { ConfirmSpec } from "@academorix/web-ui/overlays";
import type { ReactNode } from "react";

import type { ActionCost, ActionState } from "@/components/platform/actions/model.action";
import type { CommandShortcut } from "@/components/platform/command-center/registry";

import type { FieldHelpRef } from "../help/registry";
import type { FreeCost } from "./list-layouts";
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
  /**
   * What a CSV export writes, when it differs from `value` (which also sorts): an amount sorts by
   * its integer minor units but is written formatted, never as raw minor units (CN-20b).
   */
  csvValue?: (row: T) => string;
  /**
   * The group a row falls in when the list is grouped by this column (R1-12): a short, plain
   * label ("Active", "U10 Boys"). Absent = the list cannot be grouped by this column.
   */
  group?: (row: T) => string;
  /**
   * The day this column holds, as `YYYY-MM-DD` or a date-time (R1-34): the list can then be drawn
   * as a calendar on it. Absent, a column whose value is a day on every row is found by itself.
   */
  date?: (row: T) => string | null | undefined;
  /** Editable in place (R1-34): Enter or double-click opens it, Esc cancels, Undo in the toast. */
  edit?: InPlaceEdit<T>;
}

/**
 * A column a person may change right in the list. Only fields that cost nothing or can be put
 * back (`free`, `reversible`): anything that reaches people or money is an action, not an edit.
 * `save` goes through the list's own update hook; `undo` puts the old value back.
 */
export interface InPlaceEdit<T> {
  cost: FreeCost;
  /**
   * How the value is changed (board ListRows): typed (`text`, the default), picked on a short
   * scale (`scale`: a coach rating, 1 to 5) or picked from named colours (`colour`: a bib). A scale
   * or colour pick saves at once; Esc puts it back.
   */
  kind?: InPlaceKind;
  /** `scale`: the lowest and highest step, whole numbers (default 1 to 5, at most 10 steps). */
  scale?: { min: number; max: number };
  /**
   * `colour`: the choices. Each has its name, shown beside the swatch and read out, so the colour
   * is never the only signal. `swatch` is the CSS colour of the thing itself (a bib), not a theme
   * colour; `id` is what `save` receives.
   */
  colours?: readonly InPlaceColour[];
  /** The text the editor opens with (for `scale` the step as text, for `colour` the colour's id). */
  value: (row: T) => string;
  /** Accessible name of the editor ("Name of Adam Saleh"). */
  label: (row: T) => string;
  validate?: (draft: string) => string | null;
  maxLength?: number;
  save: (row: T, value: string) => Promise<unknown>;
  /** `saved` is what `save` resolved to (e.g. the record with its new version). */
  undo: (row: T, previous: string, saved: unknown) => Promise<unknown>;
  /** Already translated: "Name changed to Adam Saleh" for the toast. */
  done?: (value: string) => string;
}

/** How an in-place cell is changed: typed, picked on a scale, or picked from named colours. */
export type InPlaceKind = "text" | "scale" | "colour";

/** One colour an in-place `colour` cell offers (a bib colour). */
export interface InPlaceColour {
  id: string;
  /** Already translated: "Red". */
  label: string;
  /** A CSS colour for the swatch. */
  swatch: string;
}

/** A board: columns from the values of one field, cards of a title and two facts. */
export interface BoardLayout<T> {
  /** The id of the column (field) the board groups by. */
  groupBy: string;
  columns: readonly {
    id: string;
    label: string;
    tone?: "default" | "success" | "warning" | "danger";
  }[];
  columnOf: (row: T) => string;
  title: (row: T) => ReactNode;
  /** Plain text of the title (the card's accessible name). */
  textValue: (row: T) => string;
  facts: readonly [(row: T) => ReactNode, (row: T) => ReactNode];
  /**
   * Moving a card between columns. Absent, or any cost beyond `free` / `reversible`: the board is
   * read-only. `run` is the list's own action through the action runner.
   */
  move?: {
    cost: FreeCost;
    canMove: (row: T, to: string) => string | null;
    run: (row: T, to: string) => Promise<unknown> | void;
  };
}

/** A calendar: each row sits on one day of a date field. */
export interface CalendarLayout<T> {
  /** The id of the column (field) holding the date. */
  dateField: string;
  /** `YYYY-MM-DD` (or a date-time); null = no date. */
  dateOf: (row: T) => string | null | undefined;
  title: (row: T) => string;
}

/** What a list says about its layouts. Table is always offered; Cards unless `cards: false`. */
export interface ListLayouts<T> {
  cards?: boolean;
  board?: BoardLayout<T>;
  calendar?: CalendarLayout<T>;
}

/** One figure in a list's footer, over the rows the list shows (or the selected ones). */
export interface ListTotal {
  id: string;
  label: string;
  /** Already formatted: money through `formatMoney`, counts through `format.number`. */
  value: ReactNode;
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

export type { ConfirmSpec };

/**
 * What the action system (R1-11) adds to a row or bulk action: what it costs, why it cannot run
 * now, where it is in its six states. Absent on a hand-placed action, which then behaves as it
 * always did (`confirm` asks first, nothing else changes).
 */
export interface ActionExtras {
  cost?: ActionCost;
  /** Not now: the reason. The action shows disabled and says why in a tooltip. */
  notNow?: string | null;
  state?: ActionState;
  /** Shown in menus and tooltips, never on the button. */
  shortcut?: CommandShortcut;
  /** A row action that asks to be one of the two quick icons on hover (needs an icon; never a danger action). */
  quick?: boolean;
  /** Reaches people: the button turns into its own confirmation with these words. */
  inPlace?: { armedLabel: string; announce: string };
}

/** A per-row action. An action without a handler is not shown. */
export interface RowAction<T> extends ActionExtras {
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: "danger";
  onAction: (row: T) => void | Promise<unknown>;
  /** Ask first (destructive actions). */
  confirm?: (row: T) => ConfirmSpec;
  /** Hide the action for rows where this returns false (e.g. a refund on an unpaid invoice). Absent = always shown. */
  isAvailable?: (row: T) => boolean;
  /**
   * Also offer it on the bulk bar (12.35b): the list runs it over the selected rows one at a time,
   * skips rows `isAvailable` leaves out and shows one summary toast. Only for an action that writes
   * directly (not one that opens a sheet for one row). `label` replaces the row wording on the bar.
   * `confirm` asks first for this selection only when it answers a spec (e.g. a count of plans a
   * toggle would switch off); it replaces the generic count confirm. Never for money or
   * safeguarding actions: those stay single-row (ACA-1221). `write` is the bare per-row write the
   * bar runs (it throws on a refusal and toasts nothing) when `onAction` toasts for one row.
   */
  bulk?:
    | boolean
    | {
        label?: string;
        confirm?: (rows: readonly T[]) => ConfirmSpec | undefined;
        write?: (row: T) => Promise<unknown>;
      };
}

/** How a bulk action was pressed: from a button (can confirm in place) or a menu item, and what to do once it ran. */
export interface BulkActionCall {
  anchor?: "button" | "menu";
  /** The in-place confirmation was already given. */
  confirmed?: boolean;
  /** Called after the action ran (the bar clears the selection). */
  done?: () => void;
}

/** A bulk action on the selection. An action without a handler is not shown. */
export interface BulkAction<T> extends ActionExtras {
  id: string;
  label: string;
  icon?: ReactNode;
  tone?: "danger";
  onAction: (rows: readonly T[], call?: BulkActionCall) => void | Promise<unknown>;
  /** Ask first; answering `undefined` for a selection runs it without asking. */
  confirm?: (rows: readonly T[]) => ConfirmSpec | undefined;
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
