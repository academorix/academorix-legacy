import type { UploadPurpose } from "@academorix/api";
import type { ScopeNode } from "@academorix/domain";
import {
  FORM_ERROR,
  fromMinorUnits,
  rootOf,
  toMinorUnits,
  type FieldDef,
  type FieldErrors,
  type FieldOption,
} from "@academorix/forms";

import type { PickerOption } from "../../dashboard/pickers/types";
import type { TeamPickerTeam } from "../../dashboard/pickers/team-combobox";

/*
 * SchemaForm's pure half (no React, no aliases, so it is tested with node:test): which console
 * part draws a field of the `@academorix/forms` package, how a value goes in and out of that
 * part, how the steps are scored, and how a server answer is split into field errors and the
 * form-level sentence. The renderer (schema-form.tsx) only wires these to HeroUI and the pickers.
 */

/** A field of any form: the package types a field list per form, the renderer reads every one. */
// oxlint-disable-next-line typescript/no-explicit-any -- see above
export type AnyField = FieldDef<any>;

/**
 * Extra, data-only wiring for a field. The package's field kinds are `text`, `email`, `phone`,
 * `textarea`, `number`, `money`, `date`, `datetime`, `select`, `multiselect`, `switch`,
 * `file-ref` and `scope`; it has no kind for a record, a team or a time of day, so the screen
 * says so here, by field name, without touching the form definition.
 */
export type FieldBinding =
  /** A record picker over a `select` / `multiselect` field: a loaded list or an async search. */
  | {
      as: "entity";
      options?: readonly PickerOption[];
      load?: (query: string) => Promise<readonly PickerOption[]>;
      /** Labels for values not yet loaded (an edit form's current value). */
      selectedOptions?: readonly PickerOption[];
      emptyLabel?: string;
      isLoading?: boolean;
    }
  /** The team picker (avatar, sport, age group) over a `select` / `multiselect` field. */
  | { as: "team"; teams: readonly TeamPickerTeam[] }
  /** A time of day ("HH:MM") on a `text` field. */
  | { as: "time" }
  /** The upload field on a `file-ref` field: the purpose is the files service's allow-list. */
  | {
      as: "file";
      purpose: UploadPurpose;
      accept?: readonly string[];
      maxSizeBytes?: number;
    }
  /** Narrow a `scope` field to some nodes, or let it take several. */
  | { as: "scope"; allow?: (node: ScopeNode) => boolean; multiple?: boolean };

export type FieldBindings = Readonly<Record<string, FieldBinding>>;

export type Widget =
  | "text"
  | "email"
  | "phone"
  | "textarea"
  | "number"
  | "money"
  | "switch"
  | "day"
  | "daytime"
  | "clock"
  | "enum"
  | "enumMulti"
  | "entity"
  | "entityMulti"
  | "team"
  | "teamMulti"
  | "scope"
  | "scopeMulti"
  | "file";

/** Which console part draws this field. A binding that does not fit the kind is ignored. */
export function widgetOf(field: Pick<AnyField, "kind">, binding?: FieldBinding): Widget {
  switch (field.kind) {
    case "text":
      return binding?.as === "time" ? "clock" : "text";
    case "email":
    case "phone":
    case "textarea":
    case "number":
    case "money":
    case "switch":
      return field.kind;
    case "date":
      return "day";
    case "datetime":
      return "daytime";
    case "select":
      return binding?.as === "entity" ? "entity" : binding?.as === "team" ? "team" : "enum";
    case "multiselect":
      return binding?.as === "entity"
        ? "entityMulti"
        : binding?.as === "team"
          ? "teamMulti"
          : "enumMulti";
    case "scope":
      return binding?.as === "scope" && binding.multiple ? "scopeMulti" : "scope";
    case "file-ref":
      return "file";
  }
}

/** Widgets that hold several ids, and the ones that need the whole row. */
const MULTI: ReadonlySet<Widget> = new Set(["enumMulti", "entityMulti", "teamMulti", "scopeMulti"]);
export const isMultiWidget = (w: Widget) => MULTI.has(w);

/** Two columns from `sm`; a wide field, a textarea, a list of chips and a day + time take both. */
export function spansFull(field: Pick<AnyField, "wide">, widget: Widget): boolean {
  return (
    Boolean(field.wide) || widget === "textarea" || widget === "daytime" || isMultiWidget(widget)
  );
}

/** An optional field says "(optional)" in words after its label (ui.md 5g.6); a switch has no such word. */
export const isOptional = (field: Pick<AnyField, "required" | "kind">) =>
  !field.required && field.kind !== "switch";

/** The fixed options of a `select`, `multiselect` or `scope` field (empty for the rest). */
export function optionsOf(field: AnyField): readonly FieldOption[] {
  return field.kind === "select" || field.kind === "multiselect" || field.kind === "scope"
    ? (field.options ?? [])
    : [];
}

/** Mistakes in the wiring a developer can fix; shown in development only. */
export function bindingProblems(
  fields: readonly AnyField[],
  bindings: FieldBindings = {},
): string[] {
  const out: string[] = [];
  const byName = new Map(fields.map((f) => [f.name as string, f]));
  for (const [name, b] of Object.entries(bindings)) {
    const f = byName.get(name);
    if (!f) {
      out.push(`binding "${name}" names no field`);
      continue;
    }
    const picks = f.kind === "select" || f.kind === "multiselect";
    if (b.as === "time" && f.kind !== "text") out.push(`"${name}": time needs a text field`);
    if ((b.as === "entity" || b.as === "team") && !picks)
      out.push(`"${name}": ${b.as} needs a select or multiselect field`);
    if (b.as === "scope" && f.kind !== "scope") out.push(`"${name}": scope needs a scope field`);
    if (b.as === "file" && f.kind !== "file-ref")
      out.push(`"${name}": file needs a file-ref field`);
    if (b.as === "entity" && !b.options && !b.load)
      out.push(`"${name}": entity needs options or load`);
  }
  for (const f of fields)
    if (f.kind === "file-ref" && bindings[f.name]?.as !== "file")
      out.push(`"${f.name}": a file-ref field needs a file binding (the upload purpose)`);
  return out;
}

// ---- values in and out of the parts ------------------------------------------------------------

export const textValue = (v: unknown): string => (typeof v === "string" ? v : "");
export const idValue = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
export const idsValue = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/**
 * Money in the field is integer minor units; the number field edits major units. `NaN` is what
 * the HeroUI number field shows as empty.
 */
export function moneyShown(minor: unknown, currency: string): number {
  return typeof minor === "number" && Number.isFinite(minor)
    ? fromMinorUnits(minor, currency)
    : Number.NaN;
}

/** What a person typed → integer minor units (never a float), or null when empty or unusable. */
export function moneyStored(major: number, currency: string): number | null {
  if (!Number.isFinite(major)) return null;
  const minor = toMinorUnits(major, currency);
  return Number.isSafeInteger(minor) ? minor + 0 : null;
}

const DAY = /^(\d{4}-\d{2}-\d{2})/;
const CLOCK = /T(\d{2}:\d{2})/;

/** "2026-11-19T18:30" (seconds and zone ignored) → the day and the clock the two fields edit. */
export function splitDayTime(value: unknown): { day: string; time: string } {
  const s = textValue(value);
  return { day: DAY.exec(s)?.[1] ?? "", time: CLOCK.exec(s)?.[1] ?? "" };
}

/**
 * The two fields back to one stored string. A half-filled pair is kept as typed ("2026-11-19",
 * "T18:30") so nothing the person entered is lost; the schema says what is still missing.
 */
export function joinDayTime(day: string, time: string): string | null {
  if (day && time) return `${day}T${time}`;
  if (day) return day;
  if (time) return `T${time}`;
  return null;
}

// ---- steps ---------------------------------------------------------------------------------------

export type StepStatus = "not-started" | "in-progress" | "completed";

/** One status per step: the current one is in progress, a finished one stays completed. */
export function stepStatuses(
  count: number,
  index: number,
  done: ReadonlySet<number>,
): StepStatus[] {
  return Array.from({ length: count }, (_, i) =>
    i === index ? "in-progress" : done.has(i) ? "completed" : "not-started",
  );
}

interface StepLike {
  id: string;
  fields: readonly string[];
}

/** The step that owns an error path (`guardians.0.email` → the step with `guardians`); -1 if none. */
export function stepIndexOf(steps: readonly StepLike[], path: string): number {
  if (path === FORM_ERROR) return -1;
  const root = rootOf(path);
  return steps.findIndex((s) => s.fields.includes(root));
}

/** The earliest step with an error, or -1 when every error is form-level or the form has no steps. */
export function firstFailingStep(steps: readonly StepLike[], errors: FieldErrors): number {
  const at = Object.keys(errors)
    .map((p) => stepIndexOf(steps, p))
    .filter((i) => i >= 0);
  return at.length ? Math.min(...at) : -1;
}

/** Error paths in the order the fields appear, form-level excluded: the first one gets focus. */
export function errorPathsInOrder(errors: FieldErrors, fieldOrder: readonly string[]): string[] {
  const rank = (p: string) => {
    const i = fieldOrder.indexOf(rootOf(p));
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return Object.keys(errors)
    .filter((p) => p !== FORM_ERROR)
    .sort((a, b) => rank(a) - rank(b));
}

/** The error on a field: its own path, else the first one under it (`guardians.0.email` for `guardians`). */
export function errorOn(errors: FieldErrors, name: string): string | undefined {
  if (name in errors) return errors[name];
  const under = Object.keys(errors).find((p) => p.startsWith(`${name}.`));
  return under === undefined ? undefined : errors[under];
}

// ---- server answers ------------------------------------------------------------------------------

/**
 * `form.serverErrors(err)` folded unknown fields into the form-level message. Split it: the
 * errors on fields (put on the inputs) and whether anything is left for the whole form.
 */
export function splitServerErrors(errors: FieldErrors): {
  fields: Record<string, string>;
  hasForm: boolean;
} {
  const fields: Record<string, string> = {};
  for (const [path, message] of Object.entries(errors))
    if (path !== FORM_ERROR) fields[path] = message;
  return { fields, hasForm: FORM_ERROR in errors };
}

/** An aborted confirm step inside the submit is not a failure: nothing was sent. */
export function wasCancelled(e: unknown): boolean {
  const x = (e ?? {}) as { code?: unknown; statusCode?: unknown };
  return (x.code ?? x.statusCode) === "cancelled";
}
