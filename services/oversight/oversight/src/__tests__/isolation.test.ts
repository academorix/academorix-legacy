import { newPublicId, uuidv7 } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { oversight } from "~encore/clients";

import { authAs, grant } from "../../../../platform/service-kit/testing";
import { withAuthority } from "../modules/oversight/functions/authority-context";
import type { RegisterAcademyInput } from "../modules/oversight/actions/api";
import { appendAuditLine } from "../modules/audit/services/audit-store";
import { getOrm } from "../database/orm";
import { authoritiesToWorkOut } from "../modules/oversight/services/store";
import { newAuthorityId, officialAs } from "./testing";

/*
 * Authority isolation of the figures (ACA-845; BACKEND-BRIEF section 6 row 4), both layers: authority B
 * never reads A's counts, an official limited to one office or area sees only that part, a scope outside
 * reach answers not_found, an academy member gets nothing, a query outside `withAuthority` sees zero
 * rows (RLS fail-closed), a tenant setting opens nothing and a write for another authority is refused.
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

const count = async (sql: string) => {
  const rows = await (await getOrm()).em.fork().getConnection().execute<{ n: number }[]>(sql);
  return rows[0]?.n;
};

const row = (
  academyRef: string,
  office: string,
  area: string,
  over: Partial<RegisterAcademyInput> = {},
): RegisterAcademyInput => ({
  academyRef,
  officeIds: [office],
  areaPaths: [`country/${area}`],
  sports: ["football"],
  licenceStatus: "licensed",
  licenceExpiresOn: "2030-01-01",
  reportsThrough: "academorix",
  lastReportedOn: new Date().toISOString().slice(0, 10),
  ...over,
});

describe("oversight figures: authority isolation", () => {
  const A = newAuthorityId();
  const B = newAuthorityId();

  beforeAll(async () => {
    await oversight.replaceAuthorityRegister({
      authorityId: A,
      academies: [
        row("A-1", "office-1", "north"),
        row("A-2", "office-1", "north"),
        row("A-3", "office-2", "south", { licenceStatus: "lapsed" }),
      ],
    });
    await oversight.replaceAuthorityRegister({
      authorityId: B,
      academies: [row("B-1", "office-1", "north")],
    });
  });

  it("each authority reads its own counts, never the other's", async () => {
    const a = await oversight.getOversightFigures({}, { authData: officialAs({ authorityID: A }) });
    expect(a.figures).toMatchObject({ academies: 3, licensed: 2, lapsed: 1 });
    expect(a.workedOutAt).not.toBeNull();
    const b = await oversight.getOversightFigures({}, { authData: officialAs({ authorityID: B }) });
    expect(b.figures).toMatchObject({ academies: 1, licensed: 1, lapsed: 0 });
  });

  it("an authority with no register reads zeros, not another's figures", async () => {
    const c = await oversight.getOversightFigures(
      {},
      { authData: officialAs({ authorityID: newAuthorityId() }) },
    );
    expect(c.workedOutAt).toBeNull();
    expect(c.figures.academies).toBe(0);
  });

  it("an official limited to one office or area sees only that part", async () => {
    const office2 = officialAs({ authorityID: A, allReach: false, officeIDs: ["office-2"] });
    expect((await oversight.getOversightFigures({}, { authData: office2 })).figures.academies).toBe(
      1,
    );
    const north = officialAs({ authorityID: A, allReach: false, areaIDs: ["north"] });
    expect((await oversight.getOversightFigures({}, { authData: north })).figures.academies).toBe(
      2,
    );
  });

  it("a scope outside reach answers not_found, the same as one that does not exist", async () => {
    const north = officialAs({ authorityID: A, allReach: false, areaIDs: ["north"] });
    for (const scope of ["south", "office-2", "nowhere", "bad scope!"]) {
      const r = await refusal(oversight.getOversightFigures({ scope }, { authData: north }));
      expect(r).toEqual({ code: "not_found", stable: "oversight_not_found" });
    }
    const inside = await oversight.getOversightFigures({ scope: "north" }, { authData: north });
    expect(inside).toMatchObject({ scope: "north", figures: { academies: 2 } });
  });

  it("an academy member, staff or not, gets nothing", async () => {
    const member = authAs({ tenantID: newPublicId("tenant"), grants: [grant("owner", "root")] });
    const r = await refusal(oversight.getOversightFigures({}, { authData: member }));
    expect(r.code).toBe("not_found");
  });

  it("RLS fail-closed: a query without withAuthority sees zero rows", async () => {
    expect(await count("SELECT count(*)::int AS n FROM academy_register")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM authority_figure_cells")).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM authority_figure_runs")).toBe(0);
  });

  it("an authority sees only its own rows, even naming another's", async () => {
    const orm = await getOrm();
    const seen = await withAuthority(orm, B, (em) =>
      em.execute<{ authority_id: string }[]>(`SELECT DISTINCT authority_id FROM academy_register`),
    );
    expect(seen.map((r) => r.authority_id)).toEqual([B]);
    const other = await withAuthority(orm, B, (em) =>
      em.execute(`SELECT 1 FROM authority_figure_cells WHERE authority_id = ?`, [A]),
    );
    expect(other).toEqual([]);
  });

  it("a tenant setting opens nothing, not even with an authority id in it", async () => {
    const orm = await getOrm();
    for (const value of [uuidv7(), A, B]) {
      const rows = await orm.em.fork().transactional(async (em) => {
        await em.execute("select set_config('app.tenant_id', ?, true)", [value]);
        return em.execute(`SELECT 1 FROM authority_figure_cells`);
      });
      expect(rows).toEqual([]);
    }
  });

  it("a write for another authority is refused by the policy (WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withAuthority(orm, B, (em) =>
        em.execute(
          `INSERT INTO authority_figure_runs (authority_id, worked_out_at, register_rows, cells)
           VALUES (?, now(), 0, 0)`,
          [A],
        ),
      ),
    ).rejects.toThrow();
  });

  it("the job's list setting reads authority ids and writes nothing", async () => {
    expect(await authoritiesToWorkOut()).toEqual(expect.arrayContaining([A, B]));
    const orm = await getOrm();
    await expect(
      orm.em.fork().transactional(async (em) => {
        await em.execute("select set_config('app.oversight_figures_job', 'on', true)");
        await em.execute(`DELETE FROM authority_figure_cells WHERE authority_id = ?`, [A]);
        const left = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM authority_figure_cells WHERE authority_id = ?`,
          [A],
        );
        if ((left[0]?.n ?? 0) === 0) throw new Error("the list setting deleted rows");
      }),
    ).resolves.toBeUndefined();
  });

  it("the job works every authority out again", async () => {
    const r = await oversight.runOversightFiguresJob();
    expect(r.failed).toBe(0);
    expect(r.authorities).toBeGreaterThanOrEqual(2);
  });

  it("a malformed register is refused whole, and the old one stays", async () => {
    const r = await refusal(
      oversight.replaceAuthorityRegister({
        authorityId: A,
        academies: [row("A-9", "office-1", "north"), row("A-9", "office-1", "north")],
      }),
    );
    expect(r).toEqual({ code: "invalid_argument", stable: "invalid_input" });
    const a = await oversight.getOversightFigures(
      { scope: "office-1" },
      { authData: officialAs({ authorityID: A }) },
    );
    expect(a.figures.academies).toBe(2);
  });
});

/*
 * Authority isolation of the audit log (ADR 0065): each authority reads its own chain only, a limited
 * reach leaves out lines about academies outside it, only the chairman reads (the auditor waits for a
 * granted window), reading is a line, the log is append-only and the chain verifies.
 */
describe("oversight audit log: authority isolation", () => {
  const A = newAuthorityId();
  const B = newAuthorityId();
  const chairA = officialAs({ authorityID: A, role: "chairman" });
  const chairB = officialAs({ authorityID: B, role: "chairman" });

  beforeAll(async () => {
    await oversight.replaceAuthorityRegister({
      authorityId: A,
      academies: [row("A-1", "office-1", "north"), row("A-2", "office-2", "south")],
    });
    await oversight.replaceAuthorityRegister({
      authorityId: B,
      academies: [row("B-1", "office-1", "north")],
    });
    await withAuthority(await getOrm(), A, (em) =>
      appendAuditLine(em, A, {
        actor: { kind: "official", userId: chairA.userID, role: "chairman" },
        kind: "opening",
        what: { key: "oversight.audit.text.opened_shared_record", params: {} },
        academy: { kind: "one", academyRef: "A-2" },
        reference: "REC-••42",
      }),
    );
  });

  it("each authority reads its own lines, never the other's", async () => {
    const a = await oversight.listAuditEntries({ kind: "opening" }, { authData: chairA });
    expect(a.items.map((e) => e.academy?.academyRef)).toEqual(["A-2"]);
    const b = await oversight.listAuditEntries({ kind: "opening" }, { authData: chairB });
    expect(b.items).toEqual([]);
    const sys = await oversight.listAuditEntries({ kind: "system" }, { authData: chairB });
    expect(sys.items.map((e) => e.what)).toEqual([
      { key: "oversight.audit.text.register_replaced", params: { academies: 1 } },
    ]);
  });

  it("reading the log is a line of the log", async () => {
    const before = await oversight.listAuditEntries({ kind: "read" }, { authData: chairA });
    const after = await oversight.listAuditEntries({ kind: "read" }, { authData: chairA });
    expect(after.total).toBe(before.total + 1);
    expect(after.items[0]).toMatchObject({
      kind: "read",
      actor: { kind: "official", officialId: chairA.userID, role: "chairman" },
      what: { key: "oversight.audit.text.read_audit_log" },
    });
  });

  it("only the chairman reads; the auditor without a window, other roles and members are refused", async () => {
    for (const role of ["auditor", "head_of_licensing", "inspector"]) {
      const r = await refusal(
        oversight.listAuditEntries({}, { authData: officialAs({ authorityID: A, role }) }),
      );
      expect(r).toEqual({ code: "permission_denied", stable: "missing_permission" });
    }
    const member = authAs({ tenantID: newPublicId("tenant"), grants: [grant("owner", "root")] });
    expect((await refusal(oversight.listAuditEntries({}, { authData: member }))).code).toBe(
      "not_found",
    );
  });

  it("a limited reach leaves out lines about academies outside it", async () => {
    const office1 = officialAs({
      authorityID: A,
      role: "chairman",
      allReach: false,
      officeIDs: ["office-1"],
    });
    const seen = await oversight.listAuditEntries({ kind: "opening" }, { authData: office1 });
    expect(seen.items).toEqual([]);
    const r = await refusal(
      oversight.listAuditEntries({ academyId: "A-2" }, { authData: office1 }),
    );
    expect(r).toEqual({ code: "not_found", stable: "oversight_not_found" });
    const all = await oversight.listAuditEntries({ kind: "system" }, { authData: office1 });
    expect(all.items.length).toBeGreaterThan(0);
  });

  it("pages with an opaque cursor; a cursor we did not make is refused", async () => {
    const first = await oversight.listAuditEntries({ limit: 1 }, { authData: chairA });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeDefined();
    const next = await oversight.listAuditEntries(
      { limit: 1, cursor: first.nextCursor },
      { authData: chairA },
    );
    expect(next.items[0]!.id).not.toBe(first.items[0]!.id);
    const r = await refusal(
      oversight.listAuditEntries({ cursor: "not-ours" }, { authData: chairA }),
    );
    expect(r).toEqual({ code: "invalid_argument", stable: "invalid_cursor" });
  });

  it("RLS fail-closed: without withAuthority no line is seen", async () => {
    expect(await count("SELECT count(*)::int AS n FROM authority_audit_lines")).toBe(0);
  });

  it("a line for another authority is refused (WITH CHECK)", async () => {
    await expect(
      withAuthority(await getOrm(), B, (em) =>
        em.execute(
          `INSERT INTO authority_audit_lines (authority_id, seq, at, actor_kind, kind, what_key,
             prev_hash, hash)
           VALUES (?, 999, now(), 'system', 'system', 'oversight.audit.text.read_audit_log', repeat('0', 64), repeat('0', 64))`,
          [A],
        ),
      ),
    ).rejects.toThrow();
  });

  it("the log is append-only: an update or delete changes nothing, and the chain still holds", async () => {
    const orm = await getOrm();
    for (const sql of [
      `UPDATE authority_audit_lines SET kind = 'decision'`,
      `DELETE FROM authority_audit_lines`,
    ])
      await withAuthority(orm, A, (em) => em.execute(sql)).catch(() => undefined);
    const v = await oversight.verifyAuthorityAudit({ authorityId: A });
    expect(v.ok).toBe(true);
    expect(v.lines).toBeGreaterThanOrEqual(2);
    expect(v.firstBreak).toBeNull();
  });
});
