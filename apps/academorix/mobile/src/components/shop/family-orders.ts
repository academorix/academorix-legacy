/*
 * The family side of orders (HIGH RISK money; verdict M12, gaps row 2).
 *
 * The server has no family quote and no family place-order endpoint: the only order writes are the
 * staff ones (`POST /commerce/admin/orders` and `/commerce/admin/orders/quote`, which need
 * `orders.manage` and take a payer id). A family screen never calls them (a family device would be
 * refused, and the payer must come from the session, never from the client: AGENTS.md rule 10).
 * So the family basket and check-out stay on the shop's "not open yet" state until the commerce
 * lane ships the family endpoints, and nothing here sends a payer id, a scope, a free-form line or a
 * unit price.
 *
 * Contract owed by the commerce lane (the app wires it the moment it exists):
 *   quote  POST /commerce/orders/quote   in { lines: { productId, variant?, athleteId?, quantity }[],
 *                                             promoCode? }            (no payerUserId, no scopeId,
 *                                             no kind, description or unitMinor)
 *                                        out OrderQuote (as today)
 *   place  POST /commerce/orders         in the same lines + submit + the idempotency key
 *                                        out OrderView
 *   The server derives the payer from the session, checks every athlete is the caller's child and
 *   ignores anything else the client sends.
 *
 * Also owed (FA-12f): the "this team needs this kit" prompt (`kit-prompt.tsx`) stays unmounted until
 * the server can answer which kit a team asks for, for a child of the caller:
 *   read   GET /commerce/kit/teams/:teamId   (or a `kit` field on the athlete's team) out { collectionId,
 *          items: { productId, name, picture }[] }, scoped by the session to the caller's own children.
 * The generated client has no such read, so nothing invents one.
 *
 * Pure (no React): `family-orders.test.ts` pins that no family screen reaches the staff endpoints.
 */

/** True once the server answers a family quote and a family place-order. Flip it with the wiring. */
import { MAX_LINE_QUANTITY } from "./basket-store";

export const FAMILY_ORDER_ENDPOINTS_AVAILABLE = false;

/** One basket line as a family request would carry it: ids and a quantity, never a payer or a price. */
export interface FamilyOrderLine {
  productId: string;
  variant: string | null;
  athleteId: string | null;
  quantity: number;
}

/** The lines of a family request. The payer is never part of it: the session decides who pays. */
export function familyOrderLines(
  lines: readonly {
    productId: string;
    variant: string | null;
    athleteId: string | null;
    quantity: number;
  }[],
): FamilyOrderLine[] | null {
  if (lines.length === 0) return null;
  // A quantity is a whole number from 1 to the line cap: anything else is not sent (the server is the
  // authority, but a malformed line should never be built).
  if (
    lines.some(
      (l) => !Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > MAX_LINE_QUANTITY,
    )
  )
    return null;
  return lines.map((l) => ({
    productId: l.productId,
    variant: l.variant,
    athleteId: l.athleteId,
    quantity: l.quantity,
  }));
}
