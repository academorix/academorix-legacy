import type { ResourceColumn } from "./types";
import { saveFile } from "@/lib/desktop/save-file";

const escape = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** RFC 4180 CSV of `rows` over the exportable `columns` (their `value`s). */
export function toCsv<T>(columns: readonly ResourceColumn<T>[], rows: readonly T[]): string {
  const cols = columns.filter((c) => c.csv !== false && c.value);
  const head = cols.map((c) => escape(c.header)).join(",");
  const body = rows.map((r) => cols.map((c) => escape(String(c.value?.(r) ?? ""))).join(","));
  return [head, ...body].join("\r\n");
}

/** Save a CSV — a browser download on the web, a native "Save as" in the desktop app. */
export function downloadCsv(filename: string, csv: string) {
  void saveFile(
    filename.endsWith(".csv") ? filename : `${filename}.csv`,
    new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" }),
  );
}

/** The ID column's header in a CSV file — a file-format key, read back by the athlete import. */
export const DISPLAY_ID_CSV_HEADER = "ID";

/** Columns with the records' display ids (ATH-000123) first, from `refs` (public id → display id). */
export function withDisplayIdColumn<T>(
  columns: readonly ResourceColumn<T>[],
  refs: ReadonlyMap<string, string>,
  publicId: (row: T) => string | null,
): ResourceColumn<T>[] {
  const id: ResourceColumn<T> = {
    id: "__displayId",
    header: DISPLAY_ID_CSV_HEADER,
    value: (r) => refs.get(publicId(r) ?? "") ?? "",
  };
  return [id, ...columns];
}
