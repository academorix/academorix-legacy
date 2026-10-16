import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { MedicalRow } from "./entities";
import { getOrm } from "./orm";
import { onMedicalStatus } from "./sessions";

/*
 * studio ← medical.status-changed: the coach-safe availability read model (status words and
 * clearance only — never a diagnosis). Called directly: `encore test` doesn't deliver Pub/Sub.
 */

const world = () => {
  const tenantId = newPublicId("tenant");
  return {
    tenantId,
    rows: async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) => em.find(MedicalRow, {})),
  };
};

const status = (
  tenantId: string,
  athleteId: string,
  over: Partial<{
    status: string;
    statusNote: string | null;
    clearance: string;
    occurredAt: string;
  }>,
) => ({
  version: 1 as const,
  dedupeKey: newPublicId("event"),
  tenantId,
  athleteId,
  status: "available",
  statusNote: null,
  clearance: "valid",
  clearanceExpiresOn: "2027-01-01",
  hasAlert: false,
  cause: "clearance" as const,
  occurredAt: new Date().toISOString(),
  ...over,
});

describe("studio ← medical.status-changed", () => {
  it("creates then updates the athlete's availability; an older message redelivered late changes nothing", async () => {
    const w = world();
    const athleteId = newPublicId("athlete");
    const t0 = Date.now();
    const at = (ms: number) => new Date(t0 + ms).toISOString();

    await onMedicalStatus(status(w.tenantId, athleteId, { occurredAt: at(0) }));
    expect(await w.rows()).toMatchObject([{ athleteId, status: "available", clearance: "valid" }]);

    await onMedicalStatus(
      status(w.tenantId, athleteId, {
        status: "injured",
        statusNote: "Ankle — not cleared to play",
        clearance: "expired",
        occurredAt: at(2_000),
      }),
    );
    await onMedicalStatus(status(w.tenantId, athleteId, { occurredAt: at(1_000) })); // stale
    const rows = await w.rows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: "injured",
      statusNote: "Ankle — not cleared to play",
      clearance: "expired",
    });
  });

  it("another academy never sees the row", async () => {
    const a = world();
    const b = world();
    await onMedicalStatus(status(a.tenantId, newPublicId("athlete"), {}));
    expect(await a.rows()).toHaveLength(1);
    expect(await b.rows()).toEqual([]);
  });
});
