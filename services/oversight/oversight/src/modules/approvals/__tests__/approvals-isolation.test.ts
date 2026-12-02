import { newPublicId, uuidv7 } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { oversight } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, grant } from "../../../../../../platform/service-kit/testing";
import { getOrm } from "../../../database/orm";
import { newAuthorityId, officialAs } from "../../../__tests__/testing";
import type { RegisterAcademyInput } from "../../oversight/actions/api";
import { withAuthority } from "../../oversight/functions/authority-context";
import { holdForApproval } from "../services/approvals-engine";

/*
 * Authority isolation of the approvals (ACA-1539; the mandatory isolation test, HIGH; needs the Encore test
 * runtime and its database, run by the test track, never on the build box): authority B never reads,
 * decides or withdraws A's approvals through any route, an official limited to one office never sees an
 * approval about an academy outside it, an academy member and an authority principal of another realm get
 * nothing, a query outside `withAuthority` sees zero rows (RLS fail-closed), a write for another authority
 * is refused and nothing can be deleted.
 */

async function refusal(p: Promise<unknown>): Promise<{ code: string; stable: string | undefined }> {
  let refused: unknown;
  try {
    await p;
  } catch (e) {
    refused = e;
  }
  if (!refused) throw new Error("expected the call to be refused");
  const err = refused as { code: string; details?: unknown };
  return { code: err.code, stable: stableCodeIn(err.details) };
}

const proved = (a: AuthData): AuthData => ({
  ...a,
  secondFactorAt: new Date().toISOString(),
  secondFactor: "totp",
});

const row = (academyRef: string, office: string): RegisterAcademyInput => ({
  academyRef,
  officeIds: [office],
  areaPaths: ["country/north"],
  sports: ["football"],
  licenceStatus: "licensed",
  licenceExpiresOn: "2030-01-01",
  reportsThrough: "academorix",
  lastReportedOn: new Date().toISOString().slice(0, 10),
});

const count = async (sql: string) => {
  const rows = await (await getOrm()).em.fork().getConnection().execute<{ n: number }[]>(sql);
  return rows[0]?.n;
};

let n = 0;
const key = () => `isolation-key-${String(++n).padStart(6, "0")}`;

describe("approvals: authority isolation", () => {
  const A = newAuthorityId();
  const B = newAuthorityId();
  const askerA = officialAs({ authorityID: A, role: "head_of_licensing" });
  const chairA = proved(officialAs({ authorityID: A, role: "chairman" }));
  const chairB = proved(officialAs({ authorityID: B, role: "chairman" }));
  const askerB = officialAs({ authorityID: B, role: "head_of_licensing" });
  // Limited to office-2: sees only what is about an academy of that office.
  const office2 = proved(
    officialAs({ authorityID: A, role: "chairman", allReach: false, officeIDs: ["office-2"] }),
  );
  const office1 = proved(
    officialAs({ authorityID: A, role: "chairman", allReach: false, officeIDs: ["office-1"] }),
  );
  let aApproval = "";
  let aRevision = "";
  let aOffice2Approval = "";
  let bApproval = "";

  beforeAll(async () => {
    await oversight.replaceAuthorityRegister({
      authorityId: A,
      academies: [row("A-1", "office-1"), row("A-2", "office-2")],
    });
    await oversight.replaceAuthorityRegister({
      authorityId: B,
      academies: [row("B-1", "office-1")],
    });
    const orm = await getOrm();
    const hold = (authority: string, asker: AuthData, id: string, academyRef: string) =>
      withAuthority(orm, authority, (em) =>
        holdForApproval(
          em,
          authority,
          { userId: asker.userID, role: asker.authority!.role },
          true,
          {
            governs: "measure",
            method: "issueCaseStep",
            subject: { kind: "case", id, academyRef },
            payload: {},
          },
        ),
      );
    const a1 = await hold(A, askerA, "CC-2026-901", "A-1");
    aApproval = a1!.approvalId;
    aRevision = a1!.approval.revision;
    aOffice2Approval = (await hold(A, askerA, "CC-2026-902", "A-2"))!.approvalId;
    bApproval = (await hold(B, askerB, "CC-2026-901", "B-1"))!.approvalId;
  });

  it("each authority lists its own approvals, never the other's", async () => {
    const a = await oversight.listApprovals({ scope: "all" }, { authData: chairA });
    const ids = a.items.map((x) => x.approvalId);
    expect(ids).toContain(aApproval);
    expect(ids).not.toContain(bApproval);
    const b = await oversight.listApprovals({ scope: "all" }, { authData: chairB });
    expect(b.items.map((x) => x.approvalId)).toEqual([bApproval]);
    expect(b.total).toBe(1);
    expect(b.counts.pending).toBe(1);
  });

  it("the same reference in two authorities is two approvals: neither sees the other's by subject", async () => {
    // Both authorities hold a case `CC-2026-901`; each sees its own and one waits on each.
    const a = await oversight.listApprovals(
      { scope: "all", subjectKind: "case", subjectId: "CC-2026-901" },
      { authData: chairA },
    );
    expect(a.items.map((x) => x.approvalId)).toEqual([aApproval]);
    const b = await oversight.listApprovals(
      { scope: "all", subjectKind: "case", subjectId: "CC-2026-901" },
      { authData: chairB },
    );
    expect(b.items.map((x) => x.approvalId)).toEqual([bApproval]);
  });

  it("another authority's approval answers not_found on every route, the same as one that does not exist", async () => {
    const notFound = { code: "not_found", stable: "oversight_not_found" };
    expect(
      await refusal(oversight.getApproval({ approvalId: aApproval }, { authData: chairB })),
    ).toEqual(notFound);
    expect(
      await refusal(
        oversight.decideApproval(
          {
            approvalId: aApproval,
            decision: "approve",
            revision: aRevision,
            idempotencyKey: key(),
          },
          { authData: chairB },
        ),
      ),
    ).toEqual(notFound);
    expect(
      await refusal(
        oversight.withdrawApproval(
          { approvalId: aApproval, revision: aRevision, idempotencyKey: key() },
          { authData: proved(askerB) },
        ),
      ),
    ).toEqual(notFound);
    // The very same call for an id that exists nowhere answers the same.
    expect(
      await refusal(
        oversight.getApproval({ approvalId: `apr_${"0".repeat(32)}` }, { authData: chairB }),
      ),
    ).toEqual(notFound);
    // And nothing changed in A.
    const still = await oversight.getApproval({ approvalId: aApproval }, { authData: chairA });
    expect(still).toMatchObject({ state: "pending", revision: aRevision });
  });

  it("an official limited to one office never sees an approval about an academy outside it", async () => {
    const seen2 = (
      await oversight.listApprovals({ scope: "all" }, { authData: office2 })
    ).items.map((x) => x.approvalId);
    expect(seen2).toContain(aOffice2Approval);
    expect(seen2).not.toContain(aApproval);
    const seen1 = (
      await oversight.listApprovals({ scope: "all" }, { authData: office1 })
    ).items.map((x) => x.approvalId);
    expect(seen1).toContain(aApproval);
    expect(seen1).not.toContain(aOffice2Approval);
    // Outside reach is not_found, never permission_denied, and nothing can be decided there.
    expect(
      await refusal(oversight.getApproval({ approvalId: aApproval }, { authData: office2 })),
    ).toEqual({
      code: "not_found",
      stable: "oversight_not_found",
    });
    expect(
      await refusal(
        oversight.decideApproval(
          {
            approvalId: aApproval,
            decision: "approve",
            revision: aRevision,
            idempotencyKey: key(),
          },
          { authData: office2 },
        ),
      ),
    ).toEqual({ code: "not_found", stable: "oversight_not_found" });
    // The counts follow what the official sees.
    const counts = (await oversight.listApprovals({ scope: "all" }, { authData: office2 })).counts;
    expect(counts.pending).toBe(1);
  });

  it("a scope or an academy named by the client is never trusted: the session decides", async () => {
    // Reach comes from the principal; a subject filter naming another academy's record finds nothing.
    const none = await oversight.listApprovals(
      { scope: "all", subjectKind: "case", subjectId: "CC-2026-901" },
      { authData: office2 },
    );
    expect(none.items).toEqual([]);
  });

  it("an academy member and an authority principal of another realm get nothing", async () => {
    const member = authAs({ tenantID: newPublicId("tenant"), grants: [grant("owner", "root")] });
    expect((await refusal(oversight.listApprovals({}, { authData: member }))).code).toBe(
      "not_found",
    );
    expect(
      (await refusal(oversight.getApproval({ approvalId: aApproval }, { authData: member }))).code,
    ).toBe("not_found");
    expect((await refusal(oversight.listApprovalRules({ authData: member }))).code).toBe(
      "not_found",
    );
    expect(
      (
        await refusal(
          oversight.decideApproval(
            {
              approvalId: aApproval,
              decision: "approve",
              revision: aRevision,
              idempotencyKey: key(),
            },
            { authData: member },
          ),
        )
      ).code,
    ).toBe("not_found");
  });

  it("RLS fail-closed: a query without withAuthority sees zero rows", async () => {
    expect(await count("SELECT count(*)::int AS n FROM authority_approvals")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM authority_approval_steps")).toBe(0);
  });

  it("an authority sees only its own rows, even naming another's", async () => {
    const orm = await getOrm();
    const seen = await withAuthority(orm, B, (em) =>
      em.execute<{ authority_id: string }[]>(
        `SELECT DISTINCT authority_id FROM authority_approvals`,
      ),
    );
    expect(seen.map((r) => r.authority_id)).toEqual([B]);
    const steps = await withAuthority(orm, B, (em) =>
      em.execute(`SELECT 1 FROM authority_approval_steps WHERE authority_id = ?`, [A]),
    );
    expect(steps).toEqual([]);
    const other = await withAuthority(orm, B, (em) =>
      em.execute(`SELECT 1 FROM authority_approvals WHERE id = ?`, [aApproval]),
    );
    expect(other).toEqual([]);
  });

  it("a tenant setting opens nothing, not even with an authority id in it", async () => {
    const orm = await getOrm();
    for (const value of [uuidv7(), A, B]) {
      const rows = await orm.em.fork().transactional(async (em) => {
        await em.execute("select set_config('app.tenant_id', ?, true)", [value]);
        return em.execute(`SELECT 1 FROM authority_approvals`);
      });
      expect(rows).toEqual([]);
    }
  });

  it("a row for another authority is refused (WITH CHECK), and one cannot be moved to it", async () => {
    const orm = await getOrm();
    await expect(
      withAuthority(orm, B, (em) =>
        em.execute(
          `INSERT INTO authority_approvals (authority_id, id, seq, rule_id, action_kind, governs, subject_kind,
             subject_id, method, requested_by, requested_by_role, requested_at, expires_at, state)
           VALUES (?, ?, 900, 'rule_measure', 'issue_case_step', 'measure', 'case', 'CC-X', 'issueCaseStep',
             'usr_x', 'chairman', now(), now() + interval '1 day', 'pending')`,
          [A, `apr_${"b".repeat(32)}`],
        ),
      ),
    ).rejects.toThrow();
    await expect(
      withAuthority(orm, A, (em) =>
        em.execute(`UPDATE authority_approvals SET authority_id = ? WHERE id = ?`, [B, aApproval]),
      ),
    ).rejects.toThrow();
  });

  it("B cannot change A's approval, and nothing can be deleted", async () => {
    const orm = await getOrm();
    // Another authority's update touches no row.
    await withAuthority(orm, B, (em) =>
      em.execute(`UPDATE authority_approvals SET revision = 99 WHERE id = ?`, [aApproval]),
    );
    await withAuthority(orm, B, (em) =>
      em.execute(`UPDATE authority_approval_steps SET state = 'approved' WHERE approval_id = ?`, [
        aApproval,
      ]),
    ).catch(() => undefined);
    // No policy allows a delete: it changes nothing, even for the owner's own authority.
    await withAuthority(orm, A, (em) => em.execute(`DELETE FROM authority_approvals`)).catch(
      () => undefined,
    );
    await withAuthority(orm, A, (em) => em.execute(`DELETE FROM authority_approval_steps`)).catch(
      () => undefined,
    );
    const a = await oversight.getApproval({ approvalId: aApproval }, { authData: chairA });
    expect(a).toMatchObject({ state: "pending", revision: aRevision });
    expect(a.steps[0]?.state).toBe("waiting");
    const total = await withAuthority(orm, A, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM authority_approvals`),
    );
    expect(total[0]?.n).toBeGreaterThanOrEqual(2);
  });

  it("every decision of A's is a line of A's own audit log, none of B's", async () => {
    await oversight.decideApproval(
      { approvalId: aApproval, decision: "approve", revision: aRevision, idempotencyKey: key() },
      { authData: chairA },
    );
    const keys = async (authority: string) =>
      (
        await withAuthority(await getOrm(), authority, (em) =>
          em.execute<{ what_key: string }[]>(
            `SELECT what_key FROM authority_audit_lines WHERE what_key LIKE 'oversight.audit.text.approval_%'`,
          ),
        )
      ).map((r) => r.what_key);
    const inA = await keys(A);
    expect(inA).toContain("oversight.audit.text.approval_requested");
    expect(inA).toContain("oversight.audit.text.approval_step_approved");
    expect(inA).toContain("oversight.audit.text.approval_not_applied");
    // B only has what B did: its one request.
    expect(await keys(B)).toEqual(["oversight.audit.text.approval_requested"]);
  });
});
