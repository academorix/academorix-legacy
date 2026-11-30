import { isCardExpired, type SavedPaymentMethod } from "@academorix/domain";

type Expiring = Pick<SavedPaymentMethod, "expMonth" | "expYear">;

/** The saved cards still valid on `today`, and how many expired ones were left out of the list. */
export function usableMethods<M extends Expiring>(
  all: readonly M[] | undefined,
  today: string,
): { methods: M[]; expiredHidden: number } {
  const methods = (all ?? []).filter((m) => !isCardExpired(m, today));
  return { methods, expiredHidden: (all?.length ?? 0) - methods.length };
}

/** Any saved card already past the end of its expiry month on `today`. */
export function anyCardExpired(methods: readonly Expiring[], today: string): boolean {
  return methods.some((m) => isCardExpired(m, today));
}

/**
 * The day a card's expiry is judged on: the phone's local calendar day (not UTC, which is a day
 * behind or ahead of the person's own for some hours). A card is valid through the end of its month.
 */
export function cardToday(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
