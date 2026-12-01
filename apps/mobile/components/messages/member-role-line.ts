/*
 * Who may read a member's role line in a conversation's member list, pure (no React) so it is tested
 * without React Native.
 *
 * The server's line for a member names the child a guardian belongs to ("Adam's guardian") or a coach's
 * team ("Head coach · U10 Boys"). A family never sees other children's details (AGENTS.md PII table), so
 * the line is shown to staff only. A family viewer sees their own line, and for any other guardian the
 * plain word "Guardian"; for anyone else nothing.
 *
 * Who the viewer is comes from what the thread read already says: the viewer's own entry in `members`
 * carries the server's `kind`, and `oversight` is the server's flag for a safeguarding reader (staff by
 * definition). Nothing is recomputed from client input. A viewer who is in neither (not expected from
 * the server) is treated as a family: the line stays hidden. The new-message preview applies the same
 * rule to the planned members (the server plans the caller in), with `oversight: false`; the session's
 * staff profile is never used, since a coach writing about their own child is a guardian there.
 */
import type { ThreadDetail, ThreadMemberView } from "@academorix/api";

/** True when the server reads the viewer as staff in this thread (a member of kind staff, or oversight). */
export function viewerIsStaff(
  thread: Pick<ThreadDetail, "members" | "oversight">,
  meId: string,
): boolean {
  if (thread.oversight) return true;
  return thread.members.some((m) => m.userId === meId && m.kind === "staff");
}

/**
 * What to print under a member's name: the server's line, the word "Guardian" (the caller translates the
 * `guardian` result) or nothing.
 */
export type MemberRoleLine =
  | { kind: "detail"; text: string }
  | { kind: "guardian" }
  | { kind: "none" };

export function memberRoleLine(
  member: Pick<ThreadMemberView, "userId" | "kind" | "detail">,
  meId: string,
  staffViewer: boolean,
): MemberRoleLine {
  const hasDetail = member.detail.trim() !== "";
  if (staffViewer || member.userId === meId)
    return hasDetail ? { kind: "detail", text: member.detail } : { kind: "none" };
  return member.kind === "guardian" ? { kind: "guardian" } : { kind: "none" };
}
