import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { appendAuditEvent } from "../services/chain.service";
import { AuditEventRow } from "../../../database/entities/entities";
import type { AuditRecordedV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import "../listeners/subscriptions.listener";

function msg(
  tenantId: string,
  scopePath: string,
  over: Partial<AuditRecordedV1> = {},
): AuditRecordedV1 {
  return {
    version: 1,
    dedupeKey: newPublicId("event"),
    tenantId,
    scopePath,
    actor: {
      userId: newPublicId("user"),
      personId: null,
      name: "Reem Owner",
      role: "owner",
      onBehalfOf: null,
    },
    action: "athlete.updated",
    target: {
      type: "athlete",
      id: "ath_x",
      label: "Adam",
      athleteId: "ath_x",
      eventId: null,
      parent: null,
    },
    changes: [
      { field: "firstName", before: "Adam", after: "Adem", class: "pii" },
      { field: "status", before: "active", after: "active", class: "public" },
    ],
    reason: "typo",
    requestId: newPublicId("event"),
    idempotencyKey: null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
    ...over,
  };
}

describe("audit ← audit-recorded (audit-append)", () => {
  it("idempotent redelivery: the same message (same dedupeKey) seals exactly one event", async () => {
    const tenantId = newPublicId("tenant");
    const m = msg(tenantId, "alpha.north");

    const first = await appendAuditEvent(m);
    const second = await appendAuditEvent(m);

    expect(second).toEqual({ ...first, duplicate: true });
    expect(first.duplicate).toBe(false);

    const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.find(AuditEventRow, {}),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.seq).toBe(first.seq);
  });

  it("two different messages get consecutive seq on the tenant's chain", async () => {
    const tenantId = newPublicId("tenant");
    const m1 = msg(tenantId, "alpha.north", { dedupeKey: newPublicId("event") });
    const m2 = msg(tenantId, "alpha.south", { dedupeKey: newPublicId("event") });

    const first = await appendAuditEvent(m1);
    const second = await appendAuditEvent(m2);

    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(false);
    expect(second.seq).toBe(first.seq + 1);

    const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.find(AuditEventRow, {}, { orderBy: { seq: "asc" } }),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]!.seq).toBe(first.seq);
    expect(rows[1]!.seq).toBe(second.seq);
    expect(rows[1]!.prevHash).toBe(rows[0]!.hash);
  });

  it("tenant B's first message starts its own chain (seq 1, prevHash unrelated to tenant A's)", async () => {
    const tenantA = newPublicId("tenant");
    const tenantB = newPublicId("tenant");

    const msgA = msg(tenantA, "alpha.root", { dedupeKey: newPublicId("event") });
    const msgB = msg(tenantB, "beta.root", { dedupeKey: newPublicId("event") });

    const resultA = await appendAuditEvent(msgA);
    const resultB = await appendAuditEvent(msgB);

    expect(resultA.seq).toBe(1);
    expect(resultB.seq).toBe(1);
    expect(resultB.duplicate).toBe(false);

    const rowsA = await withTenant(await getOrm(), { tenantID: tenantA }, (em) =>
      em.find(AuditEventRow, {}),
    );
    const rowsB = await withTenant(await getOrm(), { tenantID: tenantB }, (em) =>
      em.find(AuditEventRow, {}),
    );

    expect(rowsA).toHaveLength(1);
    expect(rowsB).toHaveLength(1);
    expect(rowsB[0]!.prevHash).not.toBe(rowsA[0]!.hash);

    await withTenant(await getOrm(), { tenantID: tenantA }, async (em) => {
      const bRows = await em.find(AuditEventRow, { tenantId: tenantB as never });
      expect(bRows).toHaveLength(0);
    });
  });

  it("unknown action is rejected with an error", async () => {
    const tenantId = newPublicId("tenant");
    const m = msg(tenantId, "alpha.root", {
      dedupeKey: newPublicId("event"),
      action: "unknown.action",
    });

    await expect(appendAuditEvent(m)).rejects.toThrow(/unknown audit action/);

    const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.find(AuditEventRow, {}),
    );
    expect(rows).toHaveLength(0);
  });
});
