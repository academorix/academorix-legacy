import type { SwapKind, SwapState } from "./rules.function";

/*
 * Shift swaps and cover offers (W3): the pure half (no I/O, no Encore). `api-swaps.ts` reads the
 * rows, asks these questions and writes the answer.
 *
 * States: `asked` -> `accepted` -> `approved`, or `declined` / `cancelled` / `rejected` /
 * `expired` (terminal). With `workforce.swaps.needApproval` off, an accept goes straight to
 * `approved` (the move is made in the same transaction). A request is live while `asked` or
 * `accepted`; a live request whose shift has started reads as `expired`.
 *
 * Exported signatures (keep this block current):
 *
 *   LIVE_STATES, isLive(state): boolean
 *   type SwapAction = "accept" | "decline" | "cancel" | "approve" | "reject"
 *   type TransitionRefusal = "closed" | "already_accepted" | "not_accepted_yet"
 *   transition(state, action, needApproval): { ok: true; state; completes } | { ok: false; refusal }
 *       `completes` is true when the new state is `approved`: the assignments move now.
 *   type AskRefusal = "swap_needs_taker" | "cover_has_offered_shift" | "taker_is_asker"
 *                   | "offered_is_same_shift"
 *   checkAsk(input: { kind; shiftId; toStaffId; offeredShiftId; askerId }): AskRefusal | null
 *   shiftRefusal(shift: { status; startsAt }, now: Date): "cancelled" | "started" | null
 *   isOpenOffer(swap): boolean                       a cover offer with no named taker
 *   type ResponderRefusal = "asker" | "not_party"
 *   responderRefusal(swap, staffId): ResponderRefusal | null
 *   effectiveState(state, shift: { startsAt }, now): SwapState      live + started = "expired"
 *   visibleToSelf(swap, staffId, shift: { startsAt }, now): boolean own requests + open offers to take
 *   interface Move { shiftId; fromStaffId; toStaffId }
 *   movesOf(swap, takerId): Move[]                   the asker's shift to the taker, and the exchange back
 *   exchangedShiftIds(swap): string[]                 the shift ids a move touches (for `ignoreShiftIds`)
 *   liveConflict(others, shiftId, kind): boolean     one live request per shift and kind
 *   supersededIds(swap, others): string[]            live requests a completed move leaves without a holder
 *   isParty(swap, staffId): boolean                  the asker or the named taker
 *   managerIsParty(swap, managerId): boolean         a manager can't decide a request they are part of
 *   isUniqueViolation(e: unknown): boolean           Postgres 23505, also wrapped in a `cause`
 *   TAKER_REFUSAL_CODES, isTakerRefusal(code): boolean   eligibility refusals of `assertCanWork`
 */

export const LIVE_STATES = ["asked", "accepted"] as const satisfies readonly SwapState[];

export const isLive = (state: string): boolean =>
  (LIVE_STATES as readonly string[]).includes(state);

export type SwapAction = "accept" | "decline" | "cancel" | "approve" | "reject";

export type TransitionRefusal = "closed" | "already_accepted" | "not_accepted_yet";

export type Transition =
  | { ok: true; state: SwapState; completes: boolean }
  | { ok: false; refusal: TransitionRefusal };

/**
 * What an action does to a request in `state`.
 *   accept   asked -> accepted (or -> approved when no approval is needed)
 *   decline  asked -> declined
 *   cancel   asked | accepted -> cancelled (the asker withdraws)
 *   approve  accepted -> approved (a manager)
 *   reject   asked | accepted -> rejected (a manager)
 * Anything on a terminal state is `closed`; accept / decline on an accepted request is
 * `already_accepted`; approve before anyone accepted is `not_accepted_yet`.
 */
export function transition(state: string, action: SwapAction, needApproval: boolean): Transition {
  if (!isLive(state)) return { ok: false, refusal: "closed" };
  const accepted = state === "accepted";
  switch (action) {
    case "accept":
      if (accepted) return { ok: false, refusal: "already_accepted" };
      return needApproval
        ? { ok: true, state: "accepted", completes: false }
        : { ok: true, state: "approved", completes: true };
    case "decline":
      if (accepted) return { ok: false, refusal: "already_accepted" };
      return { ok: true, state: "declined", completes: false };
    case "cancel":
      return { ok: true, state: "cancelled", completes: false };
    case "approve":
      if (!accepted) return { ok: false, refusal: "not_accepted_yet" };
      return { ok: true, state: "approved", completes: true };
    case "reject":
      return { ok: true, state: "rejected", completes: false };
  }
}

export type AskRefusal =
  | "swap_needs_taker"
  | "cover_has_offered_shift"
  | "taker_is_asker"
  | "offered_is_same_shift";

/** The shape of a new request: a swap names a taker; only a swap offers a shift in exchange. */
export function checkAsk(input: {
  kind: SwapKind;
  shiftId: string;
  toStaffId: string | null;
  offeredShiftId: string | null;
  askerId: string;
}): AskRefusal | null {
  if (input.kind === "swap" && input.toStaffId === null) return "swap_needs_taker";
  if (input.kind === "cover" && input.offeredShiftId !== null) return "cover_has_offered_shift";
  if (input.toStaffId !== null && input.toStaffId === input.askerId) return "taker_is_asker";
  if (input.offeredShiftId !== null && input.offeredShiftId === input.shiftId)
    return "offered_is_same_shift";
  return null;
}

/** A shift that is cancelled or has already started can't be swapped or covered. */
export function shiftRefusal(
  shift: { status: string; startsAt: Date },
  now: Date,
): "cancelled" | "started" | null {
  if (shift.status === "cancelled") return "cancelled";
  if (shift.startsAt.getTime() <= now.getTime()) return "started";
  return null;
}

/** A cover offer with no named taker: any eligible staff member may take it. */
export const isOpenOffer = (swap: { kind: string; toStaffId: string | null }): boolean =>
  swap.kind === "cover" && swap.toStaffId === null;

export type ResponderRefusal = "asker" | "not_party";

/** Who may accept: the named taker, or anyone for an open offer; never the asker. */
export function responderRefusal(
  swap: { kind: string; fromStaffId: string | null; toStaffId: string | null },
  staffId: string,
): ResponderRefusal | null {
  if (swap.fromStaffId === staffId) return "asker";
  if (isOpenOffer(swap)) return null;
  return swap.toStaffId === staffId ? null : "not_party";
}

/** A live request whose shift has started is `expired`; anything else is its stored state. */
export function effectiveState(
  state: SwapState,
  shift: { startsAt: Date } | null | undefined,
  now: Date,
): SwapState {
  return isLive(state) && shift && shift.startsAt.getTime() <= now.getTime() ? "expired" : state;
}

/** What a self caller sees: requests they asked or were asked, and open offers still to take. */
export function visibleToSelf(
  swap: {
    kind: string;
    state: string;
    fromStaffId: string | null;
    toStaffId: string | null;
  },
  staffId: string,
  shift: { startsAt: Date } | null | undefined,
  now: Date,
): boolean {
  if (swap.fromStaffId === staffId || swap.toStaffId === staffId) return true;
  return (
    isOpenOffer(swap) &&
    swap.state === "asked" &&
    shift !== null &&
    shift !== undefined &&
    shift.startsAt.getTime() > now.getTime()
  );
}

export interface Move {
  shiftId: string;
  fromStaffId: string;
  toStaffId: string;
}

/**
 * The assignments a completed request changes: the asker's shift goes to the taker, and for an
 * exchange the taker's offered shift goes to the asker. `takerId` is the named taker, or whoever
 * accepted an open offer.
 */
export function movesOf(
  swap: { shiftId: string; offeredShiftId: string | null; fromStaffId: string },
  takerId: string,
): Move[] {
  const moves: Move[] = [
    { shiftId: swap.shiftId, fromStaffId: swap.fromStaffId, toStaffId: takerId },
  ];
  if (swap.offeredShiftId)
    moves.push({ shiftId: swap.offeredShiftId, fromStaffId: takerId, toStaffId: swap.fromStaffId });
  return moves;
}

/** The shift ids a move touches: pass them as `ignoreShiftIds` to the eligibility check. */
export const exchangedShiftIds = (swap: {
  shiftId: string;
  offeredShiftId: string | null;
}): string[] => (swap.offeredShiftId ? [swap.shiftId, swap.offeredShiftId] : [swap.shiftId]);

/** One live request per shift and kind. */
export function liveConflict(
  others: readonly { shiftId: string; kind: string; state: string }[],
  shiftId: string,
  kind: SwapKind,
): boolean {
  return others.some((o) => o.shiftId === shiftId && o.kind === kind && isLive(o.state));
}

/**
 * Other live requests that name a shift this move changed hands (as the shift or as the offered
 * one): their asker no longer holds it, so they are closed with the move.
 */
export function supersededIds(
  swap: { id: string; shiftId: string; offeredShiftId: string | null },
  others: readonly {
    id: string;
    shiftId: string;
    offeredShiftId: string | null;
    state: string;
  }[],
): string[] {
  const touched = new Set(exchangedShiftIds(swap));
  return others
    .filter(
      (o) =>
        o.id !== swap.id &&
        isLive(o.state) &&
        (touched.has(o.shiftId) || (o.offeredShiftId !== null && touched.has(o.offeredShiftId))),
    )
    .map((o) => o.id);
}

/** The asker or the named taker of a request. */
export const isParty = (
  swap: { fromStaffId: string | null; toStaffId: string | null },
  staffId: string,
): boolean => swap.fromStaffId === staffId || swap.toStaffId === staffId;

/**
 * A manager may not decide a request they are part of (nobody approves or rejects their own; a
 * second manager does). True when the manager is the asker or the taker.
 */
export const managerIsParty = isParty;

/** A Postgres unique violation (code 23505), also when the driver's error is wrapped. */
export function isUniqueViolation(e: unknown, depth = 0): boolean {
  if (typeof e !== "object" || e === null || depth > 3) return false;
  const err = e as { code?: unknown; cause?: unknown };
  return err.code === "23505" || isUniqueViolation(err.cause, depth + 1);
}

/** The refusals `assertCanWork` raises for a person who can't take a shift (not other failures). */
export const TAKER_REFUSAL_CODES: ReadonlySet<string> = new Set([
  "workforce_taker_on_leave",
  "workforce_taker_unavailable",
  "workforce_taker_has_overlap",
]);

export const isTakerRefusal = (code: string | undefined): boolean =>
  code !== undefined && TAKER_REFUSAL_CODES.has(code);
