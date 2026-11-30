import { AI_TOOL_PERMISSION, aiAllows, type AiPermissionId } from "@academorix/domain";

import type { AuthData } from "../../../lib/auth-data";
import { holdsStaffRole } from "../../../lib/staff-role";

/*
 * Which tools the agent offers this caller (docs/plans/ai-assistant-phases-2026-11-11.md item 1).
 * Decided on the server from the caller's own grants (AuthData), never from a client field
 * ("persona is presentation"). This only narrows what the model is offered: every tool still
 * calls the owning service AS THE CALLER, which applies its own permission checks — a tool a
 * caller should not have would answer them not_found / permission_denied anyway. Pure.
 */

export interface AgentProfile {
  /** Holds a staff role (coach, admin, front desk …): schedule, sessions, teams. */
  staff: boolean;
  /** A guardian: their children, the family's week, billing and bookings. */
  family: boolean;
  /** An athlete (an adult; under-18 athletes get no AI at all, minors.ts). */
  athlete: boolean;
  /** Phase 4: coaches a team (head coach or coach): goals, plans, missed sessions, notes. */
  coach: boolean;
  /** Phase 4: an owner, admin or branch manager: the academy's trends and report write-ups. */
  owner: boolean;
  /** Phase 4: finance or front desk: overdue and unusual invoices, payment reminders. */
  finance: boolean;
  /**
   * The role tool set (ACA-2722): the front desk — today's sessions, trials, the check-in list,
   * booking a trial and registering a lead.
   */
  frontdesk: boolean;
}

const FAMILY = new Set(["guardian", "parent_guardian"]);
const COACH = new Set(["head_coach", "coach"]);
const OWNER = new Set(["owner", "admin", "branch_manager"]);
const FINANCE = new Set(["finance", "front_desk"]);
const FRONT_DESK = new Set(["front_desk"]);

/** No audience at all (tests and the minors rule start from it). */
export const NO_PROFILE: AgentProfile = {
  staff: false,
  family: false,
  athlete: false,
  coach: false,
  owner: false,
  finance: false,
  frontdesk: false,
};

/**
 * The caller's profile from their own grants. `minorAthlete` (the caller is an athlete under 18,
 * minors.ts) empties it: no tool at all, whatever else they hold (the chat refuses them first).
 */
export function profileOf(
  a: Pick<AuthData, "grants">,
  o: { minorAthlete?: boolean } = {},
): AgentProfile {
  if (o.minorAthlete) return { ...NO_PROFILE };
  const has = (set: ReadonlySet<string>) => a.grants.some((g) => !!g.role && set.has(g.role));
  return {
    staff: holdsStaffRole(a.grants),
    family: has(FAMILY),
    athlete: a.grants.some((g) => g.role === "athlete"),
    coach: has(COACH),
    owner: has(OWNER),
    finance: has(FINANCE),
    frontdesk: has(FRONT_DESK),
  };
}

export type ToolAudience = keyof AgentProfile;

/** Whether a tool for these audiences is offered to this profile. */
export const offered = (p: AgentProfile, audiences: readonly ToolAudience[]): boolean =>
  audiences.some((x) => p[x]);

/**
 * Layer 3 of AI permissions (plan ai-full-scope §14, permissions.ts): keep only the tools the
 * person's AI permissions allow, before the model sees a tool. `allowed` is the resolved set
 * (academy ceiling ∩ the caller's role ∩ their choice); null while `ai.permissions` is off, when
 * the list stays exactly as it was. Applied after the grants filter, so it only ever narrows: a
 * tool the caller's grants lack never comes back. Pure.
 */
export function permittedTools<T extends { name: string }>(
  tools: readonly T[],
  allowed: ReadonlySet<AiPermissionId> | null,
): T[] {
  if (!allowed) return [...tools];
  return tools.filter((t) => aiAllows(allowed, AI_TOOL_PERMISSION, t.name));
}
