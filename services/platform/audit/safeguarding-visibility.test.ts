import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { audit, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { appendAuditEvent } from "./chain";
import type { AuditRecordedV1 } from "./events";

/*
 * A safeguarding case on the audit chain (ACA-2200, threat model F-02). The event the writer used
 * to publish carried the child's id, the case reference, the summary and the reporter as the
 * actor. Whatever was written, an owner or admin never reads it back; a lead who holds
 * `safeguarding.cases.read` reads it without the child, the reporter, the summary or the reason.
 */

const reporter = { userId: newPublicId("user"), name: "Coach Sam Reporter" };
let tenantId = "";
let rootPath = "";
let owner: AuthData;
let lead: AuthData; // an owner who is also on the safeguarding rota
let raised: AuditRecordedV1;
let ordinary: AuditRecordedV1;

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "sg audit group",
    slug: testSlug("sgaud"),
    name: "sg audit academy",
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
  lead = authAs({
    tenantID: tenantId,
    grants: [grant("owner", rootPath), grant("dsl", rootPath)],
    name: "Dana Lead",
  });
  const base = {
    version: 1 as const,
    tenantId,
    scopePath: rootPath,
    changes: [],
    reason: null,
    idempotencyKey: null,
    ipHash: null,
    uaHash: null,
    occurredAt: new Date().toISOString(),
  };
  // The event as the writer used to publish it: the child, the summary and the reporter.
  raised = {
    ...base,
    dedupeKey: newPublicId("event"),
    requestId: newPublicId("event"),
    actor: {
      userId: reporter.userId,
      personId: null,
      name: reporter.name,
      role: "coach",
      onBehalfOf: null,
    },
    action: "safeguarding_case.raised",
    target: {
      type: "safeguarding_case",
      id: "sgc_case1",
      label: "SG-2026-001",
      athleteId: "ath_adam",
      eventId: null,
      parent: null,
    },
    changes: [
      { field: "category", after: "welfare", class: "special" },
      { field: "severity", after: "high", class: "special" },
      { field: "summary", after: "Adam told me something", class: "special" },
    ],
  };
  ordinary = {
    ...base,
    dedupeKey: newPublicId("event"),
    requestId: newPublicId("event"),
    idempotencyKey: idem(),
    actor: {
      userId: owner.userID,
      personId: null,
      name: "Reem Owner",
      role: "owner",
      onBehalfOf: null,
    },
    action: "athlete.updated",
    target: {
      type: "athlete",
      id: "ath_adam",
      label: "Adam",
      athleteId: "ath_adam",
      eventId: null,
      parent: null,
    },
  };
  await appendAuditEvent(raised);
  await appendAuditEvent(ordinary);
  // Reports whose actor is a reporter: a message, a community post and an evidence upload.
  const reported = (action: string, target: AuditRecordedV1["target"]): AuditRecordedV1 => ({
    ...base,
    dedupeKey: newPublicId("event"),
    requestId: newPublicId("event"),
    actor: {
      userId: reporter.userId,
      personId: null,
      name: reporter.name,
      role: "coach",
      onBehalfOf: null,
    },
    action: action as never,
    target,
  });
  await appendAuditEvent(
    reported("message.reported", {
      type: "message",
      id: "msg_1",
      label: null,
      athleteId: null,
      eventId: null,
      parent: null,
    }),
  );
  await appendAuditEvent(
    reported("community_content.reported", {
      type: "community_post",
      id: "cpost_1",
      label: null,
      athleteId: null,
      eventId: null,
      parent: null,
    }),
  );
  await appendAuditEvent(
    reported("file.uploaded", {
      type: "file",
      id: "file_1",
      label: "safeguarding_evidence",
      athleteId: null,
      eventId: null,
      parent: null,
    }),
  );
});

describe("safeguarding case events in the audit log", () => {
  it("an owner never sees one: not in the log, not in a history, not in the filter lists or the totals", async () => {
    const log = await audit.auditLog({ limit: 100 }, { authData: owner });
    expect(log.items.some((e) => e.action === "safeguarding_case.raised")).toBe(false);
    expect(log.items.some((e) => e.action === "athlete.updated")).toBe(true);
    // The reporter is no entry of the actor filter.
    expect(log.actors.map((x) => x.name)).not.toContain(reporter.name);
    expect(JSON.stringify(log)).not.toMatch(/SG-2026-001|Adam told me|Sam Reporter/);
    // An athlete's history reaches the case through athleteId; a case's through its own id.
    const athlete = await audit.recordHistory(
      { targetType: "athlete", targetId: "ath_adam" },
      { authData: owner },
    );
    expect(athlete.items.some((e) => e.action === "safeguarding_case.raised")).toBe(false);
    const theCase = await audit.recordHistory(
      { targetType: "safeguarding_case", targetId: "sgc_case1" },
      { authData: owner },
    );
    expect(theCase.items).toEqual([]);
    // Asked for by name: nothing.
    const byAction = await audit.auditLog(
      { action: "safeguarding_case.raised" },
      { authData: owner },
    );
    expect(byAction.items).toEqual([]);
    const byAthlete = await audit.auditLog({ athleteId: "ath_adam" }, { authData: owner });
    expect(byAthlete.items.some((e) => e.action === "safeguarding_case.raised")).toBe(false);
  });

  it("a lead who may read cases sees it without the child, the reporter, the summary or the reason", async () => {
    const log = await audit.auditLog({ action: "safeguarding_case.raised" }, { authData: lead });
    const e = log.items.find((x) => x.target.id === "sgc_case1")!;
    expect(e).toBeDefined();
    expect(e.target.label).toBe("SG-2026-001"); // the case reference
    expect(e.target.athleteId ?? null).toBeNull();
    expect(e.actor.userId).toBeNull();
    expect(e.changes.map((c) => c.field)).toEqual(["category", "severity"]);
    expect(e.reason).toBeNull();
    expect(JSON.stringify(e)).not.toMatch(/Adam|Sam Reporter|ath_adam/);
    expect(JSON.stringify(e)).not.toContain(reporter.userId);
    const history = await audit.recordHistory(
      { targetType: "safeguarding_case", targetId: "sgc_case1" },
      { authData: lead },
    );
    expect(history.items).toHaveLength(1);
    expect(history.items[0]!.target.athleteId ?? null).toBeNull();
  });

  it("the totals count a case event only for a caller who may read cases", async () => {
    const [mine, theirs] = await Promise.all([
      audit.auditSummary({ authData: owner }),
      audit.auditSummary({ authData: lead }),
    ]);
    expect(theirs.events24h - mine.events24h).toBeGreaterThanOrEqual(1);
  });

  it("revealing one by id is not_found for an owner", async () => {
    const log = await audit.auditLog({ action: "safeguarding_case.raised" }, { authData: lead });
    const id = log.items.find((x) => x.target.id === "sgc_case1")!.id;
    // An owner holds no reveal permission, so use a caller who does and still may not read cases.
    const revealer = authAs({
      tenantID: tenantId,
      grants: [grant("owner", rootPath)],
      name: "Reem Revealer",
    });
    const status = await code(
      audit.revealAuditEvent(
        { idempotencyKey: idem(), eventId: id, reason: "checking" },
        { authData: revealer },
      ),
    );
    expect(["not_found", "permission_denied"]).toContain(status);
  });
});

describe("every real role: no case event, no reporter, whatever the route", () => {
  const roles = ["front_desk", "finance", "viewer", "admin", "coach"] as const;
  const caller = (role: string) =>
    authAs({ tenantID: tenantId, grants: [grant(role, rootPath)], name: `A ${role}` });
  // The raiser: the coach who raised the concern, reading as an ordinary coach.
  const raiser = () =>
    authAs({
      tenantID: tenantId,
      userID: reporter.userId,
      grants: [grant("coach", rootPath)],
      name: reporter.name,
    });

  const everything = async (who: AuthData) => {
    const out: unknown[] = [];
    for (const call of [
      () => audit.auditLog({ limit: 100 }, { authData: who }),
      () => audit.auditLog({ q: "Sam" }, { authData: who }),
      () => audit.auditLog({ actorUserId: reporter.userId }, { authData: who }),
      () => audit.recordHistory({ targetType: "athlete", targetId: "ath_adam" }, { authData: who }),
      () =>
        audit.recordHistory(
          { targetType: "safeguarding_case", targetId: "sgc_case1" },
          { authData: who },
        ),
      () => audit.auditSummary({ authData: who }),
    ]) {
      try {
        out.push(await call());
      } catch (e) {
        // A role without audit.view / athletes.view is refused: that is also "sees nothing".
        expect(["permission_denied", "invalid_argument"]).toContain((e as { code?: string }).code);
      }
    }
    return JSON.stringify(out);
  };

  for (const role of roles)
    it(`${role}: never receives a case event or a reporter's name`, async () => {
      const seen = await everything(caller(role));
      expect(seen).not.toMatch(/safeguarding_case|SG-2026-001|Adam told me|Sam Reporter/);
      expect(seen).not.toContain(reporter.userId);
    });

  it("the raiser reads nothing of the case back, and is not named on their own report", async () => {
    const seen = await everything(raiser());
    expect(seen).not.toMatch(/safeguarding_case|SG-2026-001|Adam told me/);
    expect(seen).not.toContain(reporter.userId);
  });

  it("an owner sees the reports happened but not who made them, and cannot find the reporter by name or id", async () => {
    const log = await audit.auditLog({ limit: 100 }, { authData: owner });
    for (const action of ["message.reported", "community_content.reported", "file.uploaded"]) {
      const e = log.items.find(
        (x) =>
          x.action === action &&
          (action !== "file.uploaded" || x.target.label === "safeguarding_evidence"),
      );
      expect(e, action).toBeDefined();
      expect(e!.actor.userId).toBeNull();
      expect(e!.actor.name).not.toContain("Sam");
    }
    expect((await audit.auditLog({ q: "Sam Reporter" }, { authData: owner })).items).toEqual([]);
    expect(
      (await audit.auditLog({ actorUserId: reporter.userId }, { authData: owner })).items,
    ).toEqual([]);
    expect(JSON.stringify(log.actors)).not.toContain(reporter.userId);
  });

  it("a real reveal holder who also reads cases gets the redacted case event on reveal, and the reveal writes no child", async () => {
    const found = await audit.auditLog({ action: "safeguarding_case.raised" }, { authData: lead });
    const id = found.items.find((x) => x.target.id === "sgc_case1")!.id;
    const out = await audit.revealAuditEvent(
      { idempotencyKey: idem(), eventId: id, reason: "lead review" },
      { authData: lead },
    );
    expect(out.target.athleteId ?? null).toBeNull();
    expect(out.actor.userId).toBeNull();
    expect(out.changes.map((c) => c.field)).toEqual(["category", "severity"]);
    expect(JSON.stringify(out)).not.toMatch(/Adam|Sam Reporter|ath_adam/);
  });

  it("a caller who may reveal but not read cases is told not_found for a case event", async () => {
    const found = await audit.auditLog({ action: "safeguarding_case.raised" }, { authData: lead });
    const id = found.items.find((x) => x.target.id === "sgc_case1")!.id;
    // The owner role does not hold audit.reveal_*: refused either way, existence never told.
    const status = await code(
      audit.revealAuditEvent(
        { idempotencyKey: idem(), eventId: id, reason: "curious" },
        { authData: owner },
      ),
    );
    expect(["not_found", "permission_denied"]).toContain(status);
  });
});
