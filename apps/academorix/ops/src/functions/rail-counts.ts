import type { NavBadge } from "./nav.function.ts";
import { supportAccess, type GrantLike } from "./support-view.ts";

/*
 * The counts beside the rail items (board OpsRail: Leads, Support, Requirement reviews), pure.
 * Each number is read from what the operator reads already answer, never a guess: the leads list
 * (academies not paying yet), the support grants open at the time of the read, and the requirement
 * board's queue (`lib/requirements.ts`, the same count the Requirement reviews page shows). A
 * read that is not in yet, or that this operator may not make, gives no count, so the rail shows
 * nothing rather than a zero it does not know. Website approvals keep their own count
 * (`lib/website/waiting.ts`).
 */

/** The counts this module answers (every badge but Website approvals). */
export type RailCountKind = Exclude<NavBadge, "approvals">;

/** Beyond this the rail shows "99+": the page holds the exact number. */
export const RAIL_COUNT_CAP = 99;

export interface RailCountInput {
  /** The leads read's rows; null until read (or when it failed). */
  leads: readonly unknown[] | null;
  /** The support grants read; null until read (or when it failed). */
  grants: readonly GrantLike[] | null;
  /** When the grants were read (epoch ms): a grant open then counts. */
  grantsReadAt: number;
  /** The requirement board's queue count; null until its reads are in. */
  requirements: number | null;
}

export type RailCounts = Record<RailCountKind, number | null>;

/** Every rail count from the reads; null where a read is missing. */
export function railCounts(input: RailCountInput): RailCounts {
  return {
    leads: input.leads ? input.leads.length : null,
    support: input.grants ? supportAccess(input.grants, input.grantsReadAt).open : null,
    requirements: input.requirements,
  };
}

/** Whether a rail item shows a count: only a known number above zero. */
export const showsCount = (n: number | null | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n) && n > 0;

/**
 * The text in the rail chip: the number in the viewer's digits, or the cap with "+" beyond it;
 * null when nothing is shown (`showsCount`).
 */
export function railCountText(
  n: number | null | undefined,
  formatNumber: (n: number) => string,
): string | null {
  if (!showsCount(n)) return null;
  return n > RAIL_COUNT_CAP ? `${formatNumber(RAIL_COUNT_CAP)}+` : formatNumber(n);
}
