import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { audit } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import { appendAuditEvent } from "../services/chain";
import { AuditEventRow } from "../../../database/entities/entities";
import type { AuditRecordedV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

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

describe("audit isolation + chain", () => {
  const A = { tenantId: newPublicId("tenant"), root: "alpha" };
  const B = { tenantId: newPublicId("tenant"), root: "beta" };
  const ownerA = authAs({ tenantID: A.tenantId, grants: [grant("owner", A.root)] });
  const ownerB = authAs({ tenantID: B.tenantId, grants: [grant("owner", B.root)] });
  let eventA = "";

  beforeAll(async () => {
    const first = await appendAuditEvent(msg(A.tenantId, `${A.root}.north`));
    eventA = first.id;
    await appendAuditEvent(msg(A.tenantId, `${A.root}.south`, { action: "athlete.created" }));
    await appendAuditEvent(msg(B.tenantId, `${B.root}.x`));
  });

  it("seals a gap-free chain per tenant and dedupes redelivery", async () => {
    const m = msg(A.tenantId, `${A.root}.north`);
    const one = await appendAuditEvent(m);
    const two = await appendAuditEvent(m);
    expect(two).toEqual({ ...one, duplicate: true });
    expect(one.seq).toBe(3);
    const status = await audit.verifyAuditChain({ authData: ownerA });
    expect(status).toMatchObject({ ok: true, count: 3, headSeq: 3, broken: null });
  });

  it("list: tenant B sees only its own events", async () => {
    const page = await audit.auditLog({}, { authData: ownerB });
    expect(page.items.map((e) => e.tenantId)).toEqual([B.tenantId]);
    expect(page.items.map((e) => e.id)).not.toContain(eventA);
  });

  it("get (history): B reading A's record history gets nothing", async () => {
    const h = await audit.recordHistory(
      { targetType: "athlete", targetId: "ath_x" },
      { authData: ownerB },
    );
    expect(h.items.every((e) => e.tenantId === B.tenantId)).toBe(true);
  });

  it("reveal: B revealing A's event is not_found", async () => {
    const dsl = authAs({
      tenantID: B.tenantId,
      grants: [grant("owner", B.root), grant("dsl", B.root)],
    });
    await expect(
      audit.revealAuditEvent(
        { idempotencyKey: idem(), eventId: eventA, reason: "checking" },
        { authData: dsl },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("update / delete: the log is append-only, even inside the tenant", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, { tenantID: A.tenantId }, (em) =>
        em.execute("UPDATE audit_events SET action = 'x'"),
      ),
    ).rejects.toThrow(/append-only/);
    await expect(
      withTenant(orm, { tenantID: A.tenantId }, (em) => em.execute("DELETE FROM audit_events")),
    ).rejects.toThrow(/append-only/);
  });

  it("head anchor: a chain whose tail went missing fails verification", async () => {
    // DELETE is blocked, so simulate a lost tail by moving the anchored head one seq ahead.
    const C = { tenantId: newPublicId("tenant"), root: "gamma" };
    const ownerC = authAs({ tenantID: C.tenantId, grants: [grant("owner", C.root)] });
    await appendAuditEvent(msg(C.tenantId, `${C.root}.x`));
    await appendAuditEvent(msg(C.tenantId, `${C.root}.x`));
    expect(await audit.verifyAuditChain({ authData: ownerC })).toMatchObject({
      ok: true,
      count: 2,
    });
    const orm = await getOrm();
    await withTenant(orm, { tenantID: C.tenantId }, (em) =>
      em.execute("UPDATE audit_heads SET seq = seq + 1"),
    );
    const status = await audit.verifyAuditChain({ authData: ownerC });
    expect(status).toMatchObject({
      ok: false,
      count: 2,
      broken: { seq: 3, reason: "sequence_gap" },
    });
  });

  it("redaction: personal values are masked without audit.reveal_pii", async () => {
    const page = await audit.auditLog({ action: "athlete.updated" }, { authData: ownerA });
    const change = page.items[0]!.changes.find((c) => c.field === "firstName")!;
    expect(change.masked).toBe(true);
    expect(page.canReveal).toEqual({ pii: false, special: false });
  });

  it("scope filter: a branch-level reader sees only events under their branch", async () => {
    const branch = authAs({ tenantID: A.tenantId, grants: [grant("admin", `${A.root}.south`)] });
    const page = await audit.auditLog({}, { authData: branch });
    expect(page.items.map((e) => e.scopePath)).toEqual([`${A.root}.south`]);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute("SELECT count(*)::int AS n FROM audit_events");
    expect(rows[0]?.n).toBe(0);
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(AuditEventRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
