import type { ResourceColumn } from "./types";

const escape = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** RFC 4180 CSV of `rows` over the exportable `columns` (their `value`s). */
export function toCsv<T>(columns: readonly ResourceColumn<T>[], rows: readonly T[]): string {
  const cols = columns.filter((c) => c.csv !== false && c.value);
  const head = cols.map((c) => escape(c.header)).join(",");
  const body = rows.map((r) =>
    cols.map((c) => escape(String(c.value?.(r) ?? ""))).join(","),
  );
  return [head, ...body].join("\r\n");
}

/** Save a CSV in the browser — nothing leaves the device. */
export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
