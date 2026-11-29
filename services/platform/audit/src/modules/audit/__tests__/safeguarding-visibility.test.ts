import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { audit, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { appendAuditEvent } from "../services/chain";
import { auditRecorded, type AuditRecordedV1 } from "../../../infra/topics";

/*
 * A safeguarding case on the audit chain (ACA-2200, threat model F-02). The event the writer used
 * to publish carried the child's id, the case reference, the summary and the reporter as the
 * actor. Whatever was written, an owner or admin never reads it back; a lead who holds
 * `safeguarding.cases.read` reads it without the child, the reporter, the summary or the reason.
 */

const reporter = { userId: newPublicId("user"), name: "Coach Sam Reporter" };
const ASSIGNEE = newPublicId("user");
let tenantId = "";
let rootPath = "";
let owner: AuthData;
let lead: AuthData; // an owner who is also on the safeguarding rota
let raised: AuditRecordedV1;
let ordinary: AuditRecordedV1;
let unlistedCaseEventId = "";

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
  // Events ALREADY on the chain before ACA-2200, as the old writers wrote them: a case read
  // (record.viewed: the child's id as the target, the case reference in the reason) and an update
  // (the child, the assignee and the lead's free-text note).
  const dslActor = {
    userId: newPublicId("user"),
    personId: null,
    name: "Dana Lead",
    role: "dsl",
    onBehalfOf: null,
  };
  await appendAuditEvent({
    ...base,
    dedupeKey: newPublicId("event"),
    requestId: newPublicId("event"),
    actor: dslActor,
    action: "record.viewed",
    target: {
      type: "safeguarding_case",
      id: "ath_adam",
      label: "Adam",
      athleteId: "ath_adam",
      eventId: null,
      parent: null,
    },
    reason: "Case SG-2026-001",
  });
  await appendAuditEvent({
    ...base,
    dedupeKey: newPublicId("event"),
    requestId: newPublicId("event"),
    actor: dslActor,
    action: "safeguarding_case.updated",
    target: {
      type: "safeguarding_case",
      id: "sgc_case1",
      label: "SG-2026-001",
      athleteId: "ath_adam",
      eventId: null,
      parent: null,
    },
    changes: [
      { field: "status", before: "new", after: "triage", class: "special" },
      { field: "assignedTo", before: null, after: ASSIGNEE, class: "special" },
    ],
    reason: "Adam told me something at pickup",
  });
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
  // Written before the fix: a photo the reporter uploaded earlier (say as their avatar) reused as
  // evidence, with the salted IP / UA hashes their other events carry and `reusedFrom` pointing at
  // the earlier upload, whose event names them.
  const linked = { ipHash: "iph_sam_reporter", uaHash: "uah_sam_reporter" };
  await appendAuditEvent({
    ...reported("file.uploaded", {
      type: "file",
      id: "file_evidence_reused",
      label: "safeguarding_evidence",
      athleteId: null,
      eventId: null,
      parent: null,
    }),
    ...linked,
    idempotencyKey: "idem_sam_evidence",
    changes: [
      { field: "mime", after: "image/jpeg", class: "internal" },
      { field: "reusedFrom", after: "file_sam_avatar", class: "internal" },
    ],
  });
  // A case event of an action that is not on the allow-list (written before the fix).
  unlistedCaseEventId = (
    await appendAuditEvent({
      ...base,
      dedupeKey: newPublicId("event"),
      requestId: newPublicId("event"),
      actor: dslActor,
      action: "record.exported",
      target: {
        type: "safeguarding_case",
        id: "sgc_case1",
        label: "SG-2026-001",
        athleteId: "ath_adam",
        eventId: null,
        parent: null,
      },
    })
  ).id;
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
    expect(history.items.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(history.items)).not.toMatch(/ath_adam|Adam|Sam Reporter/);
  });

  it("events written before the fix: the lead sees no child, assignee or note, on read and on reveal", async () => {
    const log = await audit.auditLog({ limit: 100 }, { authData: lead });
    const ev = log.items.filter((x) => x.target.type === "safeguarding_case");
    expect(ev.map((x) => x.action)).toEqual(
      expect.arrayContaining([
        "safeguarding_case.raised",
        "record.viewed",
        "safeguarding_case.updated",
      ]),
    );
    const text = JSON.stringify(ev);
    expect(text).not.toMatch(/ath_adam|Adam|Sam Reporter|at pickup/);
    expect(text).not.toContain(ASSIGNEE);
    expect(text).not.toContain(reporter.userId);
    // No query ties the child to a case, for the lead either.
    for (const r of [
      await audit.auditLog({ athleteId: "ath_adam" }, { authData: lead }),
      await audit.auditLog({ targetId: "ath_adam" }, { authData: lead }),
      await audit.recordHistory(
        { targetType: "athlete", targetId: "ath_adam" },
        { authData: lead },
      ),
      await audit.recordHistory(
        { targetType: "safeguarding_case", targetId: "ath_adam" },
        { authData: lead },
      ),
    ])
      expect(r.items.filter((x) => x.target.type === "safeguarding_case")).toEqual([]);
    // Revealing the old read: the answer and the reveal's own event carry no child and no text.
    const oldRead = ev.find((x) => x.action === "record.viewed")!;
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      const out = await audit.revealAuditEvent(
        { idempotencyKey: idem(), eventId: oldRead.id, reason: "Adam's case review" },
        { authData: lead },
      );
      expect(JSON.stringify(out)).not.toMatch(/ath_adam|Adam/);
      const written = spy.mock.calls.map(([m]) => m).filter((m) => m.action === "record.viewed");
      expect(written).toHaveLength(1);
      expect(written[0]!.target).toMatchObject({
        type: "safeguarding_case",
        id: "",
        label: null,
        athleteId: null,
      });
      expect(JSON.stringify(written[0])).not.toMatch(/ath_adam|Adam/);
    } finally {
      spy.mockRestore();
    }
  });

  it("the lead cannot find the raiser either: not by id, not by name, not in the actor list", async () => {
    const byId = await audit.auditLog({ actorUserId: reporter.userId }, { authData: lead });
    expect(byId.items).toEqual([]);
    const byName = await audit.auditLog({ q: "Sam Reporter" }, { authData: lead });
    expect(byName.items).toEqual([]);
    const log = await audit.auditLog({ limit: 100 }, { authData: lead });
    expect(JSON.stringify(log.actors)).not.toContain(reporter.userId);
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
    // A caller who holds the restricted reveal permission but not safeguarding.cases.read.
    const revealer = authAs({
      tenantID: tenantId,
      grants: [
        grant("owner", rootPath),
        { ...grant("owner", rootPath), role: null, permission: "audit.reveal_special" },
      ],
      name: "Reem Revealer",
    });
    const status = await code(
      audit.revealAuditEvent(
        { idempotencyKey: idem(), eventId: id, reason: "checking" },
        { authData: revealer },
      ),
    );
    expect(status).toBe("not_found");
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
      async () =>
        // The items only: the answer echoes the type and id asked for.
        (
          await audit.recordHistory(
            { targetType: "athlete", targetId: "ath_adam" },
            { authData: who },
          )
        ).items,
      async () =>
        // The items only: the answer echoes the type and id asked for.
        (
          await audit.recordHistory(
            { targetType: "safeguarding_case", targetId: "sgc_case1" },
            { authData: who },
          )
        ).items,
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
    // An owner granted the restricted reveal permissions directly, but not safeguarding.cases.read.
    const revealer = authAs({
      tenantID: tenantId,
      grants: [
        grant("owner", rootPath),
        { ...grant("owner", rootPath), role: null, permission: "audit.reveal_pii" },
        { ...grant("owner", rootPath), role: null, permission: "audit.reveal_special" },
      ],
      name: "Rita Revealer",
    });
    const status = await code(
      audit.revealAuditEvent(
        { idempotencyKey: idem(), eventId: id, reason: "curious" },
        { authData: revealer },
      ),
    );
    expect(status).toBe("not_found");
    // ... while an ordinary event is revealed for the same caller (the permission is real).
    const plain = (await audit.auditLog({ action: "athlete.updated" }, { authData: revealer }))
      .items[0]!;
    expect(
      await code(
        audit.revealAuditEvent(
          { idempotencyKey: idem(), eventId: plain.id, reason: "check" },
          { authData: revealer },
        ),
      ),
    ).toBe("ok");
  });
});

describe("pre-existing events: links back to the reporter, and case events off the allow-list", () => {
  it("an owner and a lead see an old reused evidence upload with no hash, key or source file of the reporter", async () => {
    for (const who of [owner, lead]) {
      const log = await audit.auditLog({ action: "file.uploaded", limit: 100 }, { authData: who });
      const e = log.items.find((x) => x.target.id === "file_evidence_reused");
      expect(e).toBeDefined();
      expect(e!.actor.userId).toBeNull();
      expect(e!.changes.map((c) => c.field)).toEqual(["mime"]);
      expect(JSON.stringify(e)).not.toMatch(
        /iph_sam_reporter|uah_sam_reporter|idem_sam_evidence|file_sam_avatar|Sam Reporter/,
      );
      expect(JSON.stringify(e)).not.toContain(reporter.userId);
    }
  });

  it("a case event whose action is not allow-listed is hidden from the lead too: log, history and reveal", async () => {
    const log = await audit.auditLog({ action: "record.exported" }, { authData: lead });
    expect(log.items.map((x) => x.id)).not.toContain(unlistedCaseEventId);
    const all = await audit.auditLog({ limit: 100 }, { authData: lead });
    expect(all.items.map((x) => x.id)).not.toContain(unlistedCaseEventId);
    // The allow-listed case events still reach the lead.
    expect(all.items.some((x) => x.action === "safeguarding_case.raised")).toBe(true);
    const history = await audit.recordHistory(
      { targetType: "safeguarding_case", targetId: "sgc_case1" },
      { authData: lead },
    );
    expect(history.items.map((x) => x.id)).not.toContain(unlistedCaseEventId);
    expect(history.items.some((x) => x.action === "safeguarding_case.updated")).toBe(true);
    // A real reveal holder without safeguarding.cases.read is told the same.
    const revealer = authAs({
      tenantID: tenantId,
      grants: [
        grant("owner", rootPath),
        { ...grant("owner", rootPath), role: null, permission: "audit.reveal_pii" },
        { ...grant("owner", rootPath), role: null, permission: "audit.reveal_special" },
      ],
      name: "Rita Revealer",
    });
    for (const who of [lead, revealer])
      expect(
        await code(
          audit.revealAuditEvent(
            { idempotencyKey: idem(), eventId: unlistedCaseEventId, reason: "check" },
            { authData: who },
          ),
        ),
      ).toBe("not_found");
  });
});
