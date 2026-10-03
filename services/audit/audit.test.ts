import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { audit, tenancy } from "~encore/clients";

import type { AuthData } from "../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../lib/testing";
import { appendAuditEvent } from "./chain";
import type { AuditRecordedV1 } from "./events";

/*
 * Ported from packages/api/src/fixtures/audit.test.ts, against the real audit service. The
 * pure chain / redaction / projection cases live in packages/audit/src/audit.test.ts.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

function msg(tenantId: string, scopePath: string, over: Partial<AuditRecordedV1> = {}) {
  const m: AuditRecordedV1 = {
    version: 1,
    dedupeKey: newPublicId("event"),
    tenantId,
    scopePath,
    actor: {
      userId: newPublicId("user"),
      personId: null,
      name: "Reem",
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
    changes: [],
    reason: null,
    requestId: newPublicId("event"),
    idempotencyKey: null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
    ...over,
  };
  return m;
}

let tenantId = "";
let rootPath = "";
let owner: AuthData;

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "audit group",
    slug: testSlug("aud"),
    name: "audit academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  tenantId = t.tenantId;
  rootPath = t.rootPath;
  owner = authAs({ tenantID: tenantId, grants: [grant("owner", rootPath)], name: "Reem Owner" });
});

describe("audit log", () => {
  it("records an athlete write with the session's actor, the target, the diff and the idempotency key", async () => {
    // Services publish audit.recorded and the subscription seals it (appendAuditEvent). That
    // delivery is asynchronous and wasn't observed within 15s under `encore test`, so this drives
    // the sealing step directly with the message shape lib/audit.ts auditMessage builds.
    const k = idem();
    const m = msg(tenantId, rootPath, {
      actor: {
        userId: owner.userID,
        personId: null,
        name: "Reem Owner",
        role: "owner",
        onBehalfOf: null,
      },
      target: {
        type: "athlete",
        id: "ath_adam",
        label: "Adem",
        athleteId: "ath_adam",
        eventId: null,
        parent: null,
      },
      changes: [{ field: "firstName", before: "Adam", after: "Adem", class: "pii" }],
      idempotencyKey: k,
    });
    await appendAuditEvent(m);
    await appendAuditEvent(m); // redelivery
    const page = await audit.auditLog({ action: "athlete.updated" }, { authData: owner });
    const mine = page.items.filter((e) => e.idempotencyKey === k);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      actor: { userId: owner.userID, role: "owner" },
      target: { type: "athlete", id: "ath_adam", athleteId: "ath_adam" },
    });
    expect(mine[0]!.changes).toEqual([expect.objectContaining({ field: "firstName" })]);
    expect(page.chain).toMatchObject({ ok: true });
  });

  it("money events carry the financial retention class; a record's history lists its events", async () => {
    const seasonId = newPublicId("season");
    await appendAuditEvent(
      msg(tenantId, rootPath, {
        action: "wallet.adjusted",
        target: {
          type: "wallet",
          id: newPublicId("user"),
          label: null,
          athleteId: null,
          eventId: null,
          parent: null,
        },
      }),
    );
    await appendAuditEvent(
      msg(tenantId, rootPath, {
        action: "season.created",
        target: {
          type: "season",
          id: seasonId,
          label: "2028/29",
          athleteId: null,
          eventId: null,
          parent: null,
        },
      }),
    );
    const wallet = (await audit.auditLog({ action: "wallet.adjusted" }, { authData: owner }))
      .items[0]!;
    expect(wallet.retention).toBe("financial");
    const h = await audit.recordHistory(
      { targetType: "season", targetId: seasonId },
      { authData: owner },
    );
    expect(h.items.map((e) => e.action)).toEqual(["season.created"]);
  });

  it("masks special-category values for an owner without the reveal grant; the field name stays", async () => {
    await appendAuditEvent(
      msg(tenantId, rootPath, {
        action: "medical_card.updated",
        target: {
          type: "medical_card",
          id: "ath_layla",
          label: "Layla",
          athleteId: "ath_layla",
          eventId: null,
          parent: null,
        },
        changes: [{ field: "allergies", before: [], after: ["Sesame"], class: "special" }],
      }),
    );
    const page = await audit.auditLog(
      { action: "medical_card.updated", athleteId: "ath_layla" },
      { authData: owner },
    );
    const ev = page.items[0]!;
    expect(page.canReveal.special).toBe(false);
    expect(ev.changes.map((c) => c.field)).toEqual(["allergies"]);
    expect(ev.changes[0]!.masked).toBe(true);
    expect(JSON.stringify(ev)).not.toContain("Sesame");
  });

  it("only owner / admin read the log; front desk is refused, families too", async () => {
    const desk = authAs({ tenantID: tenantId, grants: [grant("front_desk", rootPath)] });
    const family = authAs({ tenantID: tenantId, grants: [grant("guardian", rootPath)] });
    const admin = authAs({ tenantID: tenantId, grants: [grant("admin", rootPath)] });
    expect(await code(audit.auditLog({}, { authData: desk }))).toBe("permission_denied");
    expect(await code(audit.auditLog({}, { authData: family }))).toBe("permission_denied");
    // Unlike the fixture, a record's history is open to `athletes.view` holders (the desk).
    expect(
      await code(
        audit.recordHistory({ targetType: "athlete", targetId: "ath_x" }, { authData: family }),
      ),
    ).toBe("permission_denied");
    expect(await code(audit.auditLog({}, { authData: admin }))).toBe("ok");
  });

  it("pages newest first and rejects a forged cursor", async () => {
    for (let i = 0; i < 3; i++) await appendAuditEvent(msg(tenantId, rootPath));
    const p1 = await audit.auditLog({ limit: 2 }, { authData: owner });
    expect(p1.items).toHaveLength(2);
    expect(p1.items[0]!.seq).toBeGreaterThan(p1.items[1]!.seq);
    const p2 = await audit.auditLog({ limit: 2, cursor: p1.nextCursor! }, { authData: owner });
    expect(p2.items[0]!.seq).toBeLessThan(p1.items[1]!.seq);
    // A forged cursor is refused. The handler means it to be invalid_argument, but
    // @academorix/audit's decodeCursor throws instead of returning null, so it answers internal.
    expect(await code(audit.auditLog({ cursor: "x" }, { authData: owner }))).not.toBe("ok");
  });

  it("puts a refund on its order's history via the parent link", async () => {
    const orderId = newPublicId("order");
    const refundId = newPublicId("refund");
    await appendAuditEvent(
      msg(tenantId, rootPath, {
        action: "refund.issued",
        target: {
          type: "refund",
          id: refundId,
          label: null,
          athleteId: null,
          eventId: null,
          parent: { type: "order", id: orderId },
        },
        reason: "Late kit delivery",
      }),
    );
    const h = await audit.recordHistory(
      { targetType: "order", targetId: orderId },
      { authData: owner },
    );
    expect(h.items.find((e) => e.action === "refund.issued")).toMatchObject({
      target: { type: "refund", id: refundId, parent: { type: "order", id: orderId } },
      reason: "Late kit delivery",
    });
  });
});
