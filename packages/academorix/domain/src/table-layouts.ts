/** The maximum number of tables a person may store. */

/** Valid page sizes for table pagination. */
export type PageSize = 10 | 20 | 50 | 100;
export const TABLES_MAX_ENTRIES = 200;

/** The empty starting value for a new person. */
export const EMPTY_TABLE_LAYOUTS = { v: 1, tables: {} } as const;

export interface TableView {
  id: string;
  label: string;
  filters: Record<string, string>;
  search?: string;
  sort?: { column: string; direction: "ascending" | "descending" };
  hidden?: string[];
}

export interface TableMemory {
  pageSize?: PageSize;
  hidden?: string[];
  order?: string[];
  names?: Record<string, string>;
  widths?: Record<string, number>;
  /** Columns pinned to the start edge (launch feedback #55). */
  pinned?: string[];
  views?: TableView[];
}

export interface TableLayoutsValue {
  v: 1;
  tables: Record<string, TableMemory>;
}

const VALID_PAGE_SIZES: readonly number[] = [10, 20, 50, 100];

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const hasNoControlChars = (s: string): boolean => ![...s].some((c) => c.charCodeAt(0) < 0x20);

const isValidTableId = (id: string): boolean =>
  id.length >= 1 && id.length <= 80 && hasNoControlChars(id);

const isValidColumnId = (id: string): boolean =>
  id.length >= 1 && id.length <= 64 && hasNoControlChars(id);

const isValidViewId = (id: string): boolean =>
  id.length >= 1 && id.length <= 80 && hasNoControlChars(id);

const isValidViewLabel = (label: string): boolean =>
  label.length >= 1 && label.length <= 60 && hasNoControlChars(label);

/** Shape check for the `tables.layouts` setting. */
export function validateTableLayouts(value: unknown): string | null {
  if (!isPlainObject(value)) return "must be an object";

  const v = value as { v?: unknown; tables?: unknown };

  if (v.v !== 1) return "must have v: 1";

  if (!isPlainObject(v.tables)) return "must have a tables map";

  const tableEntries = Object.entries(v.tables as Record<string, unknown>);

  if (tableEntries.length > TABLES_MAX_ENTRIES) return "has too many tables";

  for (const [tableId, tableValue] of tableEntries) {
    if (!isValidTableId(tableId)) return `has an invalid table id "${tableId}"`;

    if (!isPlainObject(tableValue)) return `table "${tableId}" must be an object`;

    const table = tableValue as Record<string, unknown>;
    const knownKeys = new Set([
      "pageSize",
      "hidden",
      "order",
      "names",
      "widths",
      "pinned",
      "views",
    ]);

    for (const key of Object.keys(table)) {
      if (!knownKeys.has(key)) return `has an unknown field "${key}"`;
    }

    // Validate pageSize
    if (table.pageSize !== undefined) {
      if (typeof table.pageSize !== "number" || !VALID_PAGE_SIZES.includes(table.pageSize)) {
        return `table "${tableId}" has an invalid page size`;
      }
    }

    // Validate hidden
    if (table.hidden !== undefined) {
      if (!Array.isArray(table.hidden)) return `table "${tableId}" hidden must be an array`;
      if (table.hidden.length > 60) return `table "${tableId}" hidden has too many items`;
      for (const col of table.hidden) {
        if (typeof col !== "string" || !isValidColumnId(col)) {
          return `table "${tableId}" hidden has an invalid column id`;
        }
      }
    }

    // Validate order
    if (table.order !== undefined) {
      if (!Array.isArray(table.order)) return `table "${tableId}" order must be an array`;
      if (table.order.length > 60) return `table "${tableId}" order has too many items`;
      for (const col of table.order) {
        if (typeof col !== "string" || !isValidColumnId(col)) {
          return `table "${tableId}" order has an invalid column id`;
        }
      }
    }

    // Validate pinned
    if (table.pinned !== undefined) {
      if (!Array.isArray(table.pinned)) return `table "${tableId}" pinned must be an array`;
      if (table.pinned.length > 60) return `table "${tableId}" pinned has too many items`;
      for (const col of table.pinned) {
        if (typeof col !== "string" || !isValidColumnId(col)) {
          return `table "${tableId}" pinned has an invalid column id`;
        }
      }
    }

    // Validate names
    if (table.names !== undefined) {
      if (!isPlainObject(table.names)) return `table "${tableId}" names must be an object`;
      const nameEntries = Object.entries(table.names as Record<string, unknown>);
      if (nameEntries.length > 60) return `table "${tableId}" names has too many items`;
      for (const [colId, name] of nameEntries) {
        if (!isValidColumnId(colId)) return `table "${tableId}" names has an invalid column id`;
        if (typeof name !== "string" || name.length > 40) {
          return `table "${tableId}" names "${colId}" must be a string of at most 40 characters`;
        }
      }
    }

    // Validate widths
    if (table.widths !== undefined) {
      if (!isPlainObject(table.widths)) return `table "${tableId}" widths must be an object`;
      const widthEntries = Object.entries(table.widths as Record<string, unknown>);
      if (widthEntries.length > 60) return `table "${tableId}" widths has too many items`;
      for (const [colId, width] of widthEntries) {
        if (!isValidColumnId(colId)) return `table "${tableId}" widths has an invalid column id`;
        if (typeof width !== "number" || width < 40 || width > 2000) {
          return `table "${tableId}" widths "${colId}" must be a number between 40 and 2000`;
        }
      }
    }

    // Validate views
    if (table.views !== undefined) {
      if (!Array.isArray(table.views)) return `table "${tableId}" views must be an array`;
      if (table.views.length > 20) return `table "${tableId}" views has too many items`;
      for (const view of table.views) {
        if (!isPlainObject(view)) return `table "${tableId}" views must contain objects`;

        const vInner = view as Record<string, unknown>;

        if (typeof vInner.id !== "string" || !isValidViewId(vInner.id)) {
          return `table "${tableId}" views has an invalid id`;
        }

        if (typeof vInner.label !== "string" || !isValidViewLabel(vInner.label)) {
          return `table "${tableId}" views has an invalid label`;
        }

        if (!isPlainObject(vInner.filters))
          return `table "${tableId}" views "${vInner.id}" must have filters`;

        const filterEntries = Object.entries(vInner.filters as Record<string, unknown>);
        if (filterEntries.length > 30)
          return `table "${tableId}" views "${vInner.id}" has too many filters`;
        for (const [, val] of filterEntries) {
          if (typeof val !== "string" || val.length > 200) {
            return `table "${tableId}" views "${vInner.id}" filters must be strings of at most 200 characters`;
          }
        }

        if (vInner.search !== undefined) {
          if (typeof vInner.search !== "string" || vInner.search.length > 200) {
            return `table "${tableId}" views "${vInner.id}" search must be a string of at most 200 characters`;
          }
        }

        if (vInner.sort !== undefined) {
          if (!isPlainObject(vInner.sort))
            return `table "${tableId}" views "${vInner.id}" sort must be an object`;
          const sort = vInner.sort as Record<string, unknown>;
          if (typeof sort.column !== "string")
            return `table "${tableId}" views "${vInner.id}" sort.column must be a string`;
          if (sort.direction !== "ascending" && sort.direction !== "descending") {
            return `table "${tableId}" views "${vInner.id}" sort.direction must be "ascending" or "descending"`;
          }
        }

        if (vInner.hidden !== undefined) {
          if (!Array.isArray(vInner.hidden))
            return `table "${tableId}" views "${vInner.id}" hidden must be an array`;
          if (vInner.hidden.length > 60)
            return `table "${tableId}" views "${vInner.id}" hidden has too many items`;
          for (const col of vInner.hidden) {
            if (typeof col !== "string" || !isValidColumnId(col)) {
              return `table "${tableId}" views "${vInner.id}" hidden has an invalid column id`;
            }
          }
        }
      }
    }
  }

  return null;
}

/** Academy-wide shared views for one table, and the one every member opens by default. */
export interface SharedTableViews {
  views: TableView[];
  defaultViewId?: string;
}

export interface SharedTableViewsValue {
  v: 1;
  tables: Record<string, SharedTableViews>;
}

export const EMPTY_SHARED_TABLE_VIEWS = { v: 1, tables: {} } as const;

/** Shape check for the tenant-scoped `tables.sharedViews` setting (spec 051 6.3). */
export function validateSharedTableViews(value: unknown): string | null {
  if (!isPlainObject(value) || value.v !== 1 || !isPlainObject(value.tables))
    return "must be { v: 1, tables }";
  const entries = Object.entries(value.tables);
  if (entries.length > TABLES_MAX_ENTRIES) return "has too many tables";
  for (const [tableId, t] of entries) {
    if (!isPlainObject(t)) return `table "${tableId}" must be an object`;
    for (const key of Object.keys(t))
      if (key !== "views" && key !== "defaultViewId") return `has an unknown field "${key}"`;
    if (!Array.isArray(t.views)) return `table "${tableId}" views must be an array`;
    // Same per-view rules as personal views.
    const err = validateTableLayouts({ v: 1, tables: { [tableId]: { views: t.views } } });
    if (err) return err;
    if (
      t.defaultViewId !== undefined &&
      (typeof t.defaultViewId !== "string" ||
        !t.views.some((x) => (x as { id?: unknown }).id === t.defaultViewId))
    )
      return `table "${tableId}" defaultViewId must name one of its views`;
  }
  return null;
}
