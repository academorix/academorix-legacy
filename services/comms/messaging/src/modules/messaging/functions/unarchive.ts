import type { Member } from "../../../database/entities/entities";

/*
 * ACA-449: a new message brings an archived conversation back. Archive is a member's own view
 * (`thread_members.archived_at`); when anyone posts in the thread, every member who archived it
 * sees it in their inbox again, as on the phone. Reactions, edits and read marks are not new
 * messages and leave the mark alone. The caller flushes the members with the message.
 */

/** Clear the archive mark of every member that has one; answers how many were cleared. */
export function unarchiveForNewMessage(members: readonly Pick<Member, "archivedAt">[]): number {
  let cleared = 0;
  for (const m of members)
    if (m.archivedAt) {
      m.archivedAt = null;
      cleared++;
    }
  return cleared;
}
