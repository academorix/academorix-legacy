/*
 * Sheet editor types (the pure half; the component that draws it is a later piece). A sheet is a
 * grid of the same few fields over many records — prices, counts, results, kit sizes — edited
 * together and saved as ONE batch. Cell kinds: text, number, money (integer minor units), date,
 * picker, switch; read only and masked cells are shown, never edited.
 */

/**
 * The most rows a sheet holds: the list's sheet limit (SHEET-SCAN-2026-11-16.md), the same as one
 * bulk athlete update. A list with more records is filtered or paged first; rows over the limit are
 * refused and counted, never silently dropped.
 */
export const MAX_SHEET_ROWS = 200;

export type SheetCellKind =
  | "text"
  | "number"
  | "money"
  | "date"
  | "picker"
  | "switch"
  | "readonly"
  | "masked";

/** Text and picker ids are strings, number a number, money integer minor units, date `YYYY-MM-DD`, switch a boolean. */
export type SheetValue = string | number | boolean | null;

export interface SheetRow {
  id: string;
  /** The record's version, sent back with its patch so a stale row answers `aborted` (reload). */
  version?: number;
  values: Readonly<Record<string, SheetValue>>;
  /** The server said this whole row cannot be edited (a locked record). */
  locked?: boolean;
}

export interface SheetColumn {
  id: string;
  kind: SheetCellKind;
  /** The column's name, already translated. */
  label: string;
  required?: boolean;
  /** Picker choices; `label` is what the person sees and may paste. */
  options?: readonly { id: string; label: string }[];
  /** Number bounds. */
  min?: number;
  max?: number;
  /** Number: whole numbers only. */
  integer?: boolean;
  /** Money: digits after the point (the academy currency's minor-unit exponent); 2 when absent. */
  decimals?: number;
  /**
   * Switch: the active language's yes and no words, already translated. They are what the cell
   * shows and copies, and what a paste may say in addition to the English words and 1 / 0; a grid
   * supplies them from the catalogue, so an Arabic or Russian page never shows "true" or "false".
   */
  switchWords?: { yes: string; no: string };
  /** The server's answer per row (a field a record cannot take); true makes the cell read only. */
  locked?(row: SheetRow): boolean;
  /** A rule beyond the kind's own; answers the message to show, or null when the value is fine. */
  validate?(value: SheetValue, row: SheetRow): string | null;
}

export interface SheetCell {
  row: number;
  col: number;
}

/** An inclusive rectangle of cells, `r0 <= r1` and `c0 <= c1`. */
export interface SheetRange {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

export type ProblemCode =
  | "number"
  | "integer"
  | "min"
  | "max"
  | "money"
  | "date"
  | "option"
  | "switch"
  | "required"
  | "custom";

export interface SheetProblem {
  code: ProblemCode;
  /** Only for `custom`: the column's own message. */
  message?: string;
}

export type Edits = Readonly<Record<string, Readonly<Record<string, SheetValue>>>>;
export type Invalid = Readonly<
  Record<string, Readonly<Record<string, { text: string; code: ProblemCode }>>>
>;

/** What undo restores: the changed values and the texts that did not parse. */
export interface SheetSnapshot {
  edits: Edits;
  invalid: Invalid;
}

export interface SheetState extends SheetSnapshot {
  columns: readonly SheetColumn[];
  rows: readonly SheetRow[];
  undo: readonly SheetSnapshot[];
  redo: readonly SheetSnapshot[];
}
