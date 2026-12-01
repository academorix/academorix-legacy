import type { AcademorixMessageKey } from "@/src/types/message.type";

/**
 * Why saving a card failed, read from the sheet's error code (ACA-1891): the screen says "the
 * provider did not accept it" only when the provider actually refused the card. Pure, no copy.
 *
 *   not_opened   the card form never opened (set-up failed): nothing was refused
 *   refused      a card error or a decline code from the provider
 *   timed_out    the card form timed out before it was finished
 *   unreachable  the card provider could not be reached
 *   failed       anything else: a neutral line, never a refusal
 */
export type CardFailure = "not_opened" | "refused" | "timed_out" | "unreachable" | "failed";

export interface CardFailureInput {
  opened?: boolean;
  /** The sheet's own code (`Failed`, `Canceled`, `Timeout`). */
  code?: string;
  /** Stripe's error type (`card_error`, `api_connection_error`, …). */
  type?: string;
  declineCode?: string;
  stripeErrorCode?: string;
}

/** Stripe error codes that are the card being refused, even without `type: card_error`. */
const REFUSAL_CODES = new Set([
  "card_declined",
  "expired_card",
  "incorrect_cvc",
  "incorrect_number",
  "invalid_cvc",
  "invalid_expiry_month",
  "invalid_expiry_year",
  "invalid_number",
  "incorrect_zip",
  "processing_error",
  "authentication_required",
  "setup_intent_authentication_failure",
]);

export function cardFailureOf(r: CardFailureInput): CardFailure {
  if (r.opened === false) return "not_opened";
  if (r.type === "card_error" || r.declineCode) return "refused";
  if (r.stripeErrorCode && REFUSAL_CODES.has(r.stripeErrorCode)) return "refused";
  if (r.code === "Timeout") return "timed_out";
  if (r.type === "api_connection_error") return "unreachable";
  return "failed";
}

/** Catalogue keys for each failure's title and body. */
export const CARD_FAILURE_COPY: Record<
  CardFailure,
  { title: AcademorixMessageKey; body: AcademorixMessageKey }
> = {
  not_opened: {
    title: "mobile.payments.addCard.notOpenedTitle",
    body: "mobile.payments.addCard.notOpenedBody",
  },
  refused: {
    title: "mobile.payments.addCard.refusedTitle",
    body: "mobile.payments.addCard.refusedBody",
  },
  timed_out: {
    title: "mobile.payments.addCard.timedOutTitle",
    body: "mobile.payments.addCard.timedOutBody",
  },
  unreachable: {
    title: "mobile.payments.addCard.unreachableTitle",
    body: "mobile.payments.addCard.unreachableBody",
  },
  failed: {
    title: "mobile.payments.addCard.refusedTitle",
    body: "mobile.payments.addCard.failedBody",
  },
};
