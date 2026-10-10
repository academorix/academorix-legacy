/* Pure (no imports) so scripts/import-csv.test.mjs can run it. */

const quote = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** RFC 4180 rows with the file line each starts on (header = line 1); blank lines are skipped. */
function rowsOf(src: string): { line: number; cells: string[] }[] {
  const out: { line: number; cells: string[] }[] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let start = 1;
  const end = () => {
    row.push(cell);
    if (row.some((c) => c.trim() !== "")) out.push({ line: start, cells: row });
    row = [];
    cell = "";
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else {
        if (ch === "\n") line++;
        cell += ch;
      }
    } else if (ch === '"' && cell.trim() === "") quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      end();
      line++;
      start = line;
    } else cell += ch;
  }
  if (cell !== "" || row.length) end();
  return out;
}

/**
 * `csv` with one cell rewritten on file `line` (the header is line 1) — how "use the right age
 * group" fixes a row without the person editing the file. Adds the column when the header lacks it.
 */
export function withCsvCell(csv: string, line: number, column: string, value: string): string {
  const rows = rowsOf(csv);
  const header = rows[0];
  const target = rows.find((r) => r.line === line);
  if (!header || !target) return csv;
  const norm = (h: string) =>
    h
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");
  let at = header.cells.findIndex((h) => norm(h) === column);
  if (at < 0) {
    header.cells.push(column);
    at = header.cells.length - 1;
  }
  while (target.cells.length <= at) target.cells.push("");
  target.cells[at] = value;
  return rows.map((r) => r.cells.map((c) => quote(c.trim())).join(",")).join("\n");
}
