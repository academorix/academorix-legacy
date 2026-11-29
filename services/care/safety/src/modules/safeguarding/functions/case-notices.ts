import { caseUpdatedIntents, type Iso, type NotificationIntent } from "@academorix/domain";

/*
 * A safeguarding case was updated (notification gap NL7). SPECIAL CATEGORY. Pure, so the rules are
 * tested on their own; `console.ts` hands the intents over after the update committed.
 *
 * Who hears it: exactly the people who may read the case — the DSL rota, the person it is
 * assigned to and the readers a DSL added — minus the person who made the update. Nobody else:
 *   - the raiser is told only when they are one of those readers in their own right (a raiser who
 *     isn't on the rota can't read the case back, so they are never told it moved);
 *   - owner / admin hear nothing unless the rota added them.
 * What it says: "A case was updated" and the case id. No child (no athlete id either), no
 * reference, status, severity, category, note, reader or evidence. The kind is mandatory
 * (in-app + push + email), and its email is the kind-only staff notice. Nothing reaches analytics.
 */

export interface CaseReaders {
  caseId: string;
  version: number;
  raisedBy: string;
  assignedTo: string | null;
  readers: readonly string[];
}

export function caseUpdateRecipients(
  c: CaseReaders,
  rotaUserIds: readonly string[],
  actorUserId: string,
): string[] {
  const allowed = new Set([...rotaUserIds, ...(c.assignedTo ? [c.assignedTo] : []), ...c.readers]);
  return [...allowed].filter((u) => !!u && u !== actorUserId);
}

export function caseUpdateNotices(
  c: CaseReaders,
  rotaUserIds: readonly string[],
  actorUserId: string,
  at: Iso,
): NotificationIntent[] {
  return caseUpdatedIntents({
    caseId: c.caseId,
    version: c.version,
    recipientUserIds: caseUpdateRecipients(c, rotaUserIds, actorUserId),
    at,
  });
}
