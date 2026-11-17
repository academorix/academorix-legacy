/*
 * A CSV made on this device from rows a screen already shows (no package, no DOM, so the node test runs
 * it as it is). Used only where no server call can make the file; a file the server makes is an export
 * job (`components/export-run.tsx`). A cell that starts with `=`, `+`, `-`, `@`, a tab or a return gets a
 * leading quote (never read back as a formula); a cell with a comma, a quote or a line break is quoted.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** A heading row and the rows, CRLF between lines, a byte-order mark so a spreadsheet opens Arabic as UTF-8. */
export function toCsv(head: readonly string[], rows: readonly (readonly string[])[]): string {
  return `﻿${[head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
}
