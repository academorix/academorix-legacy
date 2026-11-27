/*
 * Set-up mode, decided once per page visit (R1-45; CTO 27 Nov, ui.md 5g.13: no layout shift).
 *
 * The set-up strip sits above the top bar on every page, and the role home shows the set-up card
 * and the taller band in set-up mode: if either followed the readiness read live, its answer would
 * push painted content down. So the console takes one decision per page visit (the academy and the
 * path; a new page is a new visit) and every part reads that one decision (`setup-visit.tsx`):
 *
 *   - The first visit of the console's life waits for the read, at most the boot wait, behind the
 *     console's loading screen: the shell first paints with the strip already in place or not.
 *   - Later visits take the answer the read already holds, in the same render as the new page.
 *     If the read is out (an academy switch), the visit waits for it at most the boot wait and,
 *     past that, stays out of set-up mode for this visit.
 *   - Once taken, a visit's decision never changes: going live (or a slow answer) shows on the
 *     next page. Meanwhile the set-up guide at the rail's foot, outside the page, follows the
 *     read live, so the way to finish set-up is always there.
 *
 * Pure TypeScript, tested by `setup-visit-model.test.ts` under node:test.
 */

export interface SetupVisit {
  /** The page visit this is for (`setupVisitKey`). */
  visit: string;
  /** Counts visits, so a wait that ran out on an earlier visit never closes this one. */
  n: number;
  /** Set-up mode on this visit; null until the read answers or the wait runs out (then false). */
  decided: boolean | null;
  /** A visit has been decided: the console's first paint may happen. */
  booted: boolean;
}

/** A page visit: the academy and the path (a query string, such as `?home=`, is the same visit). */
export function setupVisitKey(tenantId: string | null, pathname: string): string {
  return `${tenantId ?? ""}|${pathname}`;
}

/**
 * The state after this render. A new visit takes the read's answer if it has one; an open visit
 * takes it when it comes, or false once its wait ran out (`waitedFor` is the visit number whose
 * wait ran out); a decided visit never changes. Returns `prev` itself when nothing changed.
 */
export function nextSetupVisit(
  prev: SetupVisit | null,
  input: {
    visit: string;
    /** The read has answered (or is not made for this person) and the session is ready. */
    settled: boolean;
    active: boolean;
    waitedFor: number | null;
  },
): SetupVisit {
  const fresh = !prev || prev.visit !== input.visit;
  const n = fresh ? (prev ? prev.n + 1 : 0) : prev.n;
  const kept = fresh ? null : prev.decided;
  const decided =
    kept !== null ? kept : input.settled ? input.active : input.waitedFor === n ? false : null;
  const booted = (prev?.booted ?? false) || decided !== null;
  if (!fresh && prev && decided === prev.decided && booted === prev.booted) return prev;
  return { visit: input.visit, n, decided, booted };
}
