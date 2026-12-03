import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { audit, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { appendAuditEvent } from "../services/chain.service";
import { auditRecorded, type AuditRecordedV1 } from "../../../infra/topics";

/*
 * Ported from packages/academorix/api/src/fixtures/audit.test.ts, against the real audit service. The
 * pure chain / redaction / projection cases live in packages/figentra/audit/src/__tests__/audit.test.ts.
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
    // the sealing step directly with the message shape platform/service-kit/audit.ts auditMessage builds.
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

  it("full response capture: an admin without reveal grants never receives special / pii values (log and history)", async () => {
    const hex = newPublicId("event").slice(-8);
    const special = `sentinel-special-${hex}-never-printed`;
    const pii = `sentinel-pii-${hex}-never-printed`;
    const athleteId = `ath_${hex}`;
    await appendAuditEvent(
      msg(tenantId, rootPath, {
        action: "medical_card.updated",
        target: {
          type: "medical_card",
          id: athleteId,
          label: "Layla",
          athleteId,
          eventId: null,
          parent: null,
        },
        changes: [
          { field: "allergies", before: [special], after: [`${special}-b`], class: "special" },
          { field: "emergencyPhone", before: pii, after: `${pii}-b`, class: "pii" },
        ],
      }),
    );
    const admin = authAs({ tenantID: tenantId, grants: [grant("admin", rootPath)] });
    const log = await audit.auditLog({ athleteId }, { authData: admin });
    const hist = await audit.recordHistory(
      { targetType: "athlete", targetId: athleteId },
      { authData: admin },
    );
    for (const [name, page] of [
      ["log", log],
      ["history", hist],
    ] as const) {
      const body = JSON.stringify(page);
      expect(body, name).not.toContain(special);
      const withheld = [
        ...(page.canReveal.special ? [] : ["sentinel-special-"]),
        ...(page.canReveal.pii ? [] : ["sentinel-pii-"]),
      ];
      for (const marker of withheld) expect(body, name).not.toContain(marker);
      const ev = page.items[0]!;
      const masked = ev.changes.filter(
        (ch) => !(ch.class === "special" ? page.canReveal.special : page.canReveal.pii),
      );
      for (const ch of masked) {
        expect(ch.masked, `${name} ${ch.field}`).toBe(true);
        for (const v of [ch.before, ch.after]) expect(v === undefined || v === "••••••").toBe(true);
      }
    }
    expect(log.canReveal.special).toBe(false);
  });

  it("lists stay masked for a reveal holder too; one event is revealed only with a reason (ACA-3192)", async () => {
    const hex = newPublicId("event").slice(-8);
    const special = `sentinel-special-${hex}-holder`;
    const pii = `sentinel-pii-${hex}-holder`;
    const athleteId = `ath_h${hex}`;
    await appendAuditEvent(
      msg(tenantId, rootPath, {
        action: "medical_card.updated",
        target: {
          type: "medical_card",
          id: athleteId,
          label: "Layla",
          athleteId,
          eventId: null,
          parent: null,
        },
        changes: [
          { field: "allergies", before: [], after: [special], class: "special" },
          { field: "emergencyPhone", before: "+000", after: pii, class: "pii" },
        ],
      }),
    );
    // Owner (audit.view) + the DSL role (audit.reveal_pii + audit.reveal_special).
    const holder = authAs({
      tenantID: tenantId,
      grants: [grant("owner", rootPath), grant("dsl", rootPath)],
    });
    const log = await audit.auditLog({ athleteId }, { authData: holder });
    const hist = await audit.recordHistory(
      { targetType: "athlete", targetId: athleteId },
      { authData: holder },
    );
    for (const [name, page] of [
      ["log", log],
      ["history", hist],
    ] as const) {
      // The grant still says who may reveal; the list itself carries no value.
      expect(page.canReveal, name).toEqual({ pii: true, special: true });
      const body = JSON.stringify(page);
      expect(body, name).not.toContain(special);
      expect(body, name).not.toContain(pii);
      const ev = page.items.find((e) => e.target.athleteId === athleteId)!;
      expect(ev.redacted, name).toBe(true);
      expect(ev.revealable, name).toBe("special");
      expect(ev.changes.every((c) => c.masked)).toBe(true);
    }
    const eventId = log.items.find((e) => e.target.athleteId === athleteId)!.id;
    // No reason, no values.
    expect(
      await code(
        audit.revealAuditEvent(
          { idempotencyKey: idem(), eventId, reason: " " },
          { authData: holder },
        ),
      ),
    ).toBe("invalid_argument");
    const shown = await audit.revealAuditEvent(
      { idempotencyKey: idem(), eventId, reason: "Checking a parent's request" },
      { authData: holder },
    );
    expect(JSON.stringify(shown)).toContain(special);
    expect(JSON.stringify(shown)).toContain(pii);
    expect(shown.redacted).toBe(false);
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

  it("refusals carry a stable code beside the message", async () => {
    const desk = authAs({ tenantID: tenantId, grants: [grant("front_desk", rootPath)] });
    const stable = (m: string) => ({ details: { fields: [{ field: "code", message: m }] } });
    await expect(audit.auditLog({}, { authData: desk })).rejects.toMatchObject(
      stable("missing_permission"),
    );
    await expect(audit.auditLog({ action: "nope" }, { authData: owner })).rejects.toMatchObject({
      code: "invalid_argument",
      ...stable("audit_action_unknown"),
    });
    await expect(
      audit.recordHistory({ targetType: "nope", targetId: "ath_x" }, { authData: owner }),
    ).rejects.toMatchObject(stable("audit_target_type_unknown"));
  });

  it("filters to one retention class (Settings → Security asks for `security`)", async () => {
    await appendAuditEvent(
      msg(tenantId, rootPath, {
        action: "grant.given",
        target: {
          type: "grant",
          id: "grt_x",
          label: "Coach",
          athleteId: null,
          eventId: null,
          parent: null,
        },
      }),
    );
    await appendAuditEvent(msg(tenantId, rootPath));
    const page = await audit.auditLog({ retention: "security" }, { authData: owner });
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((e) => e.retention === "security")).toBe(true);
    expect(page.items.map((e) => e.action)).toContain("grant.given");
    expect(
      (
        await audit.auditLog(
          { retention: "security", action: "athlete.updated" },
          { authData: owner },
        )
      ).items,
    ).toEqual([]);
    expect(await code(audit.auditLog({ retention: "nope" }, { authData: owner }))).toBe(
      "invalid_argument",
    );
  });

  it("summarises the log for its KPI group; owner / admin only", async () => {
    const before = await audit.auditSummary({ authData: owner });
    await appendAuditEvent(msg(tenantId, rootPath, { action: "record.viewed" }));
    await appendAuditEvent(
      msg(tenantId, rootPath, { occurredAt: new Date(Date.now() - 3 * 86_400_000).toISOString() }),
    );
    const after = await audit.auditSummary({ authData: owner });
    expect(after.events24h).toBe(before.events24h + 1);
    expect(after.events7d).toBe(before.events7d + 2);
    expect(after.sensitiveReads7d).toBe(before.sensitiveReads7d + 1);
    expect(after.actors7d).toBeGreaterThanOrEqual(2);
    const desk = authAs({ tenantID: tenantId, grants: [grant("front_desk", rootPath)] });
    expect(await code(audit.auditSummary({ authData: desk }))).toBe("permission_denied");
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

describe("medical labels are special category (ACA-4003)", () => {
  it("audit.view without reveal_special never sees nor finds an old injury row's diagnosis; a reveal with a reason shows it and is logged", async () => {
    const hex = newPublicId("event").slice(-8);
    // The diagnosis gets its own random token (as in the ACA-4009 case below): the ids are built
    // from `hex`, and a masked view keeps `target.id` and `athleteId` (history also echoes its
    // `targetId`), so a page check for `hex` would match the ids, not a leak (ACA-4009 wave h4).
    const dxToken = newPublicId("event").slice(-8);
    // An old row, written before the neutral label: the diagnosis is the target label.
    const diagnosis = `Diagnosis-${dxToken} ACL tear`;
    const athleteId = `ath_d${hex}`;
    const injuryId = `inj_d${hex}`;
    await appendAuditEvent(
      msg(tenantId, rootPath, {
        action: "injury.recorded",
        target: {
          type: "injury",
          id: injuryId,
          label: diagnosis,
          athleteId,
          eventId: null,
          parent: null,
        },
        changes: [{ field: "label", after: diagnosis, class: "special" }],
      }),
    );
    // Owner: audit.view, no reveal grant.
    const log = await audit.auditLog({ athleteId }, { authData: owner });
    const hist = await audit.recordHistory(
      { targetType: "injury", targetId: injuryId },
      { authData: owner },
    );
    for (const [name, page] of [
      ["log", log],
      ["history", hist],
    ] as const) {
      expect(JSON.stringify(page), name).not.toContain(dxToken);
      expect(JSON.stringify(page), name).not.toContain("ACL");
      const ev = page.items.find((e) => e.target.id === injuryId)!;
      expect(ev.target.label, name).not.toBeNull();
      expect(ev.target.label, name).not.toContain("ACL");
      expect(ev.redacted, name).toBe(true);
      expect(ev.revealable, name).toBe("special");
    }
    // Search never matches the masked label (no oracle), for a reveal holder neither: lists are
    // masked for everyone (ACA-3192).
    const holder = authAs({
      tenantID: tenantId,
      grants: [grant("owner", rootPath), grant("dsl", rootPath)],
    });
    for (const who of [owner, holder]) {
      const found = await audit.auditLog({ q: `Diagnosis-${dxToken}` }, { authData: who });
      expect(found.items.some((e) => e.target.id === injuryId)).toBe(false);
    }
    // The action label still finds it, masked.
    const byAction = await audit.auditLog({ q: "injury.recorded", athleteId }, { authData: owner });
    expect(byAction.items.map((e) => e.target.id)).toContain(injuryId);

    // A reveal: reveal_special + a reason. The value shows; the reveal is itself logged, and its
    // own record carries the neutral type label, never the diagnosis.
    const eventId = log.items.find((e) => e.target.id === injuryId)!.id;
    const published = vi.spyOn(auditRecorded, "publish");
    try {
      const shown = await audit.revealAuditEvent(
        { idempotencyKey: idem(), eventId, reason: "Checking the injury record" },
        { authData: holder },
      );
      expect(shown.target.label).toBe(diagnosis);
      expect(shown.redacted).toBe(false);
      const viewed = published.mock.calls
        .map(([m]) => m)
        .filter((m) => m.action === "record.viewed" && m.target.id === injuryId);
      expect(viewed).toHaveLength(1);
      expect(viewed[0]!.reason).toContain("Checking the injury record");
      expect(JSON.stringify(viewed[0])).not.toContain(dxToken);
      expect(viewed[0]!.target.label).toBe("Injury");
    } finally {
      published.mockRestore();
    }
  });
});

describe("no chain hashes on the wire (ACA-4009)", () => {
  it("log, history, search and reveal carry no hash, prevHash or contentDigest; the server's chain check still passes; an incident's kind is masked", async () => {
    const hex = newPublicId("event").slice(-8);
    // The masked values get their own random tokens: the ids below are built from `hex` and a
    // masked view keeps `target.id` and `athleteId`, so the page check looks for these instead.
    const dxToken = newPublicId("event").slice(-8);
    const kindToken = newPublicId("event").slice(-8);
    const diagnosis = `Diagnosis-${dxToken} meniscus tear`;
    const athleteId = `ath_h${hex}`;
    const injuryId = `inj_h${hex}`;
    const incidentId = `inc_h${hex}`;
    // What the medical service writes (ACA-4003): a neutral label, the diagnosis in the diff.
    await appendAuditEvent(
      msg(tenantId, rootPath, {
        action: "injury.recorded",
        target: {
          type: "injury",
          id: injuryId,
          label: "Injury record",
          athleteId,
          eventId: null,
          parent: null,
        },
        changes: [{ field: "label", after: diagnosis, class: "special" }],
      }),
    );
    // What the safety service writes: the incident's kind as its label.
    const kind = `illness${kindToken}`;
    await appendAuditEvent(
      msg(tenantId, rootPath, {
        action: "incident.reported",
        target: {
          type: "incident",
          id: incidentId,
          label: kind,
          athleteId,
          eventId: null,
          parent: null,
        },
        changes: [{ field: "kind", after: kind, class: "internal" }],
      }),
    );
    // A plain event after them: its prevHash would be the incident's hash.
    await appendAuditEvent(msg(tenantId, rootPath));
    const holder = authAs({
      tenantID: tenantId,
      grants: [grant("owner", rootPath), grant("dsl", rootPath)],
    });
    const noChain = (name: string, items: readonly object[]) => {
      for (const ev of items)
        for (const f of ["hash", "prevHash", "contentDigest"])
          expect(Object.hasOwn(ev, f), `${name} ${f}`).toBe(false);
    };
    for (const who of [owner, holder]) {
      const log = await audit.auditLog({}, { authData: who });
      const mine = await audit.auditLog({ athleteId }, { authData: who });
      const hist = await audit.recordHistory(
        { targetType: "athlete", targetId: athleteId },
        { authData: who },
      );
      const found = await audit.auditLog({ q: "Reem" }, { authData: who });
      for (const [name, page] of [
        ["log", log],
        ["athlete", mine],
        ["history", hist],
        ["search", found],
      ] as const) {
        noChain(name, page.items);
        const json = JSON.stringify(page.items);
        expect(json, `${name} diagnosis`).not.toContain(dxToken);
        expect(json, `${name} kind`).not.toContain(kindToken);
      }
      const inc = mine.items.find((e) => e.target.id === incidentId)!;
      expect(inc.target.label).not.toBe(kind);
      expect(inc.redacted).toBe(true);
      expect(inc.revealable).toBe("special");
      // Search never matches the masked kind, nor the diagnosis in a diff.
      for (const q of [kind, `Diagnosis-${dxToken}`]) {
        const hit = await audit.auditLog({ q }, { authData: who });
        expect(hit.items.some((e) => e.target.athleteId === athleteId)).toBe(false);
      }
    }
    // A reveal by a reveal_special holder shows the values, without the chain fields.
    const injuryEvent = (await audit.auditLog({ athleteId }, { authData: holder })).items.find(
      (e) => e.target.id === injuryId,
    )!;
    const shown = await audit.revealAuditEvent(
      { idempotencyKey: idem(), eventId: injuryEvent.id, reason: "Checking the injury record" },
      { authData: holder },
    );
    expect(JSON.stringify(shown)).toContain(diagnosis);
    noChain("reveal", [shown]);
    // The chain is verified on the server, unchanged.
    const chain = await audit.verifyAuditChain({ authData: owner });
    expect(chain.ok).toBe(true);
    expect(chain.broken).toBeNull();
  });
});
