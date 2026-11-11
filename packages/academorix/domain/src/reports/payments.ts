/**
 * Card-payment success (ANALYTICS.md `fin.card_success_rate`, `fin.payment_failures`): of the
 * card charges the provider settled in a period, how many succeeded. An attempt is one outcome
 * the provider reported for a payment intent (`payment_intent.succeeded` / `.payment_failed`);
 * an intent that is still processing is not an attempt yet. Pure: callers pass the attempts
 * already narrowed to the viewer's reach.
 */
export type PaymentAttemptOutcome = "succeeded" | "failed";

export interface PaymentAttemptFact {
  outcome: PaymentAttemptOutcome;
  /** ISO timestamp the provider's outcome was recorded. */
  at: string;
}

export interface CardSuccess {
  succeeded: number;
  failed: number;
  /** succeeded ÷ (succeeded + failed), 0–1; null with no attempts. */
  rate: number | null;
}

/** Attempts with `from <= at < to` (ISO timestamps compare as strings). */
export function cardSuccess(
  attempts: readonly PaymentAttemptFact[],
  from: string,
  to: string,
): CardSuccess {
  let succeeded = 0;
  let failed = 0;
  for (const a of attempts) {
    if (a.at < from || a.at >= to) continue;
    if (a.outcome === "succeeded") succeeded++;
    else failed++;
  }
  const total = succeeded + failed;
  return { succeeded, failed, rate: total ? succeeded / total : null };
}

/** Failed ÷ attempts (`fin.payment_failures`), the complement of the success rate. */
export function cardFailureRate(c: CardSuccess): number | null {
  return c.rate === null ? null : 1 - c.rate;
}
