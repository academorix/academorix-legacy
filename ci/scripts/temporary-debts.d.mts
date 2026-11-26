export const DEBTS_FILE: string;
export function isoToday(): string;
export interface TemporaryDebt {
  owner: string;
  reason: string;
  restoreBy: string;
  note: string;
  old: unknown;
  allow: any;
}
export function validateDebt(id: string, d: unknown): TemporaryDebt;
export function activeDebt(
  id: string,
  opts?: { today?: string; file?: string },
): TemporaryDebt | null;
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
