/**
 * @file guardian-return-rule.ts
 * @description The pure rules of a guardian's return after their access to an academy ended
 * (ACA-2769 b1, SAFEGUARDING). No I/O: member-access-end.ts, core.ts and invites.ts read the facts
 * and apply the answer; guardian-return-rule.test.ts pins every branch.
 *
 * When identity ends a person's access (removed, left, their organization took it away, or they
 * deleted their account), people
 * ends every guardian link they hold in the academy and opens a return hold. While the hold is open:
 *   - no link of theirs can become `active` or `pending_confirmation` (a trigger turns it into
 *     `pending_claim`, migration 32), whatever path wrote it;
 *   - an invite made for them waits (`awaiting_readmission`): no email, no usable token;
 *   - staff confirm it after seeing the earlier end's DATE and CATEGORY only, never a detail;
 *   - accepting the confirmed invite closes the hold, and only then may identity make the family
 *     membership active again (`readmittedAt`).
 *
 * Purpose: one place for the categories, the confirmation view and the gates.
 * Boundary: pure; no name, address, child or free-text reason enters or leaves.
 * Governing contract: Linear ACA-2769; AGENTS.md rule 10; services/academy/people/AGENTS.md.
 */

/**
 * Why the person's access ended: the category staff see, never the detail behind it.
 * `account_deleted` (ACA-2769 c1, CTO ruling 1 Dec 2026) is its own category, never folded into
 * `left` or `deprovisioned`: staff confirming a later return see the truth.
 */
export type GuardianEndCause = "removed" | "left" | "deprovisioned" | "account_deleted";

/** Every category, in the order migration 33's CHECKs list them. */
export const GUARDIAN_END_CAUSES = [
  "removed",
  "left",
  "deprovisioned",
  "account_deleted",
] as const satisfies readonly GuardianEndCause[];

/** Whether a value is one of the categories. */
export function isGuardianEndCause(v: unknown): v is GuardianEndCause {
  return typeof v === "string" && (GUARDIAN_END_CAUSES as readonly string[]).includes(v);
}

/** The status an invite made for a held person takes: no email, no usable token. */
export const AWAITING_READMISSION = "awaiting_readmission";

/** The link statuses a return hold never lets a link take (they grant, or become granting). */
export const GRANTING_LINK_STATUSES = ["active", "pending_confirmation"] as const;

/** The earlier end, as the confirmation shows it: a date (YYYY-MM-DD, UTC) and a category. */
export interface EarlierEndView {
  /** The day the access ended (YYYY-MM-DD, UTC); never a time. */
  on: string;
  category: GuardianEndCause;
}

/**
 * The confirmation's view of the earlier end. A time becomes its day; an unknown category reads
 * `removed` (the strictest), so staff are never shown a value the store did not hold as a category.
 */
export function earlierEndView(endedAt: Date, cause: string | null): EarlierEndView {
  return {
    on: endedAt.toISOString().slice(0, 10),
    category: isGuardianEndCause(cause) ? cause : "removed",
  };
}

/** What gates an invite while its person's return is held. */
export interface ReturnGateFacts {
  /** The person has an open return hold in the academy. */
  held: boolean;
  /** When staff confirmed this invite's return, or null. */
  confirmedAt: Date | null;
}

/**
 * Whether an invite may be sent, resent, confirmed on paper or accepted: always when the person's
 * return is not held; while it is, only once staff confirmed the return on this invite.
 */
export function returnGateOpen(f: ReturnGateFacts): boolean {
  return !f.held || f.confirmedAt !== null;
}
