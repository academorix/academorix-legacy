import { newPublicId, uuidv7 } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { oversight } from "~encore/clients";

import { authAs, grant } from "../../lib/testing";
import { withAuthority } from "./authority-context";
import type { RegisterAcademyInput } from "./api";
import { getOrm } from "./orm";
import { authoritiesToWorkOut } from "./store";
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
