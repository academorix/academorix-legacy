export const DEBTS_FILE: string;
export function isoToday(): string;
/** What a debt allows: numbers (a ceiling, a count) by default; a list for the checks that allow named items. */
export type DebtAllowance = Record<string, number>;
export interface TemporaryDebt<A = DebtAllowance> {
  owner: string;
  reason: string;
  restoreBy: string;
  note: string;
  old: unknown;
  allow: A;
}
export function validateDebt(id: string, d: unknown): TemporaryDebt;
export function activeDebt<A = DebtAllowance>(
  id: string,
  opts?: { today?: string; file?: string },
): TemporaryDebt<A> | null;
export function allDebts(file?: string): Record<string, TemporaryDebt>;
export interface DebtReportRow {
  id: string;
  owner: string;
  restoreBy: string;
  daysLeft: number;
  old: unknown;
  allow: unknown;
}
export function debtReport(opts?: { today?: string; file?: string }): DebtReportRow[];
