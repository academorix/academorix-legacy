/*
 * The amount a proposed private session costs THIS family, pure (no React) so it is tested without
 * React Native. `PrivateBookingView.price` is the whole booking's quote; a small group splits it between
 * the paying families, so it is not the family's price. Money stays integer minor units.
 *
 * What the read gives us, in order of trust:
 *  1. The invoices the caller pays (`payment.invoices`, the server leaves other families out): their sum
 *     is the family's own amount.
 *  2. A one-to-one session has one athlete and one payer, so the whole price is the family's.
 *  3. Anything else (a small group before any invoice exists) has no own amount in the read: nothing is
 *     shown as the family's price and nothing is worked out on the client.
 *
 * Owed to the server lane: `PrivateBookingView.ownPrice: Money | null` for a proposal, and a
 * `priceSeen?: Money` on `acceptPrivateSession` so the server can refuse a changed price (see the report).
 */
import type { PrivateBookingView } from "@academorix/api";
import { addMoney, type Money } from "@academorix/domain";

export type FamilyPrice =
  /** The amount this family is shown and accepts. */
  | { kind: "own"; amount: Money }
  /** The session is free for this family: nothing to pay. */
  | { kind: "free" }
  /** The read does not carry the family's own amount (a small group's share): show no price. */
  | { kind: "unknown" };

export function familyPrice(
  b: Pick<PrivateBookingView, "kind" | "price" | "payment">,
): FamilyPrice {
  const invoices = b.payment?.invoices ?? [];
  if (invoices.length > 0) {
    const first = invoices[0]!.amount;
    // Invoices in two currencies are not summed here: the amount is then not shown.
    if (invoices.some((i) => i.amount.currency !== first.currency)) return { kind: "unknown" };
    const total = invoices.reduce((sum, i) => addMoney(sum, i.amount), {
      amountMinor: 0,
      currency: first.currency,
    });
    return { kind: "own", amount: total };
  }
  if (b.kind === "one_to_one") return b.price ? { kind: "own", amount: b.price } : { kind: "free" };
  return b.price === null ? { kind: "free" } : { kind: "unknown" };
}
