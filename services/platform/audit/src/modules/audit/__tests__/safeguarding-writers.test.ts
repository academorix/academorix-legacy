import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { audit, safety } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem } from "../../../../../../lib/testing";
import { careWorld, type CareWorld } from "../../../../../../care/safety/src/__tests__/test-world";
import { appendAuditEvent } from "../services/chain";
import { auditRecorded, type AuditRecordedV1 } from "../../../infra/topics";

/*
 * ACA-2200 (threat model F-02) with the events the REAL writers publish: a coach raises a concern,
 * the safeguarding lead opens the case, assigns it, shares it and writes a note. Nothing of the
 * child, the assignee, the reader added or the note reaches the chain, and every real role reads
 * the log back: only a holder of `safeguarding.cases.read` sees a case event, and nobody (the lead
 * too) can find the raiser by name, by id or in the actor list.
 */

let w: CareWorld;
let adam = "";
let caseId = "";
const NOTE = "Spoke to Adam's mother about the bruises";
const SUMMARY = "Adam arrived hungry and very tired";
let published: AuditRecordedV1[] = [];
let lead: AuthData; // owner + DSL: audit.view and safeguarding.cases.read

const caseEvents = () =>
  published.filter(
    (e) => e.target.type === "safeguarding_case" || e.action.startsWith("safeguarding_case."),
  );

beforeAll(async () => {
  w = await careWorld("sgwriters");
  adam = w.u10.athletes[0]!;
  lead = authAs({
    tenantID: w.tenantId,
    grants: [grant("owner", w.rootPath), grant("dsl", w.rootPath)],
    name: "Lena Lead",
  });
  const spy = vi.spyOn(auditRecorded, "publish");
  try {
    await safety.raiseConcern(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        category: "welfare",
        severity: "high",
        summary: SUMMARY,
      },
      { authData: w.headCoach },
    );
    caseId = (await safety.safeguardingCases({ authData: w.dsl })).queue[0]!.id;
    await safety.safeguardingCase({ id: caseId }, { authData: w.dsl });
    await safety.updateSafeguardingCase(
      {
        idempotencyKey: idem(),
        caseId,
        status: "triage",
        note: NOTE,
        assignTo: w.dsl.userID,
        addReader: w.admin.userID,
      },
      { authData: w.dsl },
    );
    published = spy.mock.calls.map(([m]) => m as AuditRecordedV1);
  } finally {
    spy.mockRestore();
  }
  // encore test delivers no Pub/Sub: put what the writers published on the chain ourselves.
  for (const e of published) await appendAuditEvent(e);
});

afterAll(() => vi.restoreAllMocks());

describe("the writers: no child, assignee, reader or note on the chain", () => {
  it("raised, opened (record.viewed) and updated are all written, each naming the case only", async () => {
    const ev = caseEvents();
    expect(ev.map((e) => e.action)).toEqual(
      expect.arrayContaining([
        "safeguarding_case.raised",
        "record.viewed",
        "safeguarding_case.updated",
      ]),
    );
    for (const e of ev) {
      expect(e.target.id, e.action).toBe(caseId);
      expect(e.target.athleteId ?? null, e.action).toBeNull();
      const text = JSON.stringify({ ...e, actor: null });
      expect(text, e.action).not.toContain(adam);
      expect(text, e.action).not.toContain(w.dsl.userID); // the assignee
      expect(text, e.action).not.toContain(w.admin.userID); // the reader added
      expect(text, e.action).not.toMatch(/bruises|hungry|Adam/);
    }
    const read = ev.find((e) => e.action === "record.viewed")!;
    expect(read.reason).toBeNull();
  });
});

describe("every real role reads the real events back", () => {
  const roles = ["front_desk", "finance", "viewer", "admin", "coach", "owner"] as const;
  const as = (role: string) =>
    authAs({ tenantID: w.tenantId, grants: [grant(role, w.rootPath)], name: `A ${role}` });

  /** Every audit read route; a refusal (no audit.view) is "sees nothing". */
  const everything = async (who: AuthData) => {
    const out: unknown[] = [];
    let answered = 0;
    for (const call of [
      () => audit.auditLog({ limit: 200 }, { authData: who }),
      () => audit.auditLog({ q: "Omar" }, { authData: who }),
      () => audit.auditLog({ actorUserId: w.headCoach.userID }, { authData: who }),
      async () =>
        // The items only: the answer echoes the type and id asked for.
        (await audit.recordHistory({ targetType: "athlete", targetId: adam }, { authData: who }))
          .items,
      async () =>
        // The items only: the answer echoes the type and id asked for.
        (
          await audit.recordHistory(
            { targetType: "safeguarding_case", targetId: caseId },
            { authData: who },
          )
        ).items,
      () => audit.auditSummary({ authData: who }),
    ]) {
      try {
        out.push(await call());
        answered += 1;
      } catch (e) {
        expect(["permission_denied", "invalid_argument"]).toContain((e as { code?: string }).code);
      }
    }
    return { seen: JSON.stringify(out), answered };
  };

  for (const role of roles)
    it(`${role}: no case event, no child, no raiser`, async () => {
      const { seen, answered } = await everything(as(role));
      // Owner and admin hold audit.view: their reads are real answers, not refusals.
      expect(answered > 0 || (role !== "owner" && role !== "admin")).toBe(true);
      expect(seen).not.toMatch(/safeguarding_case|bruises|hungry/);
      expect(seen).not.toContain(caseId);
    });

  it("the raiser (the coach who raised it) reads nothing of it back", async () => {
    const { seen } = await everything(w.headCoach);
    expect(seen).not.toMatch(/safeguarding_case|bruises|hungry/);
    expect(seen).not.toContain(caseId);
  });

  it("the lead sees the case events with no child, assignee, note or raiser, and can't find the raiser", async () => {
    const log = await audit.auditLog({ limit: 200 }, { authData: lead });
    const ev = log.items.filter((x) => x.target.type === "safeguarding_case");
    expect(ev.map((x) => x.action)).toEqual(
      expect.arrayContaining([
        "safeguarding_case.raised",
        "record.viewed",
        "safeguarding_case.updated",
      ]),
    );
    const text = JSON.stringify(ev);
    expect(text).not.toContain(adam);
    expect(text).not.toContain(w.admin.userID);
    expect(text).not.toMatch(/bruises|hungry|Adam/);
    expect(ev.find((x) => x.action === "safeguarding_case.raised")!.actor.userId).toBeNull();
    // The raiser is not findable by id, by name or in the actor list (for the lead too).
    const byId = await audit.auditLog({ actorUserId: w.headCoach.userID }, { authData: lead });
    expect(byId.items.filter((x) => x.action === "safeguarding_case.raised")).toEqual([]);
    const byName = await audit.auditLog({ q: "Omar Head" }, { authData: lead });
    expect(byName.items.filter((x) => x.action === "safeguarding_case.raised")).toEqual([]);
  });
});
