import { minorToInput } from "@/src/components/commerce/amount";

/**
 * The refund amount field starts at the whole refundable amount, set once when the order loads
 * (null = leave the field alone: the order is not here yet, or the field already has text).
 */
export function initialRefundAmountText(
  current: string | null,
  order: { refundable: { amountMinor: number }; currency: string } | undefined,
): string | null {
  return order && current === null
    ? minorToInput(order.refundable.amountMinor, order.currency)
    : null;
}

/**
 * The return form starts on the first returnable line, picked while nothing is chosen
 * (null = leave the choice alone).
 */
export function defaultReturnLineId<T>(
  lineId: T | null,
  returnable: readonly { id: T }[],
): T | null {
  return !lineId && returnable[0] ? returnable[0].id : null;
}
