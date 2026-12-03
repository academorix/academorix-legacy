/*
 * Ops > Support access and the home's support figure (boards OpsSupport and OpsHome, ACA-2638
 * client part): how many support grants are open now and when the next one ends. Pure. A grant
 * is the owner's timed permission; the sessions opened under it are counted by
 * support-sessions-page.ts (ACA-2638, ported by ACA-3951), so these figures count grants and say so.
 */

/** A grant ending within this many minutes is marked "Ends soon". */
export const ENDS_SOON_MINUTES = 60;

export interface GrantLike {
  expiresAt: string;
}

export interface SupportAccessFigure {
  /** Grants that have not expired at `now`. */
  open: number;
  /** When the soonest open grant ends; null when none is open. */
  nextEndsAt: string | null;
}

const endOf = (g: GrantLike): number => Date.parse(g.expiresAt);

/** The open grants and the soonest end among them. */
export function supportAccess(grants: readonly GrantLike[], now: number): SupportAccessFigure {
  let open = 0;
  let next: GrantLike | null = null;
  for (const g of grants) {
    const end = endOf(g);
    if (Number.isNaN(end) || end <= now) continue;
    open += 1;
    if (!next || end < endOf(next)) next = g;
  }
  return { open, nextEndsAt: next ? next.expiresAt : null };
}

/** Whether a grant ends within `ENDS_SOON_MINUTES` of `now` (and has not ended yet). */
export function endsSoon(g: GrantLike, now: number): boolean {
  const end = endOf(g);
  return !Number.isNaN(end) && end > now && end - now <= ENDS_SOON_MINUTES * 60_000;
}
