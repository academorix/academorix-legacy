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

/**
 * Who may confirm a return (ACA-2769 k1 ADDITION 2 (b), CTO 1 Dec 2026), by the earlier end's
 * category:
 *   - `standard`: `guardians.manage` on every child the invite names (the existing confirm
 *     permission). For `left`, `account_deleted` and `deprovisioned` (the organization's identity
 *     provider, SSO / SCIM, ended the member's access: a directory sync, never an academy staff
 *     decision about the child; tenancy sso-members.ts), so it is treated like `left`.
 *   - `safeguarding`: for `removed` (a staff removal, possibly for safeguarding; the hold never says
 *     why) that permission PLUS one of `SAFEGUARDING_CONFIRM_PERMISSIONS` on every child: the DSL
 *     rota's keys. Owner / admin never hold them through "*" (restricted); an owner or admin with
 *     safeguarding oversight holds them through a `dsl` grant. Front desk alone never does.
 *   An unknown or missing category is `removed` (the strictest), as `earlierEndView` reads it.
 */
export type ReturnConfirmTier = "standard" | "safeguarding";

/**
 * The safety service's existing safeguarding keys that let a person confirm a `removed` return
 * (iam permissions.ts; held by the `dsl` role only, restricted, never implied by owner or admin).
 * Any one of them is enough, next to `guardians.manage`. Never a new key.
 */
export const SAFEGUARDING_CONFIRM_PERMISSIONS = [
  "safeguarding.cases.manage",
  "messages.oversee",
] as const;

/**
 * The categories a `standard` confirmation covers (`returnConfirmTier`); every other value (`removed`,
 * unknown, missing) needs the safeguarding tier. Also read by the account merge (account-merge.ts),
 * so a merge keeps the stricter of two open holds' categories.
 */
export const STANDARD_CONFIRM_CAUSES = [
  "left",
  "account_deleted",
  "deprovisioned",
] as const satisfies readonly GuardianEndCause[];

/**
 * The tier of a return's confirmation: `safeguarding` for `removed` or an unknown category,
 * `standard` for `left`, `account_deleted` and `deprovisioned`. With several categories (the
 * invite's snapshot and the hold open now) the strictest wins.
 *
 * @param causes - The earlier end's categories as stored (null = unknown).
 * @returns The tier.
 */
export function returnConfirmTier(...causes: readonly (string | null)[]): ReturnConfirmTier {
  if (!causes.length) return "safeguarding";
  return causes.every((c) => (STANDARD_CONFIRM_CAUSES as readonly (string | null)[]).includes(c))
    ? "standard"
    : "safeguarding";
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
