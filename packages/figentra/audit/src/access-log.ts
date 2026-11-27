/**
 * The "who viewed my child's data" projection. Reads of sensitive records are
 * audit events (`record.viewed` / `record.exported`); this turns them into the
 * safety module's existing `AccessLogEntry` shape — the one type the family app
 * and the console access log already render — instead of a second log.
 */
import {
  guardianAccessView,
  type AccessLogEntry,
  type AccessResource,
  type Id,
  type Role,
} from "@academorix/domain";

import type { AuditTargetType } from "./actions";
import type { AuditEvent } from "./event";

/** Audit target types that map onto an access-log resource. */
export const ACCESS_RESOURCE_BY_TARGET: Partial<Record<AuditTargetType, AccessResource>> = {
  athlete: "profile",
  medical_card: "medical_card",
  document: "documents",
  incident: "incident",
  safeguarding_case: "safeguarding_case",
  pickup_person: "photos",
};

export const TARGET_BY_ACCESS_RESOURCE: Record<AccessResource, AuditTargetType> = {
  profile: "athlete",
  medical_card: "medical_card",
  photos: "pickup_person",
  documents: "document",
  incident: "incident",
  safeguarding_case: "safeguarding_case",
  // Academorix AI drafted from the child's data (the line names the member it drafted for).
  ai_draft: "athlete",
  // An owner or admin opened the team's match video (the line says so, without the video).
  video_match: "athlete",
};

/** Edits of these records also show in the access log (as "edit"). */
const EDIT_ACTIONS = new Set<string>([
  "medical_card.updated",
  "safeguarding_case.updated",
  "document.updated",
]);

export function toAccessLogEntry(e: AuditEvent): AccessLogEntry | null {
  const resource = ACCESS_RESOURCE_BY_TARGET[e.target.type];
  const athleteId = e.target.athleteId ?? (e.target.type === "athlete" ? e.target.id : null);
  if (!resource || !athleteId || !e.actor.userId || e.actor.role === "system") return null;
  const action: AccessLogEntry["action"] | null =
    e.action === "record.viewed"
      ? "view"
      : e.action === "record.exported"
        ? "export"
        : EDIT_ACTIONS.has(e.action)
          ? "edit"
          : null;
  if (!action) return null;
  return {
    id: e.id,
    athleteId: athleteId as Id<"athlete">,
    actorUserId: e.actor.userId,
    actorName: e.actor.name,
    actorRole: e.actor.role as Role,
    resource,
    action,
    at: e.occurredAt,
    reason: e.reason ?? "",
    eventId: (e.target.eventId ?? null) as Id<"event"> | null,
  };
}

/** Every access-log entry in a run of audit events (newest first). */
export function projectAccessLog(events: readonly AuditEvent[]): AccessLogEntry[] {
  return events
    .map(toAccessLogEntry)
    .filter((x): x is AccessLogEntry => x !== null)
    .sort((a, b) => b.at.localeCompare(a.at));
}

/** The guardian's slice — safeguarding reads withheld (domain rule, reused). */
export function guardianAccessLog(
  events: readonly AuditEvent[],
  athleteId: string,
): AccessLogEntry[] {
  return guardianAccessView(projectAccessLog(events), athleteId);
}
