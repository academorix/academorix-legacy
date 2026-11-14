/*
 * Spec 058 §5.4–§5.5, E.28 / E.31 — the exceptions queue beside the extras: things about session
 * units that a person must look at. Pure rules; commerce stores them in `entitlement_exceptions`.
 *
 *   attendance_conflict     two devices recorded different marks for the same athlete and session,
 *                           or a mark arrived after the register was confirmed (offline sync). The
 *                           register keeps one mark, so units move once; staff check it and either
 *                           keep it or correct the register (attendance's correctMark).
 *   unresolved_reservation  a reservation still waits 24 h after its session ended and no register
 *                           was submitted. It is never forfeited silently: staff release it (the
 *                           family keeps the units) or forfeit it (a no-show).
 *
 *   payg_held               (owner decision D6, 2026-11-14) a pay-as-you-go session was used or
 *                           forfeited while the academy was paused (read-only, unpaid, suspended).
 *                           Nothing is billed by itself: staff invoice it or waive it (with a
 *                           reason) once billing resumes.
 *   pack_reversed           a session pack's money went back (refund, lost or accepted dispute)
 *                           after some of its credits were used or booked. The unused credits were
 *                           taken back; staff look at the ones that couldn't be and keep the result.
 *   payment_pending         an online pay-as-you-go booking was still waiting for its payment when the
 *                           register marked the athlete: nothing was consumed, forfeited or charged.
 *                           Staff take the payment at the desk (or not) and keep the result.
 *
 * One exception per fact: the key is `conflict:<event>:<athlete>`, `unresolved:<booking>`,
 * `payg_held:<booking>` or `pack_reversed:<grant>`, so a second device, a replay or a rerun of the
 * sweep finds the existing one and adds nothing.
 */

export type EntitlementExceptionKind =
  | "attendance_conflict"
  | "unresolved_reservation"
  | "payg_held"
  | "pack_reversed"
  | "payment_pending";
export const ENTITLEMENT_EXCEPTION_KINDS: readonly EntitlementExceptionKind[] = [
  "attendance_conflict",
  "unresolved_reservation",
  "payg_held",
  "pack_reversed",
  "payment_pending",
];

/**
 * `withdrawn` is the system's own: the fact went away (a correction released a held session), so
 * no staff member decided it. Staff never choose it.
 */
export type EntitlementExceptionResolution =
  | "keep"
  | "corrected"
  | "release"
  | "forfeit"
  | "invoice"
  | "waive"
  | "withdrawn";

/** What staff may answer to each kind. */
export const EXCEPTION_RESOLUTIONS: Readonly<
  Record<EntitlementExceptionKind, readonly EntitlementExceptionResolution[]>
> = {
  attendance_conflict: ["keep", "corrected"],
  unresolved_reservation: ["release", "forfeit"],
  payg_held: ["invoice", "waive"],
  pack_reversed: ["keep"],
  payment_pending: ["keep"],
};

export const entitlementExceptionKeys = {
  conflict: (eventId: string, athleteId: string) => `conflict:${eventId}:${athleteId}`,
  unresolved: (bookingId: string) => `unresolved:${bookingId}`,
  paygHeld: (bookingId: string) => `payg_held:${bookingId}`,
  packReversed: (grantId: string) => `pack_reversed:${grantId}`,
  paymentPending: (bookingId: string) => `payment_pending:${bookingId}`,
} as const;

/**
 * Credits to take back from a pack lot whose money went back: the share of the lot's own invoice
 * line that was returned, rounded UP (a part refund never leaves a free session behind), never
 * more than the lot. `returnedMinor` is what went back for THAT line, `paidMinor` the line's gross.
 */
export function packUnitsOwedBack(input: {
  lotUnits: number;
  returnedMinor: number;
  paidMinor: number;
}): number {
  const { lotUnits, returnedMinor, paidMinor } = input;
  if (lotUnits <= 0 || returnedMinor <= 0 || paidMinor <= 0) return 0;
  if (returnedMinor >= paidMinor) return lotUnits;
  return Math.min(lotUnits, Math.ceil((lotUnits * returnedMinor) / paidMinor));
}

/** Hours after a session's end before a reservation with no register goes to the queue. */
export const UNRESOLVED_AFTER_HOURS = 24;

/** Why a resolution can't be applied; null = it can. The reason is mandatory (audit, AC-11). */
export function exceptionResolutionBlocker(
  kind: EntitlementExceptionKind,
  status: "open" | "resolved",
  resolution: string,
  reason: string | null | undefined,
): string | null {
  if (status !== "open") return "This exception is already resolved";
  if (!EXCEPTION_RESOLUTIONS[kind].includes(resolution as EntitlementExceptionResolution))
    return `Choose one of: ${EXCEPTION_RESOLUTIONS[kind].join(", ")}`;
  if ((reason?.trim().length ?? 0) < 5)
    return "Give a reason (at least 5 characters) — it goes in the audit log";
  return null;
}

/**
 * Two marks disagree when both are known and differ. The same mark recorded twice (two coaches
 * both tapped "present") is not a conflict: it consumes once and needs nobody.
 */
export const marksConflict = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a !== b;

/**
 * The part of a refund (or a lost dispute) that belongs to one invoice line. A refund tied to a
 * return of a line belongs to that line only; one with no line (an amount on the whole invoice) is
 * shared by the lines in proportion to their gross, rounded down so the shares never exceed it.
 */
export function lineShareOfReturn(input: {
  amountMinor: number;
  /** The line a return named; null = the whole invoice. */
  returnLineId: string | null;
  lineId: string;
  lineGrossMinor: number;
  invoiceGrossMinor: number;
}): number {
  const { amountMinor, returnLineId, lineId, lineGrossMinor, invoiceGrossMinor } = input;
  if (amountMinor <= 0 || lineGrossMinor <= 0) return 0;
  if (returnLineId !== null)
    return returnLineId === lineId ? Math.min(amountMinor, lineGrossMinor) : 0;
  if (invoiceGrossMinor <= 0) return 0;
  return Math.min(lineGrossMinor, Math.floor((amountMinor * lineGrossMinor) / invoiceGrossMinor));
}
