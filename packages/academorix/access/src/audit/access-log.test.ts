import { createAuditLog, diffRecords, type AuditDraft } from "@academorix/audit";
import { describe, expect, it } from "vitest";

import { guardianAccessLog, projectAccessLog } from "./access-log";

const draft = (over: Partial<AuditDraft> = {}): AuditDraft => ({
  tenantId: "ten_falcons",
  scopePath: "falcons.dubai",
  actor: { userId: "usr_noor", personId: null, name: "Noor Admin", role: "admin" },
  action: "athlete.updated",
  target: { type: "athlete", id: "ath_adam", label: "Adam Haddad", athleteId: "ath_adam" },
  changes: diffRecords("athlete", { firstName: "Adam", level: 2 }, { firstName: "Adam", level: 3 }),
  reason: null,
  requestId: "req_1",
  idempotencyKey: "k1",
  ipHash: null,
  uaHash: null,
  occurredAt: "2026-09-01T10:00:00.000Z",
  ...over,
});

describe("access-log projection", () => {
  it("projects sensitive reads into AccessLogEntry and hides safeguarding reads from guardians", () => {
    const log = createAuditLog();
    log.append(
      draft({
        action: "record.viewed",
        actor: { userId: "usr_omar", personId: null, name: "Omar", role: "head_coach" },
        target: {
          type: "medical_card",
          id: "ath_adam",
          label: "Adam",
          athleteId: "ath_adam",
          eventId: "evt_1",
        },
        changes: [],
        reason: "On duty — Training",
      }),
    );
    log.append(
      draft({
        action: "record.viewed",
        actor: { userId: "usr_hessa", personId: null, name: "Hessa", role: "admin" },
        target: { type: "safeguarding_case", id: "sgc_1", label: null, athleteId: "ath_adam" },
        changes: [],
        reason: "Case review",
        occurredAt: "2026-09-02T10:00:00.000Z",
      }),
    );
    log.append(draft()); // an ordinary update is not an access-log entry
    const all = projectAccessLog(log.all());
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({
      athleteId: "ath_adam",
      actorName: "Omar",
      actorRole: "head_coach",
      resource: "medical_card",
      action: "view",
      eventId: "evt_1",
    });
    expect(guardianAccessLog(log.all(), "ath_adam").map((e) => e.resource)).toEqual([
      "medical_card",
    ]);
  });
});
