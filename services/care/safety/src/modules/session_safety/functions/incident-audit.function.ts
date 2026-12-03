/**
 * @file incident-audit.function.ts
 * @description The audit entry of a reported incident (ACA-4009 h2). Its `target.label` is the
 * neutral "Incident record", never the kind: "injury" or "illness" is child health data, and a
 * label is stored in the chain and read (and once searched) by `audit.view` readers. The incident
 * id is the target id; the kind and the concussion flag sit in the special-category diff only,
 * masked unless the reader holds `audit.reveal_special`.
 *
 * Purpose: one builder `reportIncident` writes, testable without a database.
 * Boundary: ids, the scope path and the report's words in; an `AuditInput` out. No I/O.
 * Runtime: any (pure).
 * Governing contract: Linear ACA-4009 (wave h2), after ACA-4003's neutral medical labels.
 */
import type { AuditInput } from "#lib/audit";

/** The one label an incident's audit entry carries, whatever its kind. */
export const NEUTRAL_INCIDENT_AUDIT_LABEL = "Incident record";

/** What `reportIncident` knows when it records the report. */
export interface IncidentReportedFacts {
  incidentId: string;
  athleteId: string;
  scopePath: string;
  /** The incident kind (`injury`, `illness`, …): diff only, special category. */
  kind: string;
  suspectedConcussion: boolean;
  eventId: string | null;
  idempotencyKey: string | null;
}

/** The `incident.reported` audit entry: neutral label, the kind only in the special diff. */
export function incidentReportedAudit(f: IncidentReportedFacts): AuditInput {
  return {
    action: "incident.reported",
    scopePath: f.scopePath,
    target: {
      type: "incident",
      id: f.incidentId,
      label: NEUTRAL_INCIDENT_AUDIT_LABEL,
      athleteId: f.athleteId,
      eventId: f.eventId,
    },
    changes: [
      { field: "kind", after: f.kind, class: "special" },
      { field: "suspectedConcussion", after: f.suspectedConcussion, class: "special" },
    ],
    idempotencyKey: f.idempotencyKey,
  };
}
