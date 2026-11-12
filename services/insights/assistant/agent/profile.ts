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
}

const FAMILY = new Set(["guardian", "parent_guardian"]);

export function profileOf(a: Pick<AuthData, "grants">): AgentProfile {
  return {
    staff: holdsStaffRole(a.grants),
    family: a.grants.some((g) => !!g.role && FAMILY.has(g.role)),
    athlete: a.grants.some((g) => g.role === "athlete"),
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
