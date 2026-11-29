import type { IsoDate } from "../core/ids";
import { currencyExponent } from "../billing/billing";
import { normalizeIban } from "./payroll";

/*
 * Payroll export files, generated locally (no network). Two formats:
 *
 *   bank CSV   a generic bulk-transfer sheet any UAE / KSA bank portal imports
 *   WPS SIF    the UAE Wage Protection System salary information file: one EDR line per
 *              employee and a closing SCR control line (MOHRE / Central Bank layout)
 *
 * Amounts are rendered from integer minor units with integer arithmetic — never floats.
 */

/** 123456 (minor, 2dp) → "1234.56". */
export function formatMinorPlain(amountMinor: number, currency: string): string {
  if (!Number.isSafeInteger(amountMinor)) throw new Error("Amount must be integer minor units");
  const exp = currencyExponent(currency);
  const sign = amountMinor < 0 ? "-" : "";
  const abs = Math.abs(amountMinor);
  const unit = 10 ** exp;
  const major = Math.trunc(abs / unit);
  const minor = abs - major * unit;
  return exp === 0 ? `${sign}${major}` : `${sign}${major}.${String(minor).padStart(exp, "0")}`;
}

/** One CSV cell: quoted when needed, and spreadsheet formulas neutralised. */
export function csvCell(v: string | number): string {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && typeof v === "string") s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export interface BankTransferRow {
  name: string;
  iban: string;
  bankName: string;
  amountMinor: number;
  currency: string;
  reference: string;
}

export function bankTransferCsv(rows: readonly BankTransferRow[]): string {
  const head = ["Beneficiary name", "IBAN", "Bank", "Amount", "Currency", "Reference"];
  const body = rows.map((r) =>
    [
      r.name,
      normalizeIban(r.iban),
      r.bankName,
      formatMinorPlain(r.amountMinor, r.currency),
      r.currency,
      r.reference,
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.join(","), ...body].join("\r\n") + "\r\n";
}

export interface WpsEmployeeRow {
  /** MOL personal number, 14 digits. */
  personId: string;
  /** Agent (bank) routing code, 9 digits. */
  routingCode: string;
  iban: string;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  daysInPeriod: number;
  fixedMinor: number;
  variableMinor: number;
  daysOnLeave: number;
}

export interface WpsFile {
  /** Employer MOL establishment id, 13 digits. */
  employerId: string;
  /** Employer's bank routing code, 9 digits. */
  employerRoutingCode: string;
  createdAt: Date;
  /** "2026-09" → "092026" in the SCR. */
  salaryMonth: string;
  reference: string;
  rows: readonly WpsEmployeeRow[];
}

export class WpsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WpsError";
  }
}

/** Problems that would make the bank reject the file (empty = ready). */
export function wpsProblems(f: WpsFile): string[] {
  const out: string[] = [];
  if (!/^\d{13}$/.test(f.employerId)) out.push("Employer MOL id must be 13 digits");
  if (!/^\d{9}$/.test(f.employerRoutingCode)) out.push("Employer routing code must be 9 digits");
  if (f.rows.length === 0) out.push("No employees to pay");
  f.rows.forEach((r, i) => {
    const n = `Row ${i + 1}`;
    if (!/^\d{14}$/.test(r.personId)) out.push(`${n}: MOL personal number must be 14 digits`);
    if (!/^\d{9}$/.test(r.routingCode)) out.push(`${n}: routing code must be 9 digits`);
    const iban = normalizeIban(r.iban);
    if (!/^AE\d{21}$/.test(iban)) out.push(`${n}: a UAE IBAN is AE + 21 digits`);
    if (r.fixedMinor < 0 || r.variableMinor < 0) out.push(`${n}: amounts can't be negative`);
  });
  return out;
}

/** The SIF text (EDR lines + SCR). Throws `WpsError` listing every problem. */
export function wpsSif(f: WpsFile): string {
  const problems = wpsProblems(f);
  if (problems.length) throw new WpsError(problems.join("; "));
  const aed = (m: number) => formatMinorPlain(m, "AED");
  const edr = f.rows.map((r) =>
    [
      "EDR",
      r.personId,
      r.routingCode,
      normalizeIban(r.iban),
      r.periodStart,
      r.periodEnd,
      r.daysInPeriod,
      aed(r.fixedMinor),
      aed(r.variableMinor),
      r.daysOnLeave,
    ].join(","),
  );
  const total = f.rows.reduce((s, r) => s + r.fixedMinor + r.variableMinor, 0);
  const [y, m] = f.salaryMonth.split("-");
  const iso = f.createdAt.toISOString();
  const scr = [
    "SCR",
    f.employerId,
    f.employerRoutingCode,
    iso.slice(0, 10),
    iso.slice(11, 13) + iso.slice(14, 16),
    `${m}${y}`,
    f.rows.length,
    aed(total),
    "AED",
    csvCell(f.reference),
  ].join(",");
  return [...edr, scr].join("\r\n") + "\r\n";
}
