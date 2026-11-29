/*
 * identity.memberAuthData's guard (member-auth.ts, plan 2026-11-11 C10), the pure part: only a
 * system job (no AuthData on the call) may ask, and only for an allow-listed purpose.
 */

export const MEMBER_AUTH_PURPOSES = [
  "ai.workflow.coach_brief",
  "ai.workflow.family_weekly",
  // Phase 4: operator-triggered term report drafts, as each coach (assistant workflows/term-reports.ts).
  "ai.workflow.term_report",
  // The morning brief (ACA-2736, assistant brief/runner.ts): read-only, as each member who asked.
  "ai.brief.morning",
] as const;

/** Why a request is refused, or null when it may be served. */
export function memberAuthRefusal(purpose: string, callerHasAuth: boolean): string | null {
  if (callerHasAuth) return "member AuthData is for system jobs only";
  if (!(MEMBER_AUTH_PURPOSES as readonly string[]).includes(purpose)) return "unknown purpose";
  return null;
}
