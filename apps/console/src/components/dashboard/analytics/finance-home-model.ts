/*
 * Finance home rules (R1-20), pure and tested: which payout is "next", which overdue invoices are
 * the worst. Numbers come from the server's reads, in integer minor units; nothing here invents
 * a figure.
 */

export interface PayoutLike {
  id: string;
  amount: { amountMinor: number; currency: string };
  status: string;
  arrivalDate: string;
  createdAt: string;
}

/** A payout that has not landed yet. */
const ON_ITS_WAY = new Set(["pending", "in_transit"]);

/**
 * The next payout: among those still on their way, the one that arrives first (the one created
 * first on a tie). Null when none is on its way.
 */
export function nextPayout<T extends PayoutLike>(payouts: readonly T[]): T | null {
  const waiting = payouts.filter((p) => ON_ITS_WAY.has(p.status));
  if (!waiting.length) return null;
  return [...waiting].sort(
    (a, b) => a.arrivalDate.localeCompare(b.arrivalDate) || a.createdAt.localeCompare(b.createdAt),
  )[0]!;
}

export interface ArrearsLineLike {
  invoiceId: string;
  daysOverdue: number;
  amountDueMinor: number;
}

/** The worst overdue invoices: longest overdue first, the larger amount first on a tie. */
export function worstOverdue<T extends ArrearsLineLike>(lines: readonly T[], limit: number): T[] {
  return [...lines]
    .filter((l) => l.daysOverdue > 0 && l.amountDueMinor > 0)
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.amountDueMinor - a.amountDueMinor)
    .slice(0, limit);
}

/**
 * The next payout in each currency (a wallet holds one balance per currency, and the server's own
 * rule is per currency): the earliest arrival among those still on their way, in the order the
 * currencies first appear.
 */
export function nextPayoutsByCurrency<T extends PayoutLike>(payouts: readonly T[]): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (const p of payouts) {
    if (seen.has(p.amount.currency)) continue;
    seen.add(p.amount.currency);
    const next = nextPayout(payouts.filter((x) => x.amount.currency === p.amount.currency));
    if (next) out.push(next);
  }
  return out;
}
