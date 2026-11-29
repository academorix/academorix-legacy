import { ERROR_CODE_FIELD, PLAN_LIMIT_FIELD } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people, tenancy } from "~encore/clients";

import { getOrm } from "../../../database/orm";
import { buildTestWorld, draft, idem, type TestWorld } from "../../../__tests__/testing";

/*
 * The trial's athlete limit (Pro's 200, a hard stop while trialing — a chosen plan bills extra
 * athletes instead) where athletes are created: the console create flow, the CSV import (all or
 * nothing) and reactivating an archived athlete. An academy without a plan record (provisioned
 * by us) has no limit.
 */

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("plan");
  await tenancy.setAcademyPlan(
    { plan: "pro", source: "self_serve", status: "trialing" },
    { authData: W.owner },
  );
});

/** Copies of the first athlete until the academy holds `total` (fast, same tenant, via RLS). */
async function fillTo(total: number) {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: W.tenantId }, (em) =>
    em.execute(
      `INSERT INTO athletes
       SELECT (jsonb_populate_record(NULL::athletes, to_jsonb(a) || jsonb_build_object('id', gen_random_uuid()))).*
         FROM athletes a,
              generate_series(1, ? - (SELECT count(*)::int FROM athletes WHERE status <> 'archived'))
        WHERE a.id = (SELECT id FROM athletes WHERE status <> 'archived' LIMIT 1)`,
      [total],
    ),
  );
}

const create = () => people.createAthlete(draft(null) as never, { authData: W.owner });
const fields = (e: unknown) =>
  (
    (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? []
  ).filter(
    // The stable error code rides as one more pseudo field (K1); only real fields count here.
    (f) => f.field !== ERROR_CODE_FIELD,
  );

describe("trial: 200 athletes", () => {
  it("fills to 200, then refuses the next with the choose-a-plan prompt", async () => {
    const made = [];
    for (let i = 0; i < 2; i++) made.push(await create());
    await fillTo(200);
    const e = await create().catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect((e as Error).message).toMatch(/The free trial includes 200 athletes\. Choose a plan/);
    expect(fields(e)).toEqual([{ field: PLAN_LIMIT_FIELD, message: "athletes" }]);

    // Archiving frees a place; reactivating needs one back.
    const first = made[0]!.athlete.id;
    await people.setAthleteStatus(
      { idempotencyKey: idem(), id: first, action: "archive", reason: "Moved away" } as never,
      { authData: W.owner },
    );
    const sixth = await create();
    const back = await people
      .setAthleteStatus({ idempotencyKey: idem(), id: first, action: "reactivate" } as never, {
        authData: W.owner,
      })
      .catch((x: unknown) => x);
    expect(fields(back)).toEqual([{ field: PLAN_LIMIT_FIELD, message: "athletes" }]);

    // The import is refused whole, before its first row.
    const csv = [
      "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email",
      "Rami,Farouk,2017-06-01,male,Dina,dina.plan@example.com",
    ].join("\n");
    const imp = await people
      .importAthletes({ idempotencyKey: idem(), csv, dryRun: false } as never, {
        authData: W.owner,
      })
      .catch((x: unknown) => x);
    expect(fields(imp)).toEqual([{ field: PLAN_LIMIT_FIELD, message: "athletes" }]);
    expect(sixth.athlete.status).toBe("active");
  });

  it("a chosen plan bills extra athletes instead of blocking", async () => {
    await tenancy.setAcademyPlan({ plan: "starter" }, { authData: W.owner });
    await expect(create()).resolves.toMatchObject({ athlete: { status: "active" } });
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: W.owner });
  });

  it("an academy with no plan record has no limit", async () => {
    const other = await buildTestWorld("noplan");
    const made = [];
    for (let i = 0; i < 6; i++)
      made.push(await people.createAthlete(draft(null) as never, { authData: other.owner }));
    expect(made).toHaveLength(6);
  });
});
