/*
 * The CSV of an export: UTF-8 with a byte-order mark (a spreadsheet opens Arabic as UTF-8), CRLF
 * between rows, a cell quoted when it needs it and never read back as a formula (a cell that
 * starts with `=`, `+`, `-`, `@`, a tab or a return gets a leading quote). The same rules the
 * app's own device-made file followed, now the server's.
 */

/** One cell as CSV text. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** A table as the text of a CSV file, heading first. */
export function csvText(head: readonly string[], rows: readonly (readonly string[])[]): string {
  return `﻿${[head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
