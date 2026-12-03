/**
 * @file dsl-branch-leads.test.ts
 * @description Encore suite for ACA-3088 (CTO rework ruling 2 Dec: grants ∩ scope). Written for box 1
 * (`encore test`); not run on box 2. In the care test world (an academy, a branch, U10 and U12):
 *
 *   the root lead (Dana, `dsl` on the root) reads every case and hears of every concern · a U12
 *   lead (`dsl` on the U12 node) reads only U12 cases (a U10 case answers not_found) and hears only
 *   of U12 concerns · a U12 concern goes to the U12 lead AND the root lead, with no Ops alert · a U10
 *   concern (no lead of its own) goes to the root lead only, and Ops gets the
 *   `safeguarding_case.routed_to_root` alert with the case id and a count, nothing else · owner and
 *   admin still never read the case log or a case · the case table stays shut to any query that
 *   didn't open it (restrictive RLS unchanged) · no notice or alert names a child.
 *
 * Purpose: prove branch leads are real leads for their branch only, end to end.
 * Boundary: test-only; the care test world's made-up academy; iam rows written by the test helper.
 * Runtime: `encore test` (safety, iam, tenancy, scheduling).
 * Governing contract: Linear ACA-3088.
 */
import { newPublicId, withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import { writeDslGrantAt } from "../../../../platform/iam/src/modules/grants/actions/dsl-lead-testing";
import { CaseRow, DslRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { checkRotaFor } from "../modules/dsl_rota/actions/dsl-rota-check";
import * as core from "../modules/read_model/services/core.service";
import * as auditPublish from "../modules/safety/functions/audit-publish.function";
import {
  BRANCH_WITHOUT_LEAD,
  routeCase,
} from "../modules/safeguarding/actions/case-routing.action";
import { careWorld, code, type CareWorld } from "./test-world";

let w: CareWorld;
let u12Lead: AuthData;
let u10Athlete: string;
let u12Athlete: string;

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

/** Case ids in a reader's queue (open and closed). */
const readable = async (who: AuthData) => {
  const q = await safety.safeguardingCases({ authData: who });
  return [...q.queue, ...q.closed].map((c) => c.id).sort();
};

const notified = (spy: { mock: { calls: unknown[][] } }) => JSON.stringify(spy.mock.calls);

beforeAll(async () => {
  w = await careWorld("dslbranch");
  u10Athlete = w.u10.athletes[0]!;
  u12Athlete = w.u12.athletes[0]!;
  u12Lead = authAs({
    tenantID: w.tenantId,
    grants: [grant("dsl", w.u12.path)],
    name: "Uma Branch",
  });
  await writeDslGrantAt(w.tenantId, u12Lead.userID, {
    scopeId: w.u12.scopeId,
    scopePath: w.u12.path,
  });
  await safety.syncPerson(
    { userId: u12Lead.userID, name: "Uma Branch", kind: "staff" },
    { authData: w.owner },
  );
  // The rota check puts the branch lead on the rota (a real lead for their branch).
  await checkRotaFor(w.tenantId);
});

afterEach(() => vi.restoreAllMocks());

describe("branch safeguarding leads (ACA-3088, grants ∩ scope)", () => {
  let u10Case = "";
  let u12Case = "";

  it("the rota check put the branch lead on the rota (a real lead for their branch)", async () => {
    const rota = await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) =>
      (await em.find(DslRow, {})).map((r) => r.userId as string).sort(),
    );
    expect(rota).toEqual([w.dsl.userID, u12Lead.userID].sort());
    // iam and the rota agree: nothing left to repair.
    expect(await checkRotaFor(w.tenantId)).toEqual({ add: [], remove: [] });
  });

  it("a U12 concern goes to the U12 lead and the root lead, with no Ops alert", async () => {
    const sent = vi.spyOn(core, "notify");
    const audit = vi.spyOn(auditPublish, "recordSystemAudit");
    await concern(u12Athlete);
    const all = notified(sent);
    expect(all).toContain(u12Lead.userID);
    expect(all).toContain(w.dsl.userID);
    expect(audit.mock.calls.some(([, , i]) => i.action === BRANCH_WITHOUT_LEAD)).toBe(false);
    u12Case = (await readable(u12Lead))[0]!;
    expect(u12Case).toMatch(/^sgc_/);
  });

  it("a U10 concern (no lead of its own) goes to the root lead only, and Ops is alerted", async () => {
    const sent = vi.spyOn(core, "notify");
    const audit = vi.spyOn(auditPublish, "recordSystemAudit");
    await concern(u10Athlete);
    const all = notified(sent);
    expect(all).toContain(w.dsl.userID);
    expect(all).not.toContain(u12Lead.userID);
    const alert = audit.mock.calls
      .map(([, , i]) => i)
      .find((i) => i.action === BRANCH_WITHOUT_LEAD);
    expect(alert).toBeDefined();
    expect(alert!.target.type).toBe("safeguarding_case");
    expect(alert!.changes).toEqual([{ field: "rootLeads", after: 1, class: "internal" }]);
    // Ids and counts only: no child, no name, no summary.
    expect(JSON.stringify(alert)).not.toMatch(/Adam|Haddad|Uma|Dana|community report/);
    u10Case = (await readable(w.dsl)).find((id) => id !== u12Case)!;
    expect(u10Case).toMatch(/^sgc_/);
  });

  it("the root lead reads every case; the U12 lead only the U12 case", async () => {
    expect(await readable(w.dsl)).toEqual([u10Case, u12Case].sort());
    expect(await readable(u12Lead)).toEqual([u12Case]);
    expect((await safety.safeguardingCase({ id: u12Case }, { authData: u12Lead })).id).toBe(
      u12Case,
    );
    expect(await code(safety.safeguardingCase({ id: u10Case }, { authData: u12Lead }))).toBe(
      "not_found",
    );
  });

  it("routing asks iam: the U12 lead leads U12 cases only, the root lead all", async () => {
    const rota = [w.dsl.userID, u12Lead.userID];
    const u12 = await routeCase(w.tenantId, rota, w.u12.path, u12Case);
    expect(u12.recipients).toEqual([w.dsl.userID, u12Lead.userID].sort());
    expect(u12.branchWithoutLead).toBe(false);
    const u10 = await routeCase(w.tenantId, rota, w.u10.path, u10Case);
    expect(u10.recipients).toEqual([w.dsl.userID]);
    expect(u10.branchWithoutLead).toBe(true);
    const onRoot = await routeCase(w.tenantId, rota, null, u10Case);
    expect(onRoot.recipients).toEqual([w.dsl.userID]);
    expect(onRoot.branchWithoutLead).toBe(false);
  });

  it("owner and admin still never read the case log or a case", async () => {
    for (const who of [w.owner, w.admin]) {
      expect(await code(safety.safeguardingCases({ authData: who }))).toBe("permission_denied");
      for (const id of [u10Case, u12Case])
        expect(await code(safety.safeguardingCase({ id }, { authData: who }))).toBe("not_found");
    }
  });

  it("the case table stays shut to a query that didn't open it (restrictive RLS)", async () => {
    const n = await withTenant(await getOrm(), w.owner, async (em) => {
      const raw = await em.execute("SELECT count(*)::int AS n FROM safeguarding_cases");
      return { raw: raw[0]!.n as number, orm: await em.count(CaseRow, {}) };
    });
    expect(n).toEqual({ raw: 0, orm: 0 });
  });
});
