import type { IsoDate } from "../ids";
import { assertMinor, daysFrom } from "./amounts";

/*
 * How late a family's payable invoices are (ACA-2678: the athletes list's "N days late" chip). Pure
 * and integer: an invoice is late once its due day is before today and something is still owed on
 * it; the chip counts whole calendar days from the OLDEST such due day. Money stays in integer
 * minor units; nothing here knows a currency (the caller keeps invoices of one currency together).
 */

/** One payable invoice, as the late rule reads it: its due day and what is still owed on it. */
export interface LateInvoiceInput {
  dueOn: IsoDate;
  /** Total minus settled payments, integer minor units; zero or less is paid and ignored. */
  dueMinor: number;
}

/** What the chip shows: the oldest late due day, how many whole days ago, and the late total. */
export interface LateStanding {
  /** The due day of the oldest invoice that is still owed and past due. */
  oldestDueOn: IsoDate;
  /** Whole calendar days from `oldestDueOn` to today; at least 1. */
  daysLate: number;
  /** Sum still owed across every late invoice, integer minor units; always above zero. */
  overdueMinor: number;
}

/**
 * The late standing of a set of payable invoices on `today`, or null when none is late. An invoice
 * due today is not late yet; an invoice with nothing owed is never late whatever its due day.
 */
export function lateStanding(
  invoices: readonly LateInvoiceInput[],
  today: IsoDate,
): LateStanding | null {
  let oldest: IsoDate | null = null;
  let overdueMinor = 0;
  for (const inv of invoices) {
    assertMinor(inv.dueMinor, "amount due");
    if (inv.dueMinor <= 0) continue;
    if (daysFrom(inv.dueOn, today) < 1) continue;
    overdueMinor += inv.dueMinor;
    if (oldest === null || inv.dueOn < oldest) oldest = inv.dueOn;
  }
  if (oldest === null) return null;
  return { oldestDueOn: oldest, daysLate: daysFrom(oldest, today), overdueMinor };
}
