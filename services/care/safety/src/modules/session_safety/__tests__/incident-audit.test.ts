/**
 * @file incident-audit.test.ts
 * @description The reported incident's audit entry (ACA-4009 h2), pure: the label is the neutral
 * "Incident record" for every kind, the incident id is the target id, and the kind (with the
 * concussion flag) appears only in the special-category diff, never in the label or as an
 * internal-class change a plain `audit.view` reader sees.
 *
 * Purpose: pin `incidentReportedAudit`, which `reportIncident` publishes inside its transaction.
 * Boundary: test-only; made-up ids, no I/O.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-4009 (wave h2).
 */
import { INCIDENT_KINDS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  NEUTRAL_INCIDENT_AUDIT_LABEL,
  incidentReportedAudit,
} from "../functions/incident-audit.function";

const facts = (kind: string) => ({
  incidentId: "inc_TestIncident01",
  athleteId: "ath_TestAthlete01",
  scopePath: "root.north",
  kind,
  suspectedConcussion: true,
  eventId: "evt_TestSession01",
  idempotencyKey: "idem-1",
});

describe("incident audit label (ACA-4009 h2)", () => {
  it.each([...INCIDENT_KINDS])(
    "a %s report is labelled 'Incident record', the kind only in the special diff",
    (kind) => {
      const entry = incidentReportedAudit(facts(kind));
      expect(entry.action).toBe("incident.reported");
      expect(entry.target).toEqual({
        type: "incident",
        id: "inc_TestIncident01",
        label: NEUTRAL_INCIDENT_AUDIT_LABEL,
        athleteId: "ath_TestAthlete01",
        eventId: "evt_TestSession01",
      });
      expect(NEUTRAL_INCIDENT_AUDIT_LABEL).toBe("Incident record");
      // The kind never reaches the label, whatever its words.
      expect(JSON.stringify(entry.target)).not.toContain(kind);
      expect(entry.changes).toEqual([
        { field: "kind", after: kind, class: "special" },
        { field: "suspectedConcussion", after: true, class: "special" },
      ]);
      // No change entry of this report is readable without audit.reveal_special.
      expect(entry.changes!.every((c) => c.class === "special")).toBe(true);
    },
  );
});
