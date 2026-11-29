import { parseCsv } from "../people/athlete-drafts";
import { isIsoDate } from "../people/athletes";
import { currencyExponent } from "../billing/billing";

/*
 * Opening balances (row 2.29): an academy moving from another system brings what each family
 * owes (or is owed) per athlete. A positive amount becomes an unpaid "Opening balance" invoice,
 * a negative one wallet credit for the athlete's payer. The other side of both postings is the
 * `opening_balances` equity account, never revenue — the money was earned in the old system.
 * This file is the pure half: the CSV shape and the per-row checks. Commerce resolves athletes.
 */

export const OPENING_BALANCE_COLUMNS = ["athlete", "amount", "due_on", "note"] as const;
export type OpeningBalanceColumn = (typeof OPENING_BALANCE_COLUMNS)[number];
export const REQUIRED_OPENING_BALANCE_COLUMNS: readonly OpeningBalanceColumn[] = [
  "athlete",
  "amount",
];
export const MAX_OPENING_BALANCE_ROWS = 2000;

/** The athlete's display id from an export (ATH-000123) or its public id (ath_…). */
const ATHLETE_REF = /^(ATH-\d{1,12}|ath_[0-9A-Za-z]{8,64})$/;
const AMOUNT = /^-?\d{1,12}(\.\d{1,3})?$/;

export interface OpeningBalanceIssue {
  code: string;
  message: string;
}

export interface OpeningBalanceLine {
  line: number;
  raw: Partial<Record<OpeningBalanceColumn, string>>;
  /** Upper-cased display id or the public id as given; null when the cell is not one. */
  athleteRef: string | null;
  /** The amount as written (validated syntax); minor units depend on the issuing branch's currency. */
  amount: string | null;
  dueOn: string | null;
  note: string | null;
  errors: OpeningBalanceIssue[];
}

export interface OpeningBalanceFile {
  fileErrors: string[];
  ignoredColumns: string[];
  rows: OpeningBalanceLine[];
}

/** "-12.5" in AED → -1250; null when the amount has more decimals than the currency allows. */
export function amountToMinor(amount: string, currency: string): number | null {
  if (!AMOUNT.test(amount)) return null;
  const exp = currencyExponent(currency);
  const neg = amount.startsWith("-");
  const [whole, frac = ""] = amount.replace("-", "").split(".");
  if (frac.length > exp) return null;
  const minor = Number(whole) * 10 ** exp + Number(frac.padEnd(exp, "0") || "0");
  return neg ? -minor : minor;
}

const norm = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

export function parseOpeningBalances(csv: string, today: string): OpeningBalanceFile {
  const [head, ...body] = parseCsv(csv);
  if (!head) return { fileErrors: ["The file is empty"], ignoredColumns: [], rows: [] };
  const headers = head.cells.map(norm);
  const col = new Map<OpeningBalanceColumn, number>();
  const ignoredColumns: string[] = [];
  headers.forEach((h, i) => {
    const known = OPENING_BALANCE_COLUMNS.find((c) => c === h);
    if (known && !col.has(known)) col.set(known, i);
    else ignoredColumns.push(head.cells[i] ?? h);
  });
  const fileErrors = REQUIRED_OPENING_BALANCE_COLUMNS.filter((c) => !col.has(c)).map(
    (c) => `Missing column: ${c}`,
  );
  if (body.length > MAX_OPENING_BALANCE_ROWS)
    fileErrors.push(`At most ${MAX_OPENING_BALANCE_ROWS} rows per file`);
  if (!body.length) fileErrors.push("The file has no rows");
  if (fileErrors.length) return { fileErrors, ignoredColumns, rows: [] };

  const seen = new Set<string>();
  const rows = body.map(({ line, cells }): OpeningBalanceLine => {
    const raw: Partial<Record<OpeningBalanceColumn, string>> = {};
    for (const [c, i] of col) raw[c] = cells[i] ?? "";
    const errors: OpeningBalanceIssue[] = [];
    const refText = (raw.athlete ?? "").trim();
    const ref = /^ath-/i.test(refText) ? refText.toUpperCase() : refText;
    const athleteRef = ATHLETE_REF.test(ref) ? ref : null;
    if (!athleteRef)
      errors.push({
        code: "import.athlete",
        message: "Athlete must be an id from the athletes export (ATH-000123)",
      });
    else if (seen.has(athleteRef))
      errors.push({ code: "import.duplicate", message: "This athlete is already in the file" });
    else seen.add(athleteRef);
    const amountText = (raw.amount ?? "").trim();
    const amount = AMOUNT.test(amountText) ? amountText : null;
    if (!amount)
      errors.push({
        code: "import.amount",
        message: "Amount must be a number such as 250 or -75.50 (no currency sign)",
      });
    else if (/^-?0*(\.0*)?$/.test(amount))
      errors.push({ code: "import.zero", message: "A zero balance has nothing to import" });
    const dueOn = (raw.due_on ?? "").trim() || null;
    if (dueOn && !isIsoDate(dueOn))
      errors.push({ code: "import.dueOn", message: "Due date must be YYYY-MM-DD" });
    else if (dueOn && dueOn < today)
      errors.push({ code: "import.dueOn", message: "Due date must be today or later" });
    const note = (raw.note ?? "").trim() || null;
    if (note && note.length > 200)
      errors.push({ code: "import.note", message: "Note is too long (200 characters max)" });
    return { line, raw, athleteRef, amount, dueOn, note, errors };
  });
  return { fileErrors, ignoredColumns, rows };
}
