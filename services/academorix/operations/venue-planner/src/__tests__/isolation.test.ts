import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { venue_planner as planner } from "~encore/clients";

import { idem } from "#lib/testing";
import { PlanOptionRow, PlanRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { plannerWorld, SAMPLE, type PlannerWorld } from "./test-world";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: PlannerWorld;
let B: PlannerWorld;
let planA: { id: string; version: number };

beforeAll(async () => {
  A = plannerWorld("pia");
  B = plannerWorld("pib");
  planA = await planner.createPlan(
    {
      idempotencyKey: idem(),
      name: "Academy A's plan",
      plot: SAMPLE.plot,
      options: SAMPLE.options,
    },
    { authData: A.owner },
  );
});

describe("planner isolation", () => {
  it("list: academy B sees none of A's plans", async () => {
    const r = await planner.plans({ includeArchived: true }, { authData: B.owner });
    expect(r.plans.map((p) => p.id)).not.toContain(planA.id);
  });

  it("get / update / archive: B on A's plan is not_found, and A's plan is untouched", async () => {
    expect(await code(planner.plan({ id: planA.id }, { authData: B.owner }))).toBe("not_found");
    expect(
      await code(
        planner.updatePlan(
          { idempotencyKey: idem(), id: planA.id, version: planA.version, name: "Taken" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        planner.archivePlan(
          { idempotencyKey: idem(), id: planA.id, version: planA.version },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    const still = await planner.plan({ id: planA.id }, { authData: A.owner });
    expect(still).toMatchObject({ name: "Academy A's plan", status: "draft", version: 1 });
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of ["plans", "plan_options"])
      expect({
        table: t,
        n: (await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n,
      }).toEqual({ table: t, n: 0 });
  });

  it("RLS: inside A's tenant, B's rows are invisible too", async () => {
    const orm = await getOrm();
    const seen = await withTenant(orm, B.owner, async (em) => ({
      plans: await em.count(PlanRow, { name: "Academy A's plan" }),
      options: await em.count(PlanOptionRow, { planId: planA.id as never }),
    }));
    expect(seen).toEqual({ plans: 0, options: 0 });
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(PlanRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});
