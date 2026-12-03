/**
 * @file lead-scope-reads.test.ts
 * @description Encore suite for ACA-3101 (CTO ruling 2 Dec): the remaining "lead anywhere" reads are
 * scoped to the child's or case's node. Written for box 1 (`encore test`); not run on box 2. In the
 * care test world (an academy, a branch, U10 and U12), with Dana leading the root, Uma leading U12 and
 * Ola leading U10 (cross-BRANCH, per security-tenancy-isolation-test):
 *
 *   notices: a U12 child's late-pickup / incident notice goes to Uma and Dana, never Ola; a U10
 *   child's to Ola and Dana, never Uma; a child with no node to Dana only · an incident report's
 *   welfare leads follow the child's node end to end · athlete basics: Uma reads a U12 child's name
 *   and team, a U10 child answers not_found (the same as an unknown id); Dana reads both · the admin
 *   access log: Uma (also a U12 admin) sees the U12 case read, not the U10 one; Dana (also a root
 *   admin) sees both; a root admin who leads nothing sees none · lead names: Uma's case log names
 *   Uma and Dana, never Ola; a U10 case's readers never list Uma · requirement facts count the
 *   root's leads (Dana: 1) and, for go-live (CTO ruling 2 Dec), the leads anywhere (Dana, Uma, Ola:
 *   3); branch leads alone count anywhere, never academy-wide; another academy counts none of
 *   them (tenant from AuthData) · owner and admin still never read the case log or a case · iam
 *   down: notices fall back to the whole rota (never wider), names to none, the count to 0 · logs
 *   and alerts carry ids and counts only.
 *
 * Purpose: prove the reads branch-scope end to end with real iam grants.
 * Boundary: test-only; the care test world's made-up academy; iam rows written by the test helper.
 * Runtime: `encore test` (safety, iam, tenancy, scheduling).
 * Governing contract: Linear ACA-3101; ACA-3088.
 */
import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { writeDslGrantAt } from "../../../../platform/iam/src/modules/grants/actions/dsl-lead-testing";
import { getOrm } from "../database/orm";
import { checkRotaFor } from "../modules/dsl_rota/actions/dsl-rota-check";
import {
  SENT_TO_WHOLE_ROTA,
  academyLeadCountsOf,
  leadNamesWithin,
  noticeLeads,
  rootLeadCount,
  rotaLeadsOf,
} from "../modules/safeguarding/actions/lead-scope.action";
import * as auditPublish from "../modules/safety/functions/audit-publish.function";
import { dslRota } from "../modules/read_model/services/core.service";
import { incidentStaffRecipients } from "../modules/session_safety/services/incident-staff.service";
import { careWorld, code, type CareWorld } from "./test-world";

let w: CareWorld;
let uma: AuthData;
let ola: AuthData;
let u10Child: string;
let u12Child: string;
let u10Case = "";
let u12Case = "";

/** A concern from the academy community about `athleteId` (the system path: no raiser rights). */
const concern = (athleteId: string) =>
  safety.raiseCommunityConcern(
    {
      idempotencyKey: idem(),
      athleteId,
      raisedBy: newPublicId("user"),
      summary: "A community report about an item.",
    },
    { authData: w.owner },
  );

const rotaNow = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => dslRota(em));

/** A branch lead: the iam grant on `node`, synced into safety and put on the rota. */
async function branchLead(name: string, node: { scopeId: string; path: string }) {
  const who = authAs({ tenantID: w.tenantId, grants: [grant("dsl", node.path)], name });
  await writeDslGrantAt(w.tenantId, who.userID, { scopeId: node.scopeId, scopePath: node.path });
  await safety.syncPerson({ userId: who.userID, name, kind: "staff" }, { authData: w.owner });
  return who;
}

beforeAll(async () => {
  w = await careWorld("leadscope");
  u10Child = w.u10.athletes[0]!;
  u12Child = w.u12.athletes[0]!;
  uma = await branchLead("Uma Branch", w.u12);
  ola = await branchLead("Ola Branch", w.u10);
  await checkRotaFor(w.tenantId);
  await concern(u12Child);
  await concern(u10Child);
  const all = await safety.safeguardingCases({ authData: w.dsl });
  for (const c of [...all.queue, ...all.closed])
    if (c.athleteId === u12Child) u12Case = c.id;
    else if (c.athleteId === u10Child) u10Case = c.id;
});

afterEach(() => vi.restoreAllMocks());

describe("notices go to the leads of the child's node plus the root's (ACA-3101)", () => {
  it("the rota holds the root lead and both branch leads", async () => {
    expect((await rotaNow()).map((r) => r.userId).sort()).toEqual(
      [w.dsl.userID, uma.userID, ola.userID].sort(),
    );
  });

  it("a U12 child: Uma and Dana, never Ola; a U10 child: Ola and Dana, never Uma", async () => {
    const rota = (await rotaNow()).map((r) => r.userId);
    const leads = await noticeLeads(w.tenantId, rota, "late_pickup");
    expect(leads([w.u12.path])).toEqual([w.dsl.userID, uma.userID].sort());
    expect(leads([w.u10.path])).toEqual([w.dsl.userID, ola.userID].sort());
    expect(leads([null])).toEqual([w.dsl.userID]);
    expect(leads([])).toEqual([w.dsl.userID]);
  });

  it("an incident's welfare leads follow the child's node", async () => {
    const as = async (athleteId: string) =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
        incidentStaffRecipients(em, w.tenantId, {
          athleteId,
          sessionStaffIds: [],
          reporterUserId: w.headCoach.userID,
        }),
      );
    const u12 = await as(u12Child);
    expect(u12).toContain(uma.userID);
    expect(u12).toContain(w.dsl.userID);
    expect(u12).not.toContain(ola.userID);
    const u10 = await as(u10Child);
    expect(u10).toContain(ola.userID);
    expect(u10).toContain(w.dsl.userID);
    expect(u10).not.toContain(uma.userID);
  });

  it("iam down: the whole rota, never wider (as before ACA-3101)", async () => {
    vi.spyOn(iam, "resolve").mockRejectedValue(new Error("iam unavailable"));
    const rota = (await rotaNow()).map((r) => r.userId);
    const leads = await noticeLeads(w.tenantId, rota, "incident");
    expect(leads([w.u12.path])).toEqual([...rota].sort());
  });

  it("iam down: Ops hears the notice went to the whole rota, the rota count only (s6)", async () => {
    vi.spyOn(iam, "resolve").mockRejectedValue(new Error("iam unavailable"));
    const audit = vi.spyOn(auditPublish, "recordSystemAudit");
    const rota = (await rotaNow()).map((r) => r.userId);
    for (const purpose of ["late_pickup", "incident"] as const) {
      const leads = await noticeLeads(w.tenantId, rota, purpose);
      expect(leads([w.u10.path])).toEqual([...rota].sort()); // the notice still goes
    }
    const alerts = audit.mock.calls
      .map((c) => c[2] as { action: string; target: { id: string }; dedupeKey?: string })
      .filter((a) => a.action === SENT_TO_WHOLE_ROTA);
    expect(alerts.map((a) => a.target.id).sort()).toEqual([
      "safety-incident-notice",
      "safety-late-pickups",
    ]);
    for (const a of alerts) {
      expect(a).toMatchObject({
        target: { type: "consistency_check" },
        changes: [{ field: "rota", after: rota.length, class: "internal" }],
      });
      expect(a.dedupeKey).toContain(w.tenantId);
    }
    // Counts only: no person, child or case anywhere in the alerts.
    expect(JSON.stringify(alerts)).not.toMatch(/usr_|ath_|sgc_|Uma|Ola|Dana/);
  });

  it("iam answering: no whole-rota alert (s6)", async () => {
    const audit = vi.spyOn(auditPublish, "recordSystemAudit");
    const rota = (await rotaNow()).map((r) => r.userId);
    await noticeLeads(w.tenantId, rota, "late_pickup");
    expect(
      audit.mock.calls.filter((c) => (c[2] as { action: string }).action === SENT_TO_WHOLE_ROTA),
    ).toEqual([]);
  });
});

describe("athlete basics: a branch lead reads only their branch's children (ACA-3101)", () => {
  const nameOf = (athleteId: string, who: AuthData) =>
    safety.safetyAthleteName({ athleteId }, { authData: who });

  it("Uma reads a U12 child; a U10 child answers not_found, the same as an unknown id", async () => {
    expect((await nameOf(u12Child, uma)).athleteId).toBe(u12Child);
    expect(await code(nameOf(u10Child, uma))).toBe("not_found");
    expect(await code(nameOf(newPublicId("athlete"), uma))).toBe("not_found");
  });

  it("Ola the other way round; Dana (root) reads both", async () => {
    expect((await nameOf(u10Child, ola)).athleteId).toBe(u10Child);
    expect(await code(nameOf(u12Child, ola))).toBe("not_found");
    expect((await nameOf(u10Child, w.dsl)).athleteId).toBe(u10Child);
    expect((await nameOf(u12Child, w.dsl)).athleteId).toBe(u12Child);
  });
});

describe("the admin access log shows a case read only to a lead of the child's node", () => {
  it("each lead opens their cases (the case reads land in the access log)", async () => {
    expect(u12Case).toMatch(/^sgc_/);
    expect(u10Case).toMatch(/^sgc_/);
    await safety.safeguardingCase({ id: u12Case }, { authData: w.dsl });
    await safety.safeguardingCase({ id: u10Case }, { authData: w.dsl });
  });

  const caseReads = async (who: AuthData) =>
    (await safety.adminAccessLog({ resource: "safeguarding_case" }, { authData: who })).rows
      .map((r) => r.athleteId)
      .sort();

  it("Uma (also a U12 admin) sees the U12 read, never the U10 one", async () => {
    const umaAdmin = authAs({
      tenantID: w.tenantId,
      userID: uma.userID,
      grants: [grant("dsl", w.u12.path), grant("admin", w.u12.path)],
      name: "Uma Branch",
    });
    const seen = await caseReads(umaAdmin);
    expect(seen).toContain(u12Child);
    expect(seen).not.toContain(u10Child);
  });

  it("Dana (also a root admin) sees both; a root admin who leads nothing sees none", async () => {
    const danaAdmin = authAs({
      tenantID: w.tenantId,
      userID: w.dsl.userID,
      grants: [grant("dsl", w.rootPath), grant("admin", w.rootPath)],
      name: "Dana DSL",
    });
    const seen = await caseReads(danaAdmin);
    expect(seen).toContain(u12Child);
    expect(seen).toContain(u10Child);
    expect(await caseReads(w.admin)).toEqual([]);
  });
});

describe("lead names and counts are scoped to the node asked about", () => {
  it("Uma's case log names Uma and Dana, never Ola", async () => {
    const q = await safety.safeguardingCases({ authData: uma });
    expect(q.dslNames).toContain("Uma Branch");
    expect(q.dslNames).toContain("Dana DSL");
    expect(q.dslNames).not.toContain("Ola Branch");
  });

  it("Dana's case log names every lead", async () => {
    const q = await safety.safeguardingCases({ authData: w.dsl });
    expect([...q.dslNames].sort()).toEqual(["Dana DSL", "Ola Branch", "Uma Branch"]);
  });

  it("a U10 case's readers list Ola and Dana, never Uma", async () => {
    const d = await safety.safeguardingCase({ id: u10Case }, { authData: w.dsl });
    const ids = d.readers.map((r) => r.userId);
    expect(ids).toContain(ola.userID);
    expect(ids).toContain(w.dsl.userID);
    expect(ids).not.toContain(uma.userID);
  });

  it("the helpers: names for U12 skip Ola; U10 case leads skip Uma", async () => {
    const rota = await rotaNow();
    const names = await leadNamesWithin(w.tenantId, rota, [w.u12.path]);
    expect(names).not.toContain("Ola Branch");
    expect(names).toContain("Uma Branch");
    const leads = (await rotaLeadsOf(w.tenantId, rota, w.u10.path)).map((r) => r.userId);
    expect(leads.sort()).toEqual([w.dsl.userID, ola.userID].sort());
  });

  it("requirement facts count the root's leads only (Dana: 1)", async () => {
    expect((await safety.requirementFacts({ authData: w.owner })).leadCount).toBe(1);
    expect(await rootLeadCount(w.tenantId, [uma.userID, ola.userID])).toBe(0);
  });

  it("go-live (CTO ruling 2 Dec): any-lead count is every lead, branch or root (3)", async () => {
    const f = await safety.requirementFacts({ authData: w.owner });
    expect(f.anyLeadCount).toBe(3);
    expect(f.leadCount).toBe(1);
  });

  it("branch leads only: they count anywhere, never academy-wide", async () => {
    expect(await academyLeadCountsOf(w.tenantId, [uma.userID, ola.userID])).toEqual({
      root: 0,
      any: 2,
    });
    expect(await academyLeadCountsOf(w.tenantId, [])).toEqual({ root: 0, any: 0 });
  });

  it("tenant isolation: another academy's requirement facts count none of these leads", async () => {
    const other = await careWorld("leadscope-other");
    const f = await safety.requirementFacts({ authData: other.owner });
    // The other academy has its own root lead (Dana's twin) only: never Uma or Ola from here.
    expect(f.anyLeadCount).toBe(f.leadCount);
    expect(await academyLeadCountsOf(other.tenantId, [uma.userID, ola.userID])).toEqual({
      root: 0,
      any: 0,
    });
  });

  it("iam down: no names, a count of 0 (fails closed)", async () => {
    vi.spyOn(iam, "resolve").mockRejectedValue(new Error("iam unavailable"));
    const rota = await rotaNow();
    expect(await leadNamesWithin(w.tenantId, rota, [w.rootPath])).toEqual([]);
    expect(await rotaLeadsOf(w.tenantId, rota, w.u12.path)).toEqual([]);
    expect(
      await rootLeadCount(
        w.tenantId,
        rota.map((r) => r.userId),
      ),
    ).toBe(0);
    expect(
      await academyLeadCountsOf(
        w.tenantId,
        rota.map((r) => r.userId),
      ),
    ).toEqual({ root: 0, any: 0 });
  });

  it("owner and admin still never read the case log or a case", async () => {
    for (const who of [w.owner, w.admin]) {
      expect(await code(safety.safeguardingCases({ authData: who }))).toBe("permission_denied");
      for (const id of [u10Case, u12Case])
        expect(await code(safety.safeguardingCase({ id }, { authData: who }))).toBe("not_found");
    }
  });
});

describe("the restricted case log names who to talk to (ACA-3192, board SafetyMapP1)", () => {
  /** The refusal a call answers with: its code and the lead names it carries. */
  const refusal = async (p: Promise<unknown>) => {
    try {
      await p;
      return { code: "ok", leadNames: undefined as unknown };
    } catch (e) {
      const x = e as { code?: string; details?: { leadNames?: unknown } | null };
      return { code: x.code ?? String(e), leadNames: x.details?.leadNames };
    }
  };
  const coachOf = (node: { path: string }, name: string) =>
    authAs({ tenantID: w.tenantId, grants: [grant("coach", node.path)], name });

  it("a U12 coach is refused, and told Uma and Dana, never Ola", async () => {
    const r = await refusal(safety.safeguardingCases({ authData: coachOf(w.u12, "Cora U12") }));
    expect(r.code).toBe("permission_denied");
    const names = r.leadNames as string[];
    expect(names).toContain("Uma Branch");
    expect(names).not.toContain("Ola Branch");
    expect(names).toEqual(await leadNamesWithin(w.tenantId, await rotaNow(), [w.u12.path]));
  });

  it("a U10 coach is told Ola and Dana, never Uma", async () => {
    const r = await refusal(safety.safeguardingCases({ authData: coachOf(w.u10, "Cole U10") }));
    expect(r.code).toBe("permission_denied");
    expect(r.leadNames).toContain("Ola Branch");
    expect(r.leadNames).not.toContain("Uma Branch");
  });

  it("the refusal carries names only: no case, count, child or id", async () => {
    const r = await refusal(safety.safeguardingCases({ authData: coachOf(w.u12, "Cora U12") }));
    const text = JSON.stringify(r.leadNames);
    for (const id of [u10Case, u12Case, u10Child, u12Child]) expect(text).not.toContain(id);
    expect((r.leadNames as unknown[]).every((n) => typeof n === "string")).toBe(true);
  });

  it("iam down: still refused, with no names (fails closed)", async () => {
    vi.spyOn(iam, "resolve").mockRejectedValue(new Error("iam unavailable"));
    const r = await refusal(safety.safeguardingCases({ authData: coachOf(w.u12, "Cora U12") }));
    expect(r.code).toBe("permission_denied");
    expect(r.leadNames).toEqual([]);
  });
});
