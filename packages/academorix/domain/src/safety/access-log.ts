/**
 * "Who viewed my child's data": every staff read of a child's profile, medical
 * card, photos or safeguarding record is an access-log entry the guardian can
 * see. Sensitive resources require a stated reason.
 */
import type { Id, Iso } from "../core/ids";
import type { Role } from "../people/people";

export type AccessResource =
  | "profile"
  | "medical_card"
  | "photos"
  | "documents"
  | "incident"
  | "safeguarding_case"
  /** Academorix AI drafted from the child's data for a member (phase 4 access-log line). */
  | "ai_draft"
  /** An owner or admin opened the child's team's match video (`video.teamAccess.ownerAdminView`). */
  | "video_match";

export const ACCESS_RESOURCE_LABELS: Record<AccessResource, string> = {
  profile: "Profile",
  medical_card: "Medical card",
  photos: "Photos",
  documents: "Documents",
  incident: "Incident report",
  safeguarding_case: "Safeguarding record",
  ai_draft: "Academorix AI draft",
  video_match: "Team match video",
};

export type AccessAction = "view" | "edit" | "export";

export interface AccessLogEntry {
  id: string; // acc_…
  athleteId: Id<"athlete">;
  actorUserId: Id<"user">;
  actorName: string;
  actorRole: Role;
  resource: AccessResource;
  action: AccessAction;
  at: Iso;
  reason: string;
  /** The session that opened the medical window, when there was one. */
  eventId: Id<"event"> | null;
}

/** Resources whose access must carry a reason (a session, a case, a request). */
export const REASON_REQUIRED: readonly AccessResource[] = [
  "medical_card",
  "incident",
  "safeguarding_case",
  "documents",
];

export function validateAccessReason(resource: AccessResource, reason: string): string | null {
  if (REASON_REQUIRED.includes(resource) && reason.trim().length < 3)
    return `Opening a ${ACCESS_RESOURCE_LABELS[resource].toLowerCase()} needs a reason`;
  return null;
}

/**
 * What a guardian sees. Safeguarding-case reads are withheld from the family
 * view: disclosing them could tip off an alleged abuser in the household.
 */
export function guardianAccessView(
  entries: readonly AccessLogEntry[],
  athleteId: string,
): AccessLogEntry[] {
  return entries
    .filter((e) => e.athleteId === athleteId && e.resource !== "safeguarding_case")
    .sort((a, b) => b.at.localeCompare(a.at));
}

export interface AccessSummaryRow {
  actorUserId: string;
  actorName: string;
  actorRole: Role;
  count: number;
  lastAt: Iso;
  resources: AccessResource[];
}

export function summarizeAccess(entries: readonly AccessLogEntry[]): AccessSummaryRow[] {
  const by = new Map<string, AccessSummaryRow>();
  for (const e of entries) {
    const row = by.get(e.actorUserId) ?? {
      actorUserId: e.actorUserId,
      actorName: e.actorName,
      actorRole: e.actorRole,
      count: 0,
      lastAt: e.at,
      resources: [],
    };
    row.count++;
    if (e.at > row.lastAt) row.lastAt = e.at;
    if (!row.resources.includes(e.resource)) row.resources.push(e.resource);
    by.set(e.actorUserId, row);
  }
  return [...by.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
