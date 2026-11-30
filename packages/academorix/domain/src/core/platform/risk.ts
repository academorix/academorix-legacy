/*
 * One risk scale (platform foundations F5, ADR 0054). Pure: no Encore, no I/O.
 *
 * Every permission key carries one level (`@academorix/iam`, `academorix/permission-risk.ts`), the
 * action catalogue (`apps/academorix/docs/src/internal/api/actions.json`) shows the level of each endpoint, and an AI tool may be
 * generated only for a level its kind allows. The level names follow the sister framework's L0 to
 * L4 so a later move stays mechanical; the AI kinds (read, draft, act) are ours.
 *
 * Nothing reads a level at run time yet: the policy waits for the owner's yes (owner item O3).
 */

import type { AiPermissionKind } from "../ai/ai-permissions";

export type ActionRisk = "L0" | "L1" | "L2" | "L3" | "L4";

export const RISK_LEVELS: readonly ActionRisk[] = ["L0", "L1", "L2", "L3", "L4"];

/** What each level means, for reviewers and the catalogue report. */
export const RISK_MEANING: Readonly<Record<ActionRisk, string>> = {
  L0: "Reads nothing personal, or only the caller's own records.",
  L1: "Reads other people's ordinary personal data, or a small self-service write.",
  L2: "An ordinary write inside the academy that a person can undo.",
  L3: "Money, access, mass messages, exports, outside publishing, or a change that is hard to undo.",
  L4: "Special-category data (medical, safeguarding, pickup people, message oversight), ownership, or revealing masked data.",
};

export const isActionRisk = (v: unknown): v is ActionRisk =>
  typeof v === "string" && (RISK_LEVELS as readonly string[]).includes(v);

export const riskRank = (level: ActionRisk): number => RISK_LEVELS.indexOf(level);

/** The highest level of a list; null for an empty list. */
export function maxRisk(levels: readonly ActionRisk[]): ActionRisk | null {
  let best: ActionRisk | null = null;
  for (const l of levels) if (best === null || riskRank(l) > riskRank(best)) best = l;
  return best;
}

/**
 * The highest level each AI kind may touch: a read answers from records up to L1, a draft is text
 * the person reviews up to L2, an act runs behind the approval card up to L2. L3 and L4 are never a
 * generated tool; if ever, a hand-written tool with a named approver.
 */
export const AI_KIND_MAX_RISK: Readonly<Record<AiPermissionKind, ActionRisk>> = {
  read: "L1",
  draft: "L2",
  act: "L2",
};

/** Whether an AI permission of `kind` may sit on an endpoint of `level`. */
export function riskAllowsAiKind(level: ActionRisk, kind: AiPermissionKind): boolean {
  return riskRank(level) <= riskRank(AI_KIND_MAX_RISK[kind]);
}

/** Whether a catalogue row of `level` may ever become a generated tool. Unknown level: never. */
export function generatedToolAllowed(level: ActionRisk | null): boolean {
  return level !== null && riskRank(level) <= riskRank("L2");
}
