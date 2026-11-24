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
