/*
 * Loyalty model (C-wallet-tickets): plain functions, no React, so a node test can read them.
 *
 * GATED. Loyalty has no contract at all: no stamps, no points, no reward, no read, no redeem (see
 * the report). Nothing here reads the server; the pieces take these facts as props and wait for
 * data. The academy sets the rules (how stamps and points are earned, what the reward is) and the
 * server decides when a reward is ready: `rewardReady` is the server's flag, never worked out here.
 *
 * What a loyalty card carries: the academy, stamps (earned of a goal), points (a balance and where
 * the next reward is) and the reward's name. It belongs to the family's shop account: NEVER a child
 * (no name, no character, no photo, no date of birth) and no surname. Points are a plain count and
 * not money; money is never drawn from here.
 */

/** The most stamp cells a card draws; a bigger goal reads as the count alone. */
export const MAX_STAMP_CELLS = 12;

export interface LoyaltyStamps {
  /** Stamps collected (a whole number, at least 0). */
  earned: number;
  /** Stamps for the reward (a whole number, at least 1). */
  goal: number;
}

export interface LoyaltyPoints {
  /** The balance (a whole number, at least 0). */
  balance: number;
  /** The balance at which the next reward unlocks, or null when the academy has no points reward. */
  nextRewardAt: number | null;
}

/** The facts a loyalty card shows. Nothing else is ever drawn on it. */
export interface LoyaltyFacts {
  academyName: string;
  /** Null when the academy runs no stamp card. */
  stamps: LoyaltyStamps | null;
  /** Null when the academy runs no points. */
  points: LoyaltyPoints | null;
  /** The server says a reward can be used now. */
  rewardReady: boolean;
  /** The reward as the academy names it ("Free water bottle"), or null. */
  rewardTitle: string | null;
}

const whole = (n: number, min: number): number =>
  Number.isFinite(n) ? Math.max(min, Math.floor(n)) : min;

/** Choose the facts from whatever the caller has; the output has only these keys. */
export function loyaltyFacts(input: {
  academyName: string;
  stamps?: { earned: number; goal: number } | null;
  points?: { balance: number; nextRewardAt?: number | null } | null;
  rewardReady?: boolean;
  rewardTitle?: string | null;
}): LoyaltyFacts {
  return {
    academyName: input.academyName,
    stamps: input.stamps
      ? { earned: whole(input.stamps.earned, 0), goal: whole(input.stamps.goal, 1) }
      : null,
    points: input.points
      ? {
          balance: whole(input.points.balance, 0),
          nextRewardAt:
            input.points.nextRewardAt == null ? null : whole(input.points.nextRewardAt, 1),
        }
      : null,
    rewardReady: input.rewardReady === true,
    rewardTitle: input.rewardTitle ?? null,
  };
}

/** Nothing earned yet: the card shows its empty state. */
export function loyaltyIsEmpty(facts: LoyaltyFacts): boolean {
  const stamps = facts.stamps?.earned ?? 0;
  const points = facts.points?.balance ?? 0;
  return stamps === 0 && points === 0 && !facts.rewardReady;
}

/** One cell per stamp of the goal (up to `MAX_STAMP_CELLS`), filled for each stamp earned. */
export function stampCells(stamps: LoyaltyStamps): boolean[] {
  const count = Math.min(stamps.goal, MAX_STAMP_CELLS);
  const filled = Math.min(stamps.earned, stamps.goal);
  // A goal bigger than the cells drawn shows the share earned, so the row still tells the truth.
  const lit = stamps.goal <= MAX_STAMP_CELLS ? filled : Math.floor((filled / stamps.goal) * count);
  return Array.from({ length: count }, (_, i) => i < lit);
}

/** Stamps still to collect (never below zero). */
export const stampsToGo = (stamps: LoyaltyStamps): number =>
  Math.max(0, stamps.goal - stamps.earned);

/** Points still to earn for the next reward, or null when there is none to aim at. */
export function pointsToGo(points: LoyaltyPoints): number | null {
  return points.nextRewardAt === null ? null : Math.max(0, points.nextRewardAt - points.balance);
}

/** The ring's fill, 0 to 100, toward the next reward; 0 when there is none to aim at. */
export function pointsPercent(points: LoyaltyPoints): number {
  if (points.nextRewardAt === null) return 0;
  return Math.max(0, Math.min(100, Math.round((points.balance / points.nextRewardAt) * 100)));
}
