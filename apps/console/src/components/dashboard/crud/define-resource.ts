import type { FieldDef, FormDefinition } from "@academorix/forms";

import type { ResourceTableProps } from "./resource-table";
import type { FieldValue, FormField, FormValues, ResourceColumn, ResourceFilter } from "./types";
import type { ResourceHandlers, ResourceOptions } from "./use-resource";

/*
 * `defineResource` (plan F19): one typed declaration of a console list, fed by the action
 * catalogue (docs/api/actions.json: a row's `key`, `resource`, `permission`) and by a form
 * definition from `@academorix/forms` (a zod schema plus its coded field list).
 *
 *   columns   the table's columns, `value` read from the row by id unless given
 *   filters   single-choice filters, `match` read from the row by field unless given
 *   fields    the form's fields, from the form definition, in the shape `ResourceForm` takes;
 *             each field's rule is the schema's own, so there is one source of truth
 *   hooks     the list and write hooks, named; `hooksFrom(api)` finds them in the hooks module
 *   options   what `useResource` takes, with a write handler left out when the catalogue has no
 *             row for it or the person does not hold the row's permission
 *
 * Pure: no React and no runtime import from the kit, so a node:test file runs it. Used by no
 * page yet; the console session picks it up. Server-side authorisation is unchanged: the gate
 * here only hides a control, the API still refuses.
 */

/** The part of a `docs/api/actions.json` row a resource reads. */
export interface CatalogueRow {
  key: string;
  /** The catalogue's resource name (`athletes`); null for an action that belongs to none. */
  resource: string | null;
  /** Permissions the handler requires; empty when the server decides some other way. */
  permission: readonly string[];
  /** True for a write. Left out, the row is read as the kind its slot below says. */
  write?: boolean;
}

/** The catalogue rows of one resource, by what they do. */
export interface ResourceCatalogue {
  list: CatalogueRow;
  create?: CatalogueRow;
  update?: CatalogueRow;
  remove?: CatalogueRow;
}

type Slot = "list" | "create" | "update" | "remove";
const SLOTS: readonly Slot[] = ["list", "create", "update", "remove"];

type Scalar = string | number | null;

/** A column as a page declares it: `ResourceColumn` with `value` optional. */
export interface ColumnSpec<T> extends Omit<ResourceColumn<T>, "value"> {
  /** The row's field when it is not the column id. Read as a scalar (string, number, boolean). */
  field?: keyof T & string;
  value?: ResourceColumn<T>["value"];
}

/** A filter as a page declares it: `ResourceFilter` with `match` optional. */
export interface FilterSpec<T> extends ResourceFilter<T> {
  /** The row's field compared to the chosen option when it is not the filter id. */
  field?: keyof T & string;
}

/** Names of hooks exported by the hooks module `M` (`@academorix/api/react`). */
export interface ResourceHookNames<M> {
  list: keyof M & string;
  create?: keyof M & string;
  update?: keyof M & string;
  remove?: keyof M & string;
}

/** What `hooksFrom` finds. A slot with no name is absent. */
export type ResolvedHooks<M> = { list: M[keyof M] } & Partial<
  Record<Exclude<Slot, "list">, M[keyof M]>
>;

/** The form definition a resource accepts, for any schema and context. */
export type AnyFormDefinition = FormDefinition<FormDefinition["schema"], never>;

/** The context a form definition's fields are built from (`void` for none). */
export type FormContextOf<D> =
  D extends FormDefinition<FormDefinition["schema"], infer C> ? C : void;

/** The resource declaration. */
export interface ResourceSpec<
  T extends object,
  D extends AnyFormDefinition | undefined = undefined,
  M = Record<string, unknown>,
> {
  /** The catalogue's resource name; every catalogue row below must carry it. */
  resource: string;
  /** "athlete" / "athletes", as `useResource` takes them. */
  noun: string;
  plural: string;
  catalogue: ResourceCatalogue;
  columns: readonly ColumnSpec<T>[];
  filters?: readonly FilterSpec<T>[];
  /** The zod schema and field list of the create and edit form. */
  form?: D;
  hooks: ResourceHookNames<M>;
}

export interface ResourceDefinition<
  T extends object,
  D extends AnyFormDefinition | undefined = undefined,
  M = Record<string, unknown>,
> {
  readonly resource: string;
  readonly noun: string;
  readonly plural: string;
  readonly form: D | undefined;
  readonly hooks: ResourceHookNames<M>;
  /** Permissions per slot, from the catalogue rows. A slot without a row is absent. */
  readonly permissions: Readonly<Partial<Record<Slot, readonly string[]>>>;
  readonly columns: readonly ResourceColumn<T>[];
  readonly filters: readonly ResourceFilter<T>[];
  /** Props `ResourceTable` takes from the definition; the page adds `resource`, `getRowId`, `ariaLabel`. */
  tableProps(): Pick<ResourceTableProps<T>, "columns" | "filters" | "csvFilename" | "tableId">;
  /** The form's fields for `ResourceForm` (empty without a form). */
  fields(ctx: FormContextOf<D>): readonly FormField[];
  /** The hooks named in the spec, looked up in the hooks module; throws on a name it lacks. */
  hooksFrom(module: M): ResolvedHooks<M>;
  /** The options for `useResource`, with the write handlers the catalogue and `holds` allow. */
  options(
    handlers: ResourceHandlers<T, FormValues>,
    holds?: (permission: string) => boolean,
  ): ResourceOptions<T, FormValues>;
}

/** A row's field as the column or filter reads it: strings and numbers as they are, booleans as text. */
export function scalarOf(value: unknown): Scalar {
  if (typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "boolean") return String(value);
  return null;
}

/** A form definition's field as `ResourceForm` takes it; null for a kind the kit does not render. */
export function toFormField(
  def: FieldDef,
  rule: (name: string, values: FormValues) => string | null,
): FormField | null {
  if (def.kind === "file-ref") return null;
  const base = {
    name: def.name,
    label: def.label,
    ...(def.description !== undefined ? { description: def.description } : {}),
    ...(def.placeholder !== undefined ? { placeholder: def.placeholder } : {}),
    ...(def.required !== undefined ? { required: def.required } : {}),
    ...(def.wide !== undefined ? { wide: def.wide } : {}),
    ...(def.hidden ? { hidden: def.hidden as unknown as (values: FormValues) => boolean } : {}),
    validate: (_value: FieldValue, values: FormValues) => rule(def.name, values),
  };
  switch (def.kind) {
    case "select":
    case "multiselect":
      return { ...base, kind: def.kind, options: def.options };
    case "number":
      return {
        ...base,
        kind: "number",
        ...(def.min !== undefined ? { min: def.min } : {}),
        ...(def.max !== undefined ? { max: def.max } : {}),
      };
    case "money":
      return { ...base, kind: "money", currency: def.currency };
    case "scope":
      return { ...base, kind: "scope" };
    default:
      return { ...base, kind: def.kind };
  }
}

function checkCatalogue(spec: { resource: string; catalogue: ResourceCatalogue }): void {
  const { resource, catalogue } = spec;
  for (const slot of SLOTS) {
    const row = catalogue[slot];
    if (!row) continue;
    if (row.resource !== resource)
      throw new Error(
        `defineResource(${resource}): ${slot} row ${row.key} belongs to ${row.resource ?? "no resource"}.`,
      );
    if (slot === "list" && row.write === true)
      throw new Error(`defineResource(${resource}): the list row ${row.key} is a write.`);
    if (slot !== "list" && row.write === false)
      throw new Error(`defineResource(${resource}): the ${slot} row ${row.key} is a read.`);
  }
}

function checkUnique(resource: string, what: string, ids: readonly string[]): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new Error(`defineResource(${resource}): two ${what} are called ${id}.`);
    seen.add(id);
  }
}

/** Declare a console resource. Throws at declaration when the catalogue rows or columns contradict it. */
export function defineResource<
  T extends object,
  D extends AnyFormDefinition | undefined = undefined,
  M = Record<string, unknown>,
>(spec: ResourceSpec<T, D, M>): ResourceDefinition<T, D, M> {
  checkCatalogue(spec);
  checkUnique(
    spec.resource,
    "columns",
    spec.columns.map((c) => c.id),
  );
  checkUnique(
    spec.resource,
    "filters",
    (spec.filters ?? []).map((f) => f.id),
  );
  const writes = SLOTS.filter((s) => s !== "list" && spec.catalogue[s]);
  if (writes.length && !spec.form)
    throw new Error(`defineResource(${spec.resource}): ${writes.join(", ")} need a form.`);
  for (const slot of SLOTS)
    if (spec.hooks[slot] && !spec.catalogue[slot])
      throw new Error(`defineResource(${spec.resource}): hook ${slot} has no catalogue row.`);
  const primaries = spec.columns.filter((c) => c.isPrimary).length;
  if (primaries > 1)
    throw new Error(`defineResource(${spec.resource}): more than one primary column.`);

  const columns: readonly ResourceColumn<T>[] = spec.columns.map(
    ({ field, value, ...column }, i) => ({
      ...column,
      // The first column is the primary one when the page does not say.
      ...(primaries === 0 && i === 0 ? { isPrimary: true } : {}),
      value: value ?? ((row: T) => scalarOf((row as Record<string, unknown>)[field ?? column.id])),
    }),
  );
  const filters: readonly ResourceFilter<T>[] = (spec.filters ?? []).map(
    ({ field, match, ...filter }) => ({
      ...filter,
      match:
        match ??
        ((row: T, chosen: string) =>
          String(scalarOf((row as Record<string, unknown>)[field ?? filter.id])) === chosen),
    }),
  );

  const permissions: Partial<Record<Slot, readonly string[]>> = {};
  for (const slot of SLOTS) {
    const row = spec.catalogue[slot];
    if (row) permissions[slot] = [...row.permission];
  }

  const form = spec.form as AnyFormDefinition | undefined;
  const hookNames = spec.hooks as unknown as Partial<Record<Slot, string>>;

  return {
    resource: spec.resource,
    noun: spec.noun,
    plural: spec.plural,
    form: spec.form,
    hooks: spec.hooks,
    permissions,
    columns,
    filters,
    tableProps: () => ({
      columns,
      filters,
      csvFilename: spec.resource,
      tableId: spec.resource,
    }),
    fields(ctx) {
      if (!form) return [];
      const c = ctx as never;
      const rule = (name: string, values: FormValues) =>
        form.validate(values as never, c)[name] ?? null;
      const out: FormField[] = [];
      for (const def of form.fieldsFor(c)) {
        const field = toFormField(def as unknown as FieldDef, rule);
        if (field) out.push(field);
      }
      return out;
    },
    hooksFrom(module) {
      const found: Partial<Record<Slot, M[keyof M]>> = {};
      for (const slot of SLOTS) {
        const name = hookNames[slot];
        if (!name) continue;
        const hook = (module as Record<string, unknown>)[name];
        if (typeof hook !== "function")
          throw new Error(
            `defineResource(${spec.resource}): ${name} is not a hook of the hooks module.`,
          );
        found[slot] = hook as M[keyof M];
      }
      return found as ResolvedHooks<M>;
    },
    options(handlers, holds) {
      const allowed = (slot: Exclude<Slot, "list">) =>
        Boolean(spec.catalogue[slot]) &&
        (holds ? (permissions[slot] ?? []).every((p) => holds(p)) : true);
      return {
        noun: spec.noun,
        plural: spec.plural,
        list: handlers.list,
        ...(handlers.create && allowed("create") ? { create: handlers.create } : {}),
        ...(handlers.update && allowed("update") ? { update: handlers.update } : {}),
        ...(handlers.remove && allowed("remove") ? { remove: handlers.remove } : {}),
        ...(handlers.bulk ? { bulk: handlers.bulk } : {}),
      };
    },
  };
}
