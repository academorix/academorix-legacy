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
  // ACA-2718: the person a chat sender's live link names, for a turn on that chat (read-only).
  "ai.channel.linked_member",
  // ACA-2718: the same person's write session, asked only for a write they approved with the chat's
  // button after a step-up in the last ten minutes (assistant channels/link.ts, channels/brain.ts).
  "ai.channel.approved_write",
] as const;

/**
 * The one purpose whose AuthData is issued without the read-only mark: an approved, stepped-up
 * write from a linked chat. Every other purpose reads only (lib/read-only.ts refuses it a write).
 */
export const WRITE_PURPOSES: readonly string[] = ["ai.channel.approved_write"];

/** Whether the AuthData for this purpose is read-only (every purpose but `WRITE_PURPOSES`). */
export const memberAuthReadOnly = (purpose: string): boolean => !WRITE_PURPOSES.includes(purpose);

/** The system name the issue is audited under. */
export const memberAuthSystem = (purpose: string): string =>
  purpose.startsWith("ai.channel.")
    ? "Academorix Assistant chat channel"
    : "Academorix AI workflows";

/**
 * Why a request is refused, or null when it may be served. A write purpose needs the one-use grant
 * the assistant made for the pressed confirmation (redeemed before anything is issued, verify D2);
 * a read purpose never takes one.
 */
export function memberAuthRefusal(
  purpose: string,
  callerHasAuth: boolean,
  hasGrant = false,
): string | null {
  if (callerHasAuth) return "member AuthData is for system jobs only";
  if (!(MEMBER_AUTH_PURPOSES as readonly string[]).includes(purpose)) return "unknown purpose";
  if (WRITE_PURPOSES.includes(purpose) && !hasGrant) return "an approved write needs its grant";
  if (!WRITE_PURPOSES.includes(purpose) && hasGrant) return "a grant is for an approved write only";
  return null;
}
