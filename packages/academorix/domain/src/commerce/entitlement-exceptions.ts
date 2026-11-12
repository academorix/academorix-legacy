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
 * One exception per fact: the key is `conflict:<event>:<athlete>` or `unresolved:<booking>`, so a
 * second device, a replay or a rerun of the sweep finds the open one and adds nothing.
 */

export type EntitlementExceptionKind = "attendance_conflict" | "unresolved_reservation";
export const ENTITLEMENT_EXCEPTION_KINDS: readonly EntitlementExceptionKind[] = [
  "attendance_conflict",
  "unresolved_reservation",
];

export type EntitlementExceptionResolution = "keep" | "corrected" | "release" | "forfeit";

/** What staff may answer to each kind. */
export const EXCEPTION_RESOLUTIONS: Readonly<
  Record<EntitlementExceptionKind, readonly EntitlementExceptionResolution[]>
> = {
  attendance_conflict: ["keep", "corrected"],
  unresolved_reservation: ["release", "forfeit"],
};

export const entitlementExceptionKeys = {
  conflict: (eventId: string, athleteId: string) => `conflict:${eventId}:${athleteId}`,
  unresolved: (bookingId: string) => `unresolved:${bookingId}`,
} as const;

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
