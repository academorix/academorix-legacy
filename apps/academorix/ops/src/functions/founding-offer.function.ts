/*
 * The founding offer on the academy page (backlog L13, review finding 5 and item 7; ACA-2135). The
 * server decides everything: whether the offer applies, why not, when the free months end and the
 * first charge falls, the places used and in total, and whether it may still be set or cleared.
 * This only picks the words for its answer and keeps an operator from sending a form it will
 * refuse. It never computes a price.
 */

import { reasonOk } from "./go-live.function.ts";
import { DEFAULT_REASON_RULE, type ReasonRule } from "./reason-rule.function.ts";

/** The operator wire's offer (`OperatorFoundingOffer` in `@academorix/api`), as this reads it. */
export interface OfferStatusInput {
  key: string;
  applies: boolean;
  notApplicable: "no_price_for_market" | "lock_ended" | null;
  lockedUntil: string | null;
  monthly: { amountMinor: number; currency: string } | null;
  /** When the first charge at list price falls (ISO), or null (absent on older answers). */
  firstChargeAt?: string | null;
  firstCheckoutDone: boolean;
}

export type OfferReasonKey =
  | "ops.detail.offer.reason.noPrice"
  | "ops.detail.offer.reason.lockEnded"
  | "ops.detail.offer.reason.lockEndedPlain"
  | "ops.detail.offer.reason.other";

/** What the page says about the offer: none, applying, or not applying and why. */
export type OfferStatus =
  | { kind: "none" }
  | {
      kind: "applies";
      key: string;
      monthly: { amountMinor: number; currency: string } | null;
      /** "held until <date>"; null when the server gave no date. */
      heldUntil: string | null;
    }
  | {
      kind: "notApplicable";
      key: string;
      reasonKey: OfferReasonKey;
      /** The promised months, for "the 12-month price lock has ended"; null when unknown. */
      months: number | null;
      monthly: { amountMinor: number; currency: string } | null;
      /** When the lock ended (lock_ended only). */
      endedAt: string | null;
    };

/**
 * The server's answer in words. `lockMonths` is the catalogue's promise for the key (null for a key
 * the catalogue no longer has); it only fills the sentence, it never decides anything.
 */
export function offerStatus(
  offer: OfferStatusInput | null,
  lockMonths: number | null,
): OfferStatus {
  if (!offer) return { kind: "none" };
  if (offer.applies) {
    return {
      kind: "applies",
      key: offer.key,
      monthly: offer.monthly,
      heldUntil: offer.lockedUntil,
    };
  }
  const reasonKey: OfferReasonKey =
    offer.notApplicable === "no_price_for_market"
      ? "ops.detail.offer.reason.noPrice"
      : offer.notApplicable === "lock_ended"
        ? lockMonths === null
          ? "ops.detail.offer.reason.lockEndedPlain"
          : "ops.detail.offer.reason.lockEnded"
        : "ops.detail.offer.reason.other";
  return {
    kind: "notApplicable",
    key: offer.key,
    reasonKey,
    months: offer.notApplicable === "lock_ended" ? lockMonths : null,
    monthly: offer.monthly,
    endedAt: offer.notApplicable === "lock_ended" ? offer.lockedUntil : null,
  };
}

/**
 * Whether the page offers "Set founding offer". Hidden once the academy has subscribed through
 * checkout; shown when the server sent no offer (it could not say, or there is none), because the
 * server refuses a subscribed academy anyway and its sentence is shown as it comes.
 */
export function canChangeOffer(offer: Pick<OfferStatusInput, "firstCheckoutDone"> | null): boolean {
  return offer?.firstCheckoutDone !== true;
}

/** The operator wire's places (`OperatorFoundingPlaces` in `@academorix/api`), as this reads them. */
export interface PlacesInput {
  used: number;
  total: number;
  full: boolean;
  plan: string;
  freeMonths: number;
  monthlyPriceMinor: number;
}

/**
 * ACA-2135: the offer keys a grant may pick now. None while the server says every place is taken
 * (the grant would be refused); unknown places (still loading, or the call failed) leave the keys,
 * because the server checks again and its refusal is shown as it comes.
 */
export function grantableKeys(
  keys: readonly string[],
  places: Pick<PlacesInput, "full"> | null | undefined,
): string[] {
  return places?.full ? [] : [...keys];
}

/** The words for the places line, or null while they are unknown. */
export function placesLine(
  places: Pick<PlacesInput, "used" | "total" | "full"> | null | undefined,
):
  | { key: "ops.offer.places"; used: number; total: number }
  | { key: "ops.offer.placesFull"; used: number; total: number }
  | null {
  if (!places) return null;
  return {
    key: places.full ? "ops.offer.placesFull" : "ops.offer.places",
    used: places.used,
    total: places.total,
  };
}

/** The "clear the offer" choice in the dialog (never a catalogue key). */
export const CLEAR_OFFER = "__clear__";

/**
 * The choices the dialog offers: every catalogue key except the one the academy holds, then
 * "Remove the offer" when it holds one. Picking the current key again would change nothing.
 */
export function offerChoices(keys: readonly string[], current: string | null): string[] {
  const others = keys.filter((k) => k !== current);
  return current ? [...others, CLEAR_OFFER] : others;
}

export type OfferFormProblem = "choice" | "unchanged" | "reason";

/** Nothing picked, the same as today, or a reason outside the platform's length rule (10 to 500 unless set). */
export function offerFormProblem(
  form: {
    choice: string | null;
    current: string | null;
    reason: string;
  },
  rule: ReasonRule = DEFAULT_REASON_RULE,
): OfferFormProblem | null {
  if (form.choice === null || form.choice === "") return "choice";
  if (offerValue(form.choice) === form.current) return "unchanged";
  if (!reasonOk(form.reason, rule)) return "reason";
  return null;
}

/** The request's `offer`: a catalogue key, or null to clear. Never a price. */
export function offerValue(choice: string): string | null {
  return choice === CLEAR_OFFER ? null : choice;
}

/** The server's answer to a set or clear: what the academy holds now, and whether it changed. */
export interface OfferResult {
  offer: { key: string } | null;
  changed: boolean;
}

/** Reads the server's answer out of the shared action hook's untyped result; null if it is not one. */
export function offerResultOf(r: unknown): OfferResult | null {
  if (typeof r !== "object" || r === null) return null;
  const { offer, changed } = r as { offer?: unknown; changed?: unknown };
  if (typeof changed !== "boolean") return null;
  if (offer === null) return { offer: null, changed };
  if (
    typeof offer === "object" &&
    offer !== null &&
    typeof (offer as { key?: unknown }).key === "string"
  ) {
    return { offer: { key: (offer as { key: string }).key }, changed };
  }
  return null;
}

export type OfferNoticeKey =
  | "ops.detail.offer.notice.set"
  | "ops.detail.offer.notice.cleared"
  | "ops.detail.offer.notice.unchanged";

/** Set just now, cleared just now, or already so (the call was a no-op). */
export function offerNoticeKey(result: OfferResult): OfferNoticeKey {
  if (!result.changed) return "ops.detail.offer.notice.unchanged";
  return result.offer ? "ops.detail.offer.notice.set" : "ops.detail.offer.notice.cleared";
}
